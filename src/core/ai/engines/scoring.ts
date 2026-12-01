import { formatCents } from "@/lib/format";
import { unitMarginHt } from "../../catalog/margin";
import { matchesAny, nameCarriesBrand } from "./product-name";
import type {
  AdviceOpportunityResult,
  CatalogProduct,
  PatientContext,
  PharmacyRuleInput,
  ProductValidationHistory,
  ScoreBreakdown,
  ScoreContribution,
  ScoredDimension,
  ScoredRecommendation,
} from "../types";

/**
 * Moteur de score explicable.
 *
 * Chaque dimension est calculée séparément puis combinée par une somme
 * pondérée. Aucune boîte noire : `explanation` restitue, dimension par
 * dimension, ce qui a joué et pourquoi.
 *
 * HIÉRARCHIE IMPOSÉE (cf. docs/ARCHITECTURE.md § Séparation médical/commercial) :
 *   sécurité > pertinence > adéquation patient >
 *   préférence de l'officine > commercial
 *
 * La DISPONIBILITÉ n'y figure plus. Elle ne dit rien de la valeur clinique d'un
 * produit : avoir trente boîtes en réserve ne rend pas un conseil plus juste.
 * Elle agit donc en amont — une référence indisponible n'est pas candidate — et
 * en aval, pour départager des références déjà jugées équivalentes. Jamais
 * entre les deux.
 *
 * Deux garde-fous rendent cette hiérarchie structurelle et non déclarative :
 *   1. `safety = 0` annule le score total (produit écarté, pas rétrogradé) ;
 *   2. la contribution commerciale est plafonnée à `COMMERCIAL_MAX_WEIGHT` et
 *      ne peut jamais renverser un écart de pertinence — un test le vérifie.
 */

export const SCORE_WEIGHTS: Record<ScoredDimension, number> = {
  relevance: 0.4,
  safety: 0.26,
  patientFit: 0.2,
  pharmacistPreference: 0.08,
  validationHistory: 0.04,
  commercial: 0.02,
};

/** Plafond absolu de l'influence commerciale sur le score final. */
export const COMMERCIAL_MAX_WEIGHT = 0.02;

export const DIMENSION_LABELS: Record<keyof ScoreBreakdown, string> = {
  relevance: "Pertinence du conseil",
  safety: "Sécurité",
  patientFit: "Adéquation au patient",
  availability: "Disponibilité",
  pharmacistPreference: "Préférence de l'officine",
  validationHistory: "Historique de validation",
  commercial: "Optimisation commerciale",
};

const norm = (value: string) => value.toLowerCase().trim();

/**
 * Des mots qui qualifient une étiquette sans la distinguer : « zone » est commun aux six étiquettes de zone des poches chaud/froid
 * (« zone dos », « zone épaule »…). Lu seul dans un nom (« THERMCOOL HOT POCHE GEL MULTI ZONE », stock réel), il faisait passer
 * une poche multi-zones pour la poche de CHAQUE zone, devant la vraie poche de la nuque ou de l'épaule (13 oct. 2026).
 */
const NON_DISTINCTIVE_TAG_WORDS = new Set(["zone"]);

function scoreRelevance(
  product: CatalogProduct,
  opportunity: AdviceOpportunityResult,
): { value: number; detail: string } {
  if (product.ean && opportunity.equivalentEans?.includes(product.ean)) return { value: 0.95, detail: "équivalent validé dans la console (VIDAL)" };
  const productTags = new Set(
    [...product.matchingTags, product.subCategory ?? "", product.name]
      .flatMap((t) => norm(t).split(/[\s,;]+/))
      .filter(Boolean),
  );

  const matched = opportunity.matchingTags.filter((tag) =>
    norm(tag)
      .split(/\s+/)
      .some((word) => !NON_DISTINCTIVE_TAG_WORDS.has(word) && productTags.has(word)),
  );

  const categoryMatch = product.category === opportunity.category;
  const tagRatio = opportunity.matchingTags.length
    ? matched.length / opportunity.matchingTags.length
    : 0;

  // Une formule que la règle préfère (« sans alcool ») passe devant ses
  // équivalentes : c'est une question de pertinence, pas de marge.
  // Le plafond laisse la place à la préférence : une référence qui coche
  // toutes les étiquettes atteint 0,9 ; seule la formule préférée atteint 1.
  //
  // Une préférence DÉPARTAGE des références qui répondent déjà au besoin ; elle
  // n'en fabrique jamais une. Sans aucune étiquette en commun, +0,1 portait un
  // dispositif médical de la bonne catégorie (0,5) pile au seuil (0,6) : un
  // masque FFP2 devenait « chambre d'inhalation » parce que son nom contenait
  // « masque ». Le bonus ne s'ajoute donc que si une étiquette correspond.
  const preferred = matched.length > 0 && matchesAny(opportunity.productPrefer, product.name);
  const value = Math.min(1, (categoryMatch ? 0.5 : 0.15) + tagRatio * 0.4 + (preferred ? 0.1 : 0));

  const details: string[] = [];
  if (categoryMatch) details.push(`catégorie ${opportunity.category.toLowerCase()}`);
  if (matched.length) details.push(`correspondance : ${matched.join(", ")}`);
  if (preferred) details.push("formule préférée par la règle");
  if (!details.length) details.push("aucune correspondance directe");

  return { value, detail: details.join(" · ") };
}

function scoreSafety(
  product: CatalogProduct,
  opportunity: AdviceOpportunityResult,
  blockedProductIds: Set<string>,
): { value: number; detail: string } {
  if (blockedProductIds.has(product.id)) {
    return { value: 0, detail: "produit écarté par le moteur de sécurité" };
  }

  const excluded = opportunity.excludeTags.filter((tag) =>
    [...product.matchingTags, product.description ?? "", product.name]
      .join(" ")
      .toLowerCase()
      .includes(norm(tag)),
  );
  if (excluded.length > 0) {
    return { value: 0, detail: `exclusion : ${excluded.join(", ")}` };
  }

  if (product.precautions.length > 0) {
    return {
      value: 0.75,
      detail: `${product.precautions.length} précaution(s) à signaler`,
    };
  }

  return { value: 1, detail: "aucun signal de sécurité" };
}

function scorePatientFit(
  product: CatalogProduct,
  patient: PatientContext,
): { value: number; detail: string } {
  const contraindications = product.contraindications.map(norm);
  const details: string[] = [];
  let value = 1;

  if (patient.isPregnant && contraindications.some((c) => c.includes("grossesse"))) {
    return { value: 0, detail: "contre-indiqué pendant la grossesse" };
  }
  if (patient.isBreastfeeding && contraindications.some((c) => c.includes("allaitement"))) {
    return { value: 0, detail: "contre-indiqué pendant l'allaitement" };
  }
  if (
    patient.ageYears !== null &&
    patient.ageYears < 12 &&
    contraindications.some((c) => c.includes("enfant"))
  ) {
    return { value: 0, detail: "non adapté avant 12 ans" };
  }

  if (patient.ageYears === null) {
    value -= 0.1;
    details.push("âge du patient inconnu");
  }
  if (patient.allergies.length === 0) {
    value -= 0.05;
    details.push("aucune allergie renseignée");
  } else {
    details.push("allergies vérifiées");
  }

  return {
    value: Math.max(0, Math.min(1, value)),
    detail: details.join(" · ") || "contexte patient compatible",
  };
}

function scoreAvailability(product: CatalogProduct): {
  value: number;
  detail: string;
} {
  if (product.stockQuantity <= 0) {
    if (product.availableInSiblingPharmacy) {
      return { value: 0.35, detail: "en rupture ici, disponible dans une officine du groupe" };
    }
    return { value: 0, detail: "en rupture de stock" };
  }
  if (product.stockQuantity <= product.alertThreshold) {
    return {
      value: 0.6,
      detail: `stock faible (${product.stockQuantity} unité(s))`,
    };
  }
  return { value: 1, detail: `${product.stockQuantity} unités en stock` };
}

function scorePharmacistPreference(
  product: CatalogProduct,
  opportunity: AdviceOpportunityResult,
  rules: PharmacyRuleInput[],
): { value: number; detail: string; excluded: boolean } {
  let value = 0.5;
  const details: string[] = [];

  for (const rule of rules) {
    const targetsProduct = rule.productId === product.id;
    const targetsCategory = rule.category === opportunity.category;

    if (rule.type === "EXCLUDE_PRODUCT" && targetsProduct) {
      return { value: 0, detail: "référence exclue par l'officine", excluded: true };
    }
    if (rule.type === "EXCLUDE_CATEGORY" && targetsCategory) {
      return { value: 0, detail: "catégorie exclue par l'officine", excluded: true };
    }
    if (rule.type === "PREFER_PRODUCT" && targetsProduct) {
      value = Math.min(1, value + 0.5 * rule.weight);
      details.push("référence privilégiée par l'officine");
    }
    if (rule.type === "PREFER_CATEGORY" && targetsCategory) {
      value = Math.min(1, value + 0.25 * rule.weight);
      details.push("catégorie privilégiée par l'officine");
    }
    // Les laboratoires que l'officine met en avant, ou écarte : reconnus sur
    // la marque ou dans le nom du produit. Une préférence, jamais un
    // contournement : elle vit dans cette seule dimension du score.
    const targetsBrand = Boolean(rule.brand) && nameCarriesBrand(product.name, rule.brand, product.brand);
    if (rule.type === "EXCLUDE_BRAND" && targetsBrand) {
      return { value: 0, detail: `laboratoire ${rule.brand} exclu par l'officine`, excluded: true };
    }
    if (rule.type === "PREFER_BRAND" && targetsBrand) {
      value = Math.min(1, value + 0.35 * rule.weight);
      details.push(`laboratoire ${rule.brand} mis en avant par l'officine`);
    }
  }

  return {
    value,
    detail: details.join(" · ") || "aucune préférence enregistrée",
    excluded: false,
  };
}

function scoreValidationHistory(
  product: CatalogProduct,
  history: ProductValidationHistory,
): { value: number; detail: string } {
  const stats = history[product.id];
  if (!stats || stats.proposed < 3) {
    return { value: 0.5, detail: "historique insuffisant (score neutre)" };
  }
  const acceptanceRate = stats.accepted / stats.proposed;
  return {
    value: Math.max(0, Math.min(1, acceptanceRate)),
    detail: `accepté ${stats.accepted} fois sur ${stats.proposed} propositions`,
  };
}

/**
 * Dimension commerciale — délibérément la dernière et la plus faible dans le score.
 * C'est au départage de références cliniquement équivalentes que la marge HT, en euros, tranche (engines/tiebreak.ts).
 * Prix de vente TTC ramené au HT, moins le prix d'achat HT : la TVA n'est pas de la marge (core/catalog/margin.ts).
 */
function scoreCommercial(product: CatalogProduct): { value: number; detail: string; marginCents: number | null } {
  const reimbursed = product.reimbursed === true ? " · référence remboursée" : "";
  const margin = unitMarginHt(product);
  if (!margin) {
    const missing = product.salePriceCents <= 0 ? "prix de vente non renseigné" : "marge non calculable (prix d'achat inconnu)";
    return { value: 0.5, detail: missing + reimbursed, marginCents: null };
  }
  return {
    value: Math.max(0, Math.min(1, margin.rate / 0.6)),
    detail: `marge ${formatCents(margin.marginCents)} HT par unité (${Math.round(margin.rate * 100)} %)${reimbursed}`,
    marginCents: margin.marginCents,
  };
}

export function computeTotalScore(breakdown: ScoreBreakdown): number {
  // Un produit écarté pour raison de sécurité ou d'adéquation patient ne peut
  // jamais être remonté par une autre dimension.
  if (breakdown.safety === 0 || breakdown.patientFit === 0) return 0;

  const total = (Object.keys(SCORE_WEIGHTS) as ScoredDimension[]).reduce(
    (sum, key) => sum + breakdown[key] * SCORE_WEIGHTS[key],
    0,
  );
  return Math.max(0, Math.min(1, Number(total.toFixed(4))));
}

export function scoreProductForOpportunity(params: {
  product: CatalogProduct;
  opportunity: AdviceOpportunityResult;
  patient: PatientContext;
  rules: PharmacyRuleInput[];
  history: ProductValidationHistory;
  blockedProductIds: Set<string>;
}): ScoredRecommendation | null {
  const { product, opportunity, patient, rules, history, blockedProductIds } = params;

  const relevance = scoreRelevance(product, opportunity);
  const safety = scoreSafety(product, opportunity, blockedProductIds);
  const patientFit = scorePatientFit(product, patient);
  const availability = scoreAvailability(product);
  const preference = scorePharmacistPreference(product, opportunity, rules);
  const validationHistory = scoreValidationHistory(product, history);
  const commercial = scoreCommercial(product);

  if (safety.value === 0 || patientFit.value === 0 || preference.excluded) return null;

  const breakdown: ScoreBreakdown = {
    relevance: relevance.value,
    safety: safety.value,
    patientFit: patientFit.value,
    availability: availability.value,
    pharmacistPreference: preference.value,
    validationHistory: validationHistory.value,
    commercial: commercial.value,
  };

  const contributions: Record<keyof ScoreBreakdown, string> = {
    relevance: relevance.detail,
    safety: safety.detail,
    patientFit: patientFit.detail,
    availability: availability.detail,
    pharmacistPreference: preference.detail,
    validationHistory: validationHistory.detail,
    commercial: commercial.detail,
  };

  const explanation: ScoreContribution[] = [
    ...(Object.keys(SCORE_WEIGHTS) as ScoredDimension[])
      .map((dimension) => ({
        dimension,
        label: DIMENSION_LABELS[dimension],
        value: breakdown[dimension],
        weight: SCORE_WEIGHTS[dimension],
        detail: contributions[dimension],
        role: "SCORE" as const,
      }))
      .sort((a, b) => b.value * b.weight - a.value * a.weight),
    // La disponibilité ferme la liste, avec un poids nul : elle est montrée
    // parce que le pharmacien doit la voir, pas parce qu'elle compte dans le
    // classement.
    {
      dimension: "availability" as const,
      label: DIMENSION_LABELS.availability,
      value: breakdown.availability,
      weight: 0,
      detail: availability.detail,
      role: "FILTRE" as const,
    },
  ];

  const totalScore = computeTotalScore(breakdown);

  const justification = [
    `${opportunity.title} — ${opportunity.rationale}`,
    `Référence retenue : ${product.name}${product.brand ? ` (${product.brand})` : ""}.`,
    `Pertinence ${Math.round(relevance.value * 100)} % · ${availability.detail}.`,
    preference.detail !== "aucune préférence enregistrée" ? preference.detail + "." : "",
  ]
    .filter(Boolean)
    .join(" ");

  // La raison courte vient de la règle de conseil, pas du produit : elle dit
  // pourquoi ce conseil surgit pour CE traitement. Y glisser un argument
  // commercial reviendrait à inventer une justification médicale pour vendre.
  const shortReason = opportunity.shortReason;

  // Le pourquoi lu par le patient vient de la règle de conseil, comme la
  // phrase de comptoir. L'argumentaire commercial du produit n'y entre pas :
  // « proposé dans le cadre de votre traitement » collé derrière une accroche
  // marketing n'explique rien — le patient a besoin du LIEN entre son
  // ordonnance et ce qu'on lui propose, et c'est la règle qui le connaît.
  const patientReason = opportunity.patientReasonTemplate.replaceAll(
    "{product}",
    product.name,
  );

  // La phrase de comptoir vient de la règle de conseil, jamais de l'argumentaire
  // commercial du produit : seul le nom de la référence est inséré ici.
  const counterScript = opportunity.counterScriptTemplate.replaceAll(
    "{product}",
    product.name,
  );

  return {
    opportunityKey: opportunity.key,
    productId: product.id,
    shortReason,
    totalScore,
    breakdown,
    justification,
    patientReason,
    counterScript,
    precautions: [...product.precautions, ...opportunity.safetyNotes],
    explanation,
    // Pour le départage entre équivalentes et la justification du pharmacien — jamais pour le patient.
    marginCents: commercial.marginCents,
    reimbursed: product.reimbursed ?? null,
  };
}
