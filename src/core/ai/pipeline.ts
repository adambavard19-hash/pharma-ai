import { rangeKey } from "@/core/counter/same-range";
import { capShownAdvice } from "./advice-cap";
import type { PriorityRankings } from "./priority-ranking";
import {
  ENGINE_VERSION,
  MAX_ALTERNATIVES_PER_ADVICE,
  MAX_RECOMMENDATIONS_PER_PRESCRIPTION,
  MAX_ADVICE_SHOWN,
  RECOMMENDATION_MIN_RELEVANCE,
  RECOMMENDATION_MIN_SCORE,
} from "@/config/constants";
import { acceptsProductForRule, detectAdviceOpportunities, fallbackFor, type AdviceRule } from "./engines/advice";
import { findCandidateProducts } from "./engines/matching";
import {
  evaluateKnowledgeCoverage,
  evaluateOpportunitySafety,
  evaluateProductSafety,
} from "./engines/safety";
import { scoreProductForOpportunity } from "./engines/scoring";
import {
  describeCoverage,
  detectInteractions,
  interactionFindings,
  type InteractionCatalogState,
  type InteractionClassMember,
  type InteractionRule,
} from "../interactions";
import type { TreatmentUnderstanding } from "../understanding";
import { deriveOutcome } from "./outcome";
import { adviceFamilyOf, countByFamily, describeFamilyMix, FAMILY_LABELS } from "./family";
import { reserveFamilies, type PortfolioProfile } from "./portfolio";
import { TREE_RULE_KEYS } from "../counter/question-tree";
import { matchesAny } from "./engines/product-name";
import { evaluateVigilances, tagsIntersect, vigilanceMessage } from "./engines/vigilance";
import { chooseAmongEquivalents, clinicalSignature, commercialJustification, TIEBREAK_LABELS, type TiebreakContext } from "./engines/tiebreak";
import { formatCents } from "@/lib/format";
import { declaredContraindicationFor, suggestionVigilances } from "./engines/population-vigilance";
import { buildAssociationAdvice, type AssociationInput } from "./engines/associations";
import { applyOverstockCampaigns, type OverstockInput } from "./engines/overstock";
import { rangeRankFor, type PreferredRangeInput } from "../catalog/preferred-ranges";
import { moduleOfProduct, type AdviceModuleChoice } from "./advice-modules";
import { productMatchesBrand } from "../catalog/brand";
import type {
  AnalysisResult,
  CatalogProduct,
  CompanionSuggestion,
  DrugKnowledge,
  OfficialDrugFacts,
  OpportunityCoverage,
  PatientContext,
  PharmacyRuleInput,
  PipelineStageName,
  PipelineStageTrace,
  ProductValidationHistory,
  SafetyFindingResult,
  ScoredAlternative,
  ScoredRecommendation,
  TreatmentExplanationResult,
} from "./types";

/**
 * ORCHESTRATEUR DU MOTEUR PHARMA.AI
 *
 * L'ordre des étapes est structurel, pas conventionnel : chaque étape ne reçoit
 * que la sortie de la précédente. Il est donc impossible qu'une considération
 * commerciale influence la sécurité ou la pertinence, puisque l'étape
 * commerciale n'intervient qu'en toute fin de chaîne, sur un ensemble déjà
 * filtré.
 *
 *   SÉCURITÉ → COMPRÉHENSION → PERTINENCE → APPARIEMENT STOCK → SCORE →
 *   OPTIMISATION COMMERCIALE AUTORISÉE
 *
 * Cette fonction est PURE : elle ne lit ni base de données ni API. Elle est
 * donc directement testable (voir src/core/ai/__tests__/pipeline.test.ts).
 */

export type PipelineInput = {
  lines: {
    lineIndex: number;
    drugName: string | null;
    posology: string | null;
    durationDays: number | null;
    confirmed: boolean;
  }[];
  knowledge: Map<string, DrugKnowledge | null>;
  /**
   * Faits officiels par nom de médicament, quand la ligne a été rattachée au
   * catalogue national. Absent = aucun catalogue officiel connecté : le moteur
   * de sécurité le dit alors explicitement plutôt que de se taire.
   */
  official?: Map<string, OfficialDrugFacts | null>;
  patient: PatientContext;
  catalog: CatalogProduct[];
  rules: PharmacyRuleInput[];
  history: ProductValidationHistory;
  /** Explications produites par l'`AIProvider` à partir du référentiel. */
  explanations: TreatmentExplanationResult[];
  /** Signaux remontés par l'étape d'extraction. */
  extractionFindings: SafetyFindingResult[];
  /**
   * Tout ce qu'il faut pour croiser les médicaments prescrits entre eux.
   *
   * Absent = aucun référentiel d'interactions n'est chargé. Le moteur le DIT
   * alors explicitement : il ne se contente pas de ne rien trouver.
   */
  interactions?: {
    /** Substances actives par index de ligne, issues du catalogue national. */
    substancesByLine: Map<number, { key: string; label: string }[]>;
    rules: InteractionRule[];
    classMembers: InteractionClassMember[];
    catalog: InteractionCatalogState;
  };
  /**
   * La compréhension du traitement par l'`AIProvider` : classification des
   * médicaments et besoins complémentaires, déjà validés par le domaine.
   * Absent = fournisseur déterministe, le moteur travaille sur la seule
   * couche éditoriale et la trace le dit.
   */
  understanding?: TreatmentUnderstanding | null;
  usedSimulatedProviders: boolean;
  maxRecommendations?: number;
  /** Ce que le comptoir montre au plus, tout compris (MAX_ADVICE_SHOWN, advice-cap.ts). */
  maxShown?: number;
  /**
   * L'état du stock de l'officine, indépendamment des candidats chargés :
   * `configured` est vrai dès qu'une référence existe, même à zéro. Absent, on
   * se fie au catalogue reçu.
   */
  stock?: { configured: boolean; referenceCount: number };
  /**
   * Gammes privilégiées de l'officine. Elles ne départagent que des références
   * cliniquement équivalentes (engines/tiebreak.ts) : jamais un score, jamais
   * une entrée dans le jeu. Les challenges laboratoires, eux, n'entrent pas ici.
   */
  preferredRanges?: PreferredRangeInput[];
  /**
   * Les modules de conseil choisis par l'officine (phytothérapie, aromathérapie, médicaments conseil) : pour chaque
   * conseil, une référence admise de ces modules passe devant les autres (core/ai/advice-modules).
   */
  adviceModules?: AdviceModuleChoice[];
  /** La compréhension IA a manqué (fournisseur absent ou appel en échec). */
  aiUnavailable?: boolean;
  /**
   * Les associations de produits de l'officine (second axe du conseil : un produit conseil en appelle un autre) et les
   * lignes de la vente qui SONT un produit du stock. Absent : aucune association à appliquer.
   */
  associations?: AssociationInput;
  /** Les campagnes de surstock de l'officine (engines/overstock.ts) : leur produit passe en premier, sous les mêmes garde-fous. */
  overstock?: OverstockInput;
  /** Les règles de conseil supprimées par l'équipe PharmaBoost, pour toutes les officines : elles ne se déclenchent pas (central-advice.ts). */
  disabledRuleKeys?: string[];
  /** L'ordre des conseils par famille de médicaments, choisi dans la console (priority-ranking.ts). */
  priorityRankings?: PriorityRankings;
  /** Les conseils ajoutés depuis la console de PharmaBoost : ils s'ajoutent aux règles du code. */
  customRules?: AdviceRule[];
  /** Les équivalents validés de chaque conseil : clé de la règle → codes-barres (advice_equivalents, « rule:<clé> »). */
  ruleEquivalents?: Record<string, string[]>;
  /**
   * Donna (15 déc. 2026, après l'ACCU-CHEK proposé pour la rosuvastatine) : au comptoir, un conseil ne propose QUE les produits
   * précis validés pour lui dans la console (`ruleEquivalents`) — jamais un produit du stock trouvé par son rayon ou ses
   * étiquettes. Un conseil sans produit validé ne propose rien.
   */
  onlyValidatedProducts?: boolean;
};

type StageRecorder = {
  trace: PipelineStageTrace[];
  run: <T>(
    stage: PipelineStageName,
    label: string,
    inputCount: number,
    fn: () => { output: T; count: number; notes?: string[]; status?: PipelineStageTrace["status"] },
  ) => T;
};

function createRecorder(): StageRecorder {
  const trace: PipelineStageTrace[] = [];
  return {
    trace,
    run(stage, label, inputCount, fn) {
      const startedAt = Date.now();
      const result = fn();
      trace.push({
        stage,
        label,
        status: result.status ?? "OK",
        durationMs: Date.now() - startedAt,
        inputCount,
        outputCount: result.count,
        notes: result.notes ?? [],
      });
      return result.output;
    },
  };
}

/**
 * Croisement des médicaments prescrits entre eux.
 *
 * Renvoie aussi `covered` : vrai lorsqu'un référentiel a réellement servi. Ce
 * booléen évite de répéter, ligne à ligne, un avertissement d'absence de
 * données que la phrase de couverture dit déjà mieux — et une fois.
 */
function analyseInteractions(
  usableLines: PipelineInput["lines"],
  input: PipelineInput["interactions"],
): { findings: SafetyFindingResult[]; notes: string[]; covered: boolean } {
  if (!input) {
    const coverage = describeCoverage({
      catalog: { status: "NOT_LOADED" },
      analysedCount: 0,
      unanalysedCount: usableLines.length,
    });
    return {
      findings: interactionFindings(
        { matches: [], overlaps: [], analysedLineIds: [], unanalysedLineIds: [] },
        coverage,
      ),
      notes: [coverage.headline],
      covered: false,
    };
  }

  const analysis = detectInteractions({
    lines: usableLines.map((line) => ({
      id: String(line.lineIndex),
      label: line.drugName ?? `Ligne ${line.lineIndex + 1}`,
      substances: input.substancesByLine.get(line.lineIndex) ?? [],
    })),
    rules: input.rules,
    classMembers: input.classMembers,
  });

  const coverage = describeCoverage({
    catalog: input.catalog,
    analysedCount: analysis.analysedLineIds.length,
    unanalysedCount: analysis.unanalysedLineIds.length,
  });

  const notes = [coverage.headline];
  if (analysis.matches.length > 0) {
    notes.push(`${analysis.matches.length} interaction(s) déclarée(s) par le référentiel.`);
  }
  if (analysis.overlaps.length > 0) {
    notes.push(`${analysis.overlaps.length} redondance(s) de substance active.`);
  }

  return {
    findings: interactionFindings(analysis, coverage),
    notes,
    // Une couverture ne vaut que si le référentiel a pu être confronté à
    // quelque chose : chargé mais aucune ligne rattachée, il n'a rien couvert.
    covered: coverage.loaded && analysis.analysedLineIds.length > 0,
  };
}

export function runAnalysisPipeline(input: PipelineInput): AnalysisResult {
  const recorder = createRecorder();
  const blockedReasons: string[] = [];
  const maxRecommendations =
    input.maxRecommendations ?? MAX_RECOMMENDATIONS_PER_PRESCRIPTION;

  // Seules les lignes confirmées par un professionnel alimentent l'analyse.
  const usableLines = input.lines.filter((l) => l.confirmed && l.drugName);

  // ---------------------------------------------------------------- ÉTAPE 1
  // SÉCURITÉ — couverture du référentiel + signaux d'extraction.
  const safetyFindings = recorder.run(
    "SAFETY",
    "Contrôles de sécurité",
    input.lines.length,
    () => {
      // Les interactions d'abord : c'est leur résultat qui décide si le
      // moteur a le droit de se taire sur le sujet ligne à ligne.
      const interaction = analyseInteractions(usableLines, input.interactions);
      const coverage = evaluateKnowledgeCoverage(usableLines, input.knowledge, input.official, {
        interactionsCovered: interaction.covered,
      });
      const all = [...input.extractionFindings, ...coverage, ...interaction.findings];
      const notes: string[] = [...interaction.notes];

      const unconfirmed = input.lines.length - usableLines.length;
      if (unconfirmed > 0) {
        notes.push(
          `${unconfirmed} ligne(s) non confirmée(s) par un professionnel : exclue(s) de l'analyse.`,
        );
      }

      const blocking = all.filter((f) => f.severity === "BLOCKING");
      if (blocking.length > 0) {
        notes.push(`${blocking.length} signal(aux) bloquant(s).`);
      }

      return {
        output: all,
        count: all.length,
        notes,
        status: blocking.length > 0 ? ("PARTIAL" as const) : ("OK" as const),
      };
    },
  );

  if (usableLines.length === 0) {
    blockedReasons.push(
      "Aucune ligne d'ordonnance confirmée : l'analyse ne peut pas être conduite.",
    );
    return {
      engineVersion: ENGINE_VERSION,
      status: "FAILED",
      outcome: "ENGINE_ERROR",
      safetyFindings,
      explanations: [],
      opportunities: [],
      recommendations: [],
      trace: recorder.trace,
      blockedReasons,
      usedSimulatedProviders: input.usedSimulatedProviders,
      vigilances: [],
    };
  }

  // ---------------------------------------------------------------- ÉTAPE 2
  // COMPRÉHENSION DU TRAITEMENT — reformulation de données référencées.
  const explanations = recorder.run(
    "TREATMENT_UNDERSTANDING",
    "Compréhension du traitement",
    usableLines.length,
    () => {
      const unavailable = input.explanations.filter((e) => e.source === "UNAVAILABLE");
      const notes: string[] = [];

      const understanding = input.understanding;
      if (understanding) {
        notes.push(
          `Compréhension par ${understanding.providerId} : ${understanding.drugs.length} médicament(s) classé(s), ${understanding.needs.length} besoin(s) complémentaire(s) identifié(s).`,
        );
        // Le modèle n'a pas répondu pour ces lignes : la trace ne doit pas lui attribuer leur famille.
        const official = understanding.drugs.filter((drug) => drug.source === "OFFICIAL").length;
        if (official > 0) notes.push(`Dont ${official} d'après la famille officielle (Open Medic, Assurance Maladie), faute de réponse du modèle.`);
        if (understanding.context.summary) notes.push(understanding.context.summary);
        for (const need of understanding.needs) {
          notes.push(`Besoin ${need.key} (${Math.round(need.confidence * 100)} %) : ${need.justification}`);
        }
        for (const warning of understanding.warnings) notes.push(`Écarté à la validation — ${warning}`);
      } else {
        notes.push(
          "Aucune compréhension IA : fournisseur déterministe, seule la couche éditoriale alimente les règles.",
        );
      }

      if (unavailable.length > 0) {
        notes.push(
          `${unavailable.length} médicament(s) sans information référencée : aucune explication n'a été produite.`,
        );
      }
      return {
        output: input.explanations,
        count: input.explanations.length,
        notes,
        status: unavailable.length > 0 ? ("PARTIAL" as const) : ("OK" as const),
      };
    },
  );

  // ---------------------------------------------------------------- ÉTAPE 3
  // PERTINENCE — opportunités de conseil, sans aucun accès au catalogue.
  const drugsForAdvice = usableLines.map((line) => ({
    lineIndex: line.lineIndex,
    drugName: line.drugName as string,
    knowledge: input.knowledge.get((line.drugName as string).toLowerCase()) ?? null,
    // Le nom officiel prend le pas sur le texte du prescripteur quand la ligne
    // a été rattachée : il est vérifiable dans le catalogue national.
    officialName: input.official?.get((line.drugName as string).toLowerCase())?.name ?? null,
    officialSubstance:
      input.official?.get((line.drugName as string).toLowerCase())?.substances[0] ?? null,
    // La durée prescrite, quand la ligne la porte : une règle qui ne vaut que
    // pour un traitement long (corticoïde au long cours) s'en sert pour ne pas
    // poser sa question à une cure de cinq jours. Inconnue, elle reste `null`.
    durationDays: line.durationDays ?? null,
  }));

  const rawOpportunities = recorder.run(
    "ADVICE_OPPORTUNITIES",
    "Opportunités de conseil",
    drugsForAdvice.length,
    () => {
      const detected = detectAdviceOpportunities({
        drugs: drugsForAdvice,
        patient: input.patient,
        needs: input.understanding?.needs ?? [],
        disabledRuleKeys: input.disabledRuleKeys && input.disabledRuleKeys.length > 0 ? new Set(input.disabledRuleKeys) : undefined,
        extraRules: input.customRules,
        priorityRankings: input.priorityRankings,
      });
      const refused = input.disabledRuleKeys?.length ?? 0;
      return {
        output: detected,
        count: detected.length,
        notes: [
          ...(refused > 0 ? [`${refused} règle(s) de conseil supprimée(s) par l'équipe PharmaBoost : elles ne se déclenchent pas.`] : []),
          ...(detected.length === 0 ? ["Aucune opportunité de conseil identifiée pour ce traitement."] : []),
        ],
      };
    },
  );

  // ---------------------------------------------------------------- ÉTAPE 4
  // SÉCURITÉ (2e passe) — filtrage des opportunités et des produits.
  const knownDrugs = drugsForAdvice
    .map((d) => d.knowledge)
    .filter((k): k is DrugKnowledge => k !== null);

  // Vigilances : ce que le traitement impose de savoir avant tout conseil.
  // Elles sont écrites dans des règles sourcées, jamais formulées à la volée.
  const vigilances = evaluateVigilances(knownDrugs);
  const vigilanceFindings: SafetyFindingResult[] = vigilances.map((vigilance) => ({
    severity: vigilance.severity,
    code: `VIGILANCE_${vigilance.kind}`,
    message: vigilanceMessage(vigilance),
    subjectType: "PRESCRIPTION_LINE",
    subjectId: vigilance.drugNames.join(", "),
    source: `vigilance-rules@${vigilance.version}`,
    details: {
      key: vigilance.key,
      version: vigilance.version,
      kind: vigilance.kind,
      title: vigilance.title,
      subtitle: vigilance.subtitle,
      drugNames: vigilance.drugNames,
      explanation: vigilance.explanation,
      concerned: vigilance.concerned,
      patientAdvice: vigilance.patientAdvice,
      sources: vigilance.sources,
    },
  }));
  const vigilanceBlockTags = vigilances.flatMap((vigilance) => vigilance.blockTags);

  const opportunitySafety = evaluateOpportunitySafety(
    rawOpportunities,
    input.patient,
    knownDrugs,
  );
  // Un conseil qui porte une étiquette écartée par une vigilance ne se propose
  // pas — même si sa règle, prise seule, était pertinente.
  for (const opportunity of rawOpportunities) {
    const hit = tagsIntersect(opportunity.matchingTags, vigilanceBlockTags);
    if (hit.length === 0 || opportunitySafety.blockedOpportunityKeys.has(opportunity.key)) continue;
    opportunitySafety.blockedOpportunityKeys.add(opportunity.key);
    opportunitySafety.findings.push({
      severity: "BLOCKING",
      code: "VIGILANCE_BLOCKED",
      message: `Conseil « ${opportunity.title} » écarté : ${hit.join(", ")} déconseillé avec ce traitement.`,
      subjectType: "OPPORTUNITY",
      subjectId: opportunity.key,
      source: "vigilance-rules",
    });
  }
  // Les substances de l'ordonnance, telles que publiées par le catalogue
  // national. Elles servent à écarter un conseil qui doublerait une dose.
  const prescribedSubstances = [
    ...new Set(
      usableLines.flatMap(
        (line) => input.official?.get((line.drugName as string).toLowerCase())?.substances ?? [],
      ),
    ),
  ];

  const productSafety = evaluateProductSafety(
    input.catalog,
    input.patient,
    prescribedSubstances,
  );
  // Une référence qui porte une étiquette écartée par une vigilance (potassium
  // sous diurétique hyperkaliémiant, millepertuis sous anticoagulant) sort du
  // jeu, quelle que soit la règle qui aurait pu l'appeler.
  for (const product of input.catalog) {
    const hit = tagsIntersect(product.matchingTags, vigilanceBlockTags);
    if (hit.length === 0 || productSafety.blockedProductIds.has(product.id)) continue;
    productSafety.blockedProductIds.add(product.id);
    productSafety.findings.push({
      severity: "INFO",
      code: "VIGILANCE_PRODUCT_EXCLUDED",
      message: `« ${product.name} » écarté : ${hit.join(", ")} déconseillé avec ce traitement.`,
      subjectType: "PRODUCT",
      subjectId: product.id,
      source: "vigilance-rules",
    });
  }

  // Une contre-indication que le pharmacien a déclarée sur sa fiche produit
  // (grossesse, asthme…) écarte la référence quand le patient est concerné.
  for (const product of input.catalog) {
    if (productSafety.blockedProductIds.has(product.id)) continue;
    const population = declaredContraindicationFor(product, input.patient);
    if (!population) continue;
    productSafety.blockedProductIds.add(product.id);
    productSafety.findings.push({
      severity: "BLOCKING",
      code: "PRODUCT_CONTRAINDICATED_DECLARED",
      message: `« ${product.name} » écarté : contre-indiqué (${population.toLowerCase()}) selon la fiche produit de l'officine.`,
      subjectType: "PRODUCT",
      subjectId: product.id,
      source: "product-vigilances",
    });
  }

  const allSafetyFindings = [
    ...safetyFindings,
    ...vigilanceFindings,
    ...opportunitySafety.findings,
    ...productSafety.findings,
  ];

  const opportunities = rawOpportunities.map((opportunity) =>
    opportunitySafety.blockedOpportunityKeys.has(opportunity.key)
      ? {
          ...opportunity,
          isBlocked: true,
          blockReason:
            opportunity.blockReason ??
            opportunitySafety.findings.find((f) => f.subjectId === opportunity.key)
              ?.message ??
            "Écarté par le moteur de sécurité.",
        }
      : opportunity,
  );

  const eligibleOpportunities = opportunities.filter((o) => !o.isBlocked);
  for (const blocked of opportunities.filter((o) => o.isBlocked)) {
    blockedReasons.push(`${blocked.title} : ${blocked.blockReason}`);
  }

  // Ce qui permettra de dire POURQUOI il n'y a rien, si c'est le cas. Le stock
  // est « configuré » dès que l'officine possède une référence, en rayon ou à
  // zéro : un rayon vide et un rayon jamais importé ne se traitent pas pareil.
  const stockConfigured = input.stock?.configured ?? input.catalog.length > 0;
  const matchingSignals = { inStockCandidates: 0, outOfStockCandidates: 0, safetyRemoved: 0 };
  // Pour dire, besoin par besoin, ce que le stock a répondu : références en rupture, par besoin.
  const outOfStockByOpportunity = new Map<string, number>();

  // ---------------------------------------------------------------- ÉTAPE 5
  // APPARIEMENT STOCK — le catalogue n'entre en jeu qu'ici.
  const candidatesByOpportunity = recorder.run(
    "CATALOG_MATCHING",
    "Appariement avec le stock",
    eligibleOpportunities.length,
    () => {
      const map = new Map<string, CatalogProduct[]>();
      const notes: string[] = [];
      // Jamais un produit de la gamme d'une boîte déjà dans la vente (essai de Donna, 16 oct. 2026 : un NEOBIANACID dans la
      // vente faisait proposer un autre NEOBIANACID). La gamme : la marque, ou le premier mot du nom s'il en tient lieu.
      // Une boîte n'est lue que par son nom (« ADIARIL Pdr sbuv… ») quand le produit du stock a aussi sa marque (le
      // laboratoire) : on compare donc la gamme par la marque ET par le premier mot du nom — sinon l'ADIARIL bipé se
      // proposait lui-même, puis passait « Vendu » au bip suivant (fondateur, 21 oct. 2026).
      const saleRanges = new Set(usableLines.map((line) => rangeKey(line.drugName)).filter((key): key is string => key !== null));
      const inSaleRange = (p: CatalogProduct) => [rangeKey(p.name, p.brand), rangeKey(p.name)].some((key) => key !== null && saleRanges.has(key));
      const safeCatalog = input.catalog.filter((p) => !productSafety.blockedProductIds.has(p.id) && !inSaleRange(p));

      for (const opportunity of eligibleOpportunities) {
        // Une règle qui ne propose que des médicaments vérifiés (advice.ts, `verifiedMedicinesOnly`) ne voit pas les
        // produits de l'officine portant un code CIP : leurs conditions de délivrance ne sont pas lues.
        const ruleKey = opportunity.ruleKey ?? opportunity.key;
        const equivalents = input.ruleEquivalents?.[ruleKey];
        if (equivalents?.length) opportunity.equivalentEans = equivalents;
        const allowed = input.onlyValidatedProducts ? new Set(equivalents ?? []) : null;
        const ruleCatalog = safeCatalog.filter((product) => acceptsProductForRule(ruleKey, product) && (allowed === null || (product.ean !== null && product.ean !== undefined && allowed.has(product.ean))));
        const candidates = findCandidateProducts({ opportunity, catalog: ruleCatalog });
        if (candidates.length === 0) {
          // Distinguer « rien ne correspond » de « ça correspond mais c'est à
          // zéro » : ce n'est pas la même information pour le titulaire.
          const outOfStock = findCandidateProducts({
            opportunity,
            catalog: ruleCatalog,
            includeOutOfStock: true,
          }).filter((c) => c.product.stockQuantity <= 0);
          matchingSignals.outOfStockCandidates += outOfStock.length;
          outOfStockByOpportunity.set(opportunity.key, outOfStock.length);
          notes.push(
            outOfStock.length > 0
              ? `« ${opportunity.title} » : ${outOfStock.length} référence(s) adaptée(s) mais en rupture (${outOfStock
                  .slice(0, 3)
                  .map((c) => c.product.name)
                  .join(", ")}).`
              : stockConfigured
                ? `« ${opportunity.title} » : aucune référence de l'officine ne correspond à ce besoin.`
                : `« ${opportunity.title} » : aucune référence — le stock de l'officine n'est pas configuré.`,
          );
        }
        matchingSignals.inStockCandidates += candidates.length;
        map.set(
          opportunity.key,
          candidates.map((c) => c.product),
        );
      }

      return {
        output: map,
        count: [...map.values()].reduce((sum, list) => sum + list.length, 0),
        notes,
      };
    },
  );

  // ---------------------------------------------------------------- ÉTAPE 6
  // SCORE — classement explicable, sécurité et pertinence dominantes.
  const scored = recorder.run(
    "SCORING",
    "Classement explicable",
    [...candidatesByOpportunity.values()].reduce((s, l) => s + l.length, 0),
    () => {
      const results: ScoredRecommendation[] = [];

      for (const opportunity of eligibleOpportunities) {
        const candidates = candidatesByOpportunity.get(opportunity.key) ?? [];
        for (const product of candidates) {
          const result = scoreProductForOpportunity({
            product,
            opportunity,
            patient: input.patient,
            rules: input.rules,
            history: input.history,
            blockedProductIds: productSafety.blockedProductIds,
          });
          // Deux seuils, et le second est le plus important : une proposition
          // doit correspondre au besoin, pas seulement être inoffensive.
          if (!result) {
            // Sécurité produit, contexte patient ou exclusion de l'officine.
            matchingSignals.safetyRemoved += 1;
          } else if (
            result.totalScore >= RECOMMENDATION_MIN_SCORE &&
            result.breakdown.relevance >= RECOMMENDATION_MIN_RELEVANCE
          ) {
            results.push(result);
          }
        }
      }

      return { output: results, count: results.length };
    },
  );

  // Une vigilance qui n'écarte pas mais impose une prise à distance (fer et
  // lévothyroxine) s'écrit en précaution sur la proposition concernée.
  const catalogById = new Map(input.catalog.map((p) => [p.id, p]));
  for (const item of scored) {
    const product = catalogById.get(item.productId);
    if (!product) continue;
    for (const vigilance of vigilances) {
      if (!vigilance.precautionText || tagsIntersect(product.matchingTags, vigilance.cautionTags).length === 0) continue;
      if (!item.precautions.includes(vigilance.precautionText)) item.precautions.push(vigilance.precautionText);
    }
  }

  // Vigilances patient (grossesse, asthme…) de la règle et de la fiche produit,
  // et date courte de la référence : avant le départage, pour qu'une référence
  // plus signalée ne soit jamais tenue pour équivalente à une autre.
  const populationsByOpportunity = new Map(eligibleOpportunities.map((o) => [o.key, o.populations ?? []]));
  for (const item of scored) {
    const product = catalogById.get(item.productId);
    if (!product) continue;
    item.vigilances = suggestionVigilances(populationsByOpportunity.get(item.opportunityKey) ?? [], product, input.patient);
    item.shortDate = product.shortDate ?? null;
  }

  // ---------------------------------------------------------------- ÉTAPE 7
  // OPTIMISATION COMMERCIALE AUTORISÉE — dernière étape, périmètre restreint.
  // Elle ne peut QUE : (a) retenir une référence parmi des candidates déjà
  // jugées cliniquement équivalentes, (b) limiter le nombre de propositions
  // (une même référence une seule fois, puis un plafond de conseils qui garde
  // une place à chaque famille de produit), (c) montrer, à côté de chaque
  // conseil retenu, les autres candidates déjà admises pour le même besoin.
  // Elle ne peut jamais réintroduire une référence écartée en amont.
  const recommendations = recorder.run(
    "COMMERCIAL_OPTIMIZATION",
    "Optimisation commerciale autorisée",
    scored.length,
    () => {
      const byOpportunity = new Map<string, ScoredRecommendation[]>();
      const opportunityByKeyEarly = new Map(eligibleOpportunities.map((o) => [o.key, o]));
      for (const item of scored) {
        // Une routine d'un laboratoire ne propose que ses produits : une autre marque n'entre pas, l'étape reste vide.
        const labStep = opportunityByKeyEarly.get(item.opportunityKey)?.routine;
        if (labStep?.brandOnly && labStep.brand) {
          const product = catalogById.get(item.productId);
          if (!product || !productMatchesBrand(product, labStep.brand)) continue;
        }
        const list = byOpportunity.get(item.opportunityKey) ?? [];
        list.push(item);
        byOpportunity.set(item.opportunityKey, list);
      }

      const selected: ScoredRecommendation[] = [];
      const notes: string[] = [];
      const opportunityByKey = new Map(eligibleOpportunities.map((o) => [o.key, o]));

      // Une routine se propose dans une même gamme quand le stock le permet :
      // parmi les références jugées proches du meilleur score à chaque étape,
      // la marque qui couvre le plus d'étapes l'emporte, celle que l'officine
      // met en avant d'abord. Une marque ne fait jamais monter une référence
      // moins pertinente : l'écart admis reste étroit.
      const ROUTINE_BRAND_TOLERANCE = 0.15;
      const preferredBrands = input.rules.filter((r) => r.type === "PREFER_BRAND" && r.brand).map((r) => (r.brand as string).toLowerCase());
      const brandOf = (product: CatalogProduct | undefined) => (product?.brand ?? product?.name.split(/\s+/)[0] ?? "").toLowerCase();
      const routineGroups = new Map<string, string[]>();
      for (const key of byOpportunity.keys()) {
        const routine = opportunityByKey.get(key)?.routine;
        // Une routine de la console a une gamme par étape : on ne lui cherche pas de gamme commune.
        if (routine && !routine.perStepBrands) routineGroups.set(routine.key, [...(routineGroups.get(routine.key) ?? []), key]);
      }
      const routineBrand = new Map<string, string>();
      for (const [routineKey, keys] of routineGroups) {
        const coverage = new Map<string, number>();
        const rangeBrands = new Set<string>();
        for (const key of keys) {
          const list = [...(byOpportunity.get(key) ?? [])].sort((a, b) => b.totalScore - a.totalScore);
          const best = list[0];
          if (!best) continue;
          const near = list.filter((i) => best.totalScore - i.totalScore < ROUTINE_BRAND_TOLERANCE);
          const brands = new Set(near.map((i) => brandOf(catalogById.get(i.productId))).filter(Boolean));
          for (const brand of brands) coverage.set(brand, (coverage.get(brand) ?? 0) + 1);
          const category = opportunityByKey.get(key)?.category ?? null;
          for (const i of near) {
            const product = catalogById.get(i.productId);
            if (product && rangeRankFor(product, category, input.preferredRanges ?? []) !== null) rangeBrands.add(brandOf(product));
          }
        }
        // À couverture égale, la marque mise en avant l'emporte, puis une gamme
        // privilégiée qui s'applique à ces étapes : jamais au point de compter une étape de plus.
        const weight = (entry: [string, number]) => entry[1] + (preferredBrands.includes(entry[0]) ? 0.5 : 0) + (rangeBrands.has(entry[0]) ? 0.25 : 0);
        const ranked = [...coverage.entries()].sort((a, b) => weight(b) - weight(a));
        if (ranked[0] && ranked[0][1] >= 2) {
          routineBrand.set(routineKey, ranked[0][0]);
          notes.push(`Routine « ${routineKey} » : gamme ${ranked[0][0]} retenue sur ${ranked[0][1]} étape(s) sur ${keys.length}${preferredBrands.includes(ranked[0][0]) ? " (marque mise en avant par l'officine)" : ""}.`);
        }
      }

      // Le contexte du départage d'un conseil : le même pour retenir sa référence et pour ordonner ses autres choix.
      const tiebreakContextFor = (key: string): TiebreakContext => {
        const preferPatterns = opportunityByKey.get(key)?.productPrefer ?? [];
        const opportunityCategory = opportunityByKey.get(key)?.category ?? null;
        const step = opportunityByKey.get(key)?.routine;
        // L'étape d'une routine de la console (fondateur, 28 oct. 2026) : d'abord une gamme prioritaire du titulaire, puis le produit
        // choisi dans la console, puis sa gamme ; ensuite le départage habituel (date courte, challenge, marge).
        if (step?.perStepBrands) {
          return {
            formulaRank: (item) => {
              const product = catalogById.get(item.productId);
              if (!product) return 3;
              if (rangeRankFor(product, opportunityCategory, input.preferredRanges ?? []) !== null) return 0;
              if (step.ean && product.ean === step.ean) return 1;
              if (step.brand && productMatchesBrand(product, step.brand)) return 2;
              return 3;
            },
            rangeRank: (item) => {
              const product = catalogById.get(item.productId);
              return product ? rangeRankFor(product, opportunityCategory, input.preferredRanges ?? []) : null;
            },
            shortDate: (item) => catalogById.get(item.productId)?.shortDate ?? null,
            hasChallenge: (item) => Boolean(catalogById.get(item.productId)?.activeChallenge),
            timesProposed: (item) => input.history[item.productId]?.proposed ?? 0,
          };
        }
        return {
          // L'ordre des formules préférées par la règle : le premier motif qui
          // reconnaît la référence l'emporte (« écran » avant « acide
          // hyaluronique » pour un œil sec devant un écran).
          formulaRank: (item) => {
            const name = catalogById.get(item.productId)?.name ?? "";
            const index = preferPatterns.findIndex((pattern) => matchesAny([pattern], name));
            return index === -1 ? preferPatterns.length : index;
          },
          rangeRank: (item) => {
            const product = catalogById.get(item.productId);
            return product ? rangeRankFor(product, opportunityCategory, input.preferredRanges ?? []) : null;
          },
          shortDate: (item) => catalogById.get(item.productId)?.shortDate ?? null,
          hasChallenge: (item) => Boolean(catalogById.get(item.productId)?.activeChallenge),
          timesProposed: (item) => input.history[item.productId]?.proposed ?? 0,
        };
      };

      // Les conseils dont la seule référence (aucune équivalente non remboursée) est remboursée.
      const reimbursedOnlyKeys = new Set<string>();
      for (const [key, list] of byOpportunity) {
        // La clinique seule désigne la meilleure référence ; les critères de
        // l'officine ne départagent que des références cliniquement
        // équivalentes (même sécurité, même adéquation, mêmes vigilances).
        // Les modules de l'officine (fondateur, 29 oct. 2026) : parmi les références déjà admises pour ce conseil, celles de
        // ses modules d'abord ; aucune : le choix habituel. Le module ne fait entrer aucune référence écartée.
        const modules = input.adviceModules ?? [];
        const inModule = modules.length > 0 ? list.filter((item) => { const product = catalogById.get(item.productId); return product ? moduleOfProduct(product, modules) !== null : false; }) : [];
        const usesModule = inModule.length > 0 && inModule.length < list.length;
        const ruling = chooseAmongEquivalents(usesModule ? inModule : list, tiebreakContextFor(key));
        const clinicalBest = usesModule ? chooseAmongEquivalents(list, tiebreakContextFor(key)).chosen : ruling.chosen;
        const decision = usesModule && clinicalBest !== ruling.chosen ? { ...ruling, criterion: "MODULE" as const } : ruling;
        if (decision.criterion === "MODULE") notes.push(`« ${key} » : référence du module de conseil de l'officine retenue (${moduleOfProduct(catalogById.get(decision.chosen.productId)!, modules)}).`);
        const best = decision.best;
        list.sort((a, b) => (a === best ? -1 : b === best ? 1 : 0));
        // Le départage commercial se lit dans la justification du pharmacien (marge HT, référence remboursée), jamais
        // dans ce que lit le patient : `patientReason` et la phrase de comptoir restent ceux de la règle.
        const commercialNote = commercialJustification(decision, formatCents);
        const chosen = {
          ...decision.chosen,
          tiebreak: decision.criterion,
          ...(commercialNote ? { justification: `${decision.chosen.justification} ${commercialNote}` } : {}),
        };
        if (chosen.reimbursed === true && !decision.equivalents.some((item) => item.reimbursed !== true)) {
          reimbursedOnlyKeys.add(key);
          notes.push(`« ${key} » : seule une référence remboursée répond à ce conseil — aucune équivalente non remboursée en stock.`);
        }

        // La note est émise dès qu'un départage a eu lieu, même lorsqu'il
        // confirme la référence déjà en tête : la trace doit refléter ce qui
        // s'est réellement passé, pas seulement ce qui a changé.
        if (decision.equivalents.length > 1) {
          const changed = chosen.productId !== best.productId;
          notes.push(
            `« ${key} » : ${decision.equivalents.length} références cliniquement équivalentes, départage commercial ${decision.criterion ? `(${TIEBREAK_LABELS[decision.criterion]})` : "(sans critère décisif)"}${changed ? " (référence retenue modifiée)" : " (référence en tête confirmée)"}.`,
          );
        }

        const routine = opportunityByKey.get(key)?.routine ?? null;
        if (!routine) {
          selected.push(chosen);
          continue;
        }
        const brand = routineBrand.get(routine.key);
        // La cohérence de gamme tolère un petit écart de pertinence, jamais un
        // écart de sécurité : l'étape de la marque doit être aussi sûre et
        // aussi peu signalée que la meilleure.
        const sameBrand = brand
          ? list.find(
              (i) =>
                best.totalScore - i.totalScore < ROUTINE_BRAND_TOLERANCE &&
                brandOf(catalogById.get(i.productId)) === brand &&
                i.breakdown.safety >= best.breakdown.safety &&
                i.breakdown.patientFit >= best.breakdown.patientFit &&
                clinicalSignature({ ...i, breakdown: best.breakdown }) === clinicalSignature(best),
            )
          : undefined;
        if (sameBrand && sameBrand.productId !== chosen.productId) {
          notes.push(`« ${key} » : référence ${brand} retenue pour la cohérence de la routine.`);
        }
        selected.push({ ...(sameBrand ?? chosen), routine });
      }

      // Une routine qui demande au moins N étapes (advice.ts, `minSteps`) et n'en trouve pas assez en rayon s'efface : ses
      // conseils seuls reprennent (une « prise en charge globale » d'une seule étape n'en est pas une).
      const stepsFound = new Map<string, number>();
      for (const item of selected) if (item.routine) stepsFound.set(item.routine.key, (stepsFound.get(item.routine.key) ?? 0) + 1);
      const tooShort = (item: ScoredRecommendation) => Boolean(item.routine?.minSteps && (stepsFound.get(item.routine.key) ?? 0) < item.routine.minSteps);
      for (const item of selected.filter(tooShort)) notes.push(`« ${item.opportunityKey} » : routine incomplète en rayon, ses conseils seuls la remplacent.`);
      const complete = selected.filter((item) => !tooShort(item));
      selected.length = 0;
      selected.push(...complete);

      // Une référence déjà retenue dans une routine ne se propose pas une
      // seconde fois seule : la protection solaire du traitement par
      // isotrétinoïne est l'étape « protéger », pas un conseil à part.
      const routineProducts = new Set(selected.filter((item) => item.routine).map((item) => item.productId));
      const routineTags = selected
        .filter((item) => item.routine)
        .flatMap((item) => opportunityByKey.get(item.opportunityKey)?.matchingTags ?? []);
      const coveredByRoutine = (item: ScoredRecommendation) =>
        !item.routine &&
        (routineProducts.has(item.productId) ||
          tagsIntersect(opportunityByKey.get(item.opportunityKey)?.matchingTags ?? [], routineTags).length > 0);
      for (const item of selected) {
        if (coveredByRoutine(item)) notes.push(`« ${item.opportunityKey} » : besoin déjà couvert par une étape de routine, non répété.`);
      }
      // Un conseil de repli s'efface devant celui qu'il remplace quand celui-ci a retenu une référence (advice.ts,
      // `fallbackFor`) : le lavage oculaire ne s'affiche pas à côté du collyre anti-allergique. Sans lui, il reste. Il reste
      // aussi quand une ligne qui l'a ouvert n'a pas ouvert la règle principale : sous AMITRIPTYLINE + CÉTIRIZINE, la bouche
      // sèche de l'antidépresseur garde son substitut salivaire, le comprimé à sucer ne parlant que de la cétirizine.
      const linesByRule = new Map<string, Set<number>>();
      for (const item of selected) {
        const opportunity = opportunityByKey.get(item.opportunityKey);
        const key = opportunity?.ruleKey ?? item.opportunityKey;
        linesByRule.set(key, new Set([...(linesByRule.get(key) ?? []), ...(opportunity?.triggeredBy ?? []).map((t) => t.lineIndex)]));
      }
      const replacedBy = (item: ScoredRecommendation) => {
        const opportunity = opportunityByKey.get(item.opportunityKey);
        const lines = (opportunity?.triggeredBy ?? []).map((t) => t.lineIndex);
        return fallbackFor(opportunity?.ruleKey ?? item.opportunityKey).find((key) => {
          const covered = linesByRule.get(key);
          return covered !== undefined && lines.every((line) => covered.has(line));
        });
      };
      for (const item of selected) {
        const main = replacedBy(item);
        if (main) notes.push(`« ${item.opportunityKey} » : repli non proposé, « ${main} » a sa référence en rayon.`);
      }
      const deduplicated = selected.filter((item) => !coveredByRoutine(item) && !replacedBy(item));
      selected.length = 0;
      selected.push(...deduplicated);

      const priorityByKey = new Map(
        eligibleOpportunities.map((o) => [o.key, o.priority]),
      );
      // Une routine se classe comme un seul conseil, sur sa meilleure étape,
      // et ses étapes restent ensemble dans l'ordre de la règle.
      const routineScore = new Map<string, number>();
      for (const item of selected) {
        if (item.routine) routineScore.set(item.routine.key, Math.max(routineScore.get(item.routine.key) ?? 0, item.totalScore));
      }
      const rankScore = (item: ScoredRecommendation) => (item.routine ? (routineScore.get(item.routine.key) ?? item.totalScore) : item.totalScore);
      const isSafetyAdvice = (item: ScoredRecommendation) => opportunityByKey.get(item.opportunityKey)?.kind === "SAFETY";
      // Un conseil dont la seule référence en stock est remboursée (aucune équivalente non remboursée n'a pu la
      // remplacer au départage) reste proposé, mais en dernier : le plafond le retire d'abord, sauf s'il est le seul
      // de sa famille de produit (portfolio.ts). On ne le
      // supprime pas — le besoin du patient est réel et la référence lui convient —, mais il ne prend plus la place
      // d'un conseil qui rapporte à l'officine. Un conseil de sécurité et une étape de routine ne bougent jamais.
      // Une remboursée retenue pour sa formule ou par le choix de l'officine devant des équivalentes non remboursées
      // garde sa place : seule la remboursée faute de mieux recule.
      const reimbursedOnly = (item: ScoredRecommendation) =>
        item.reimbursed === true && reimbursedOnlyKeys.has(item.opportunityKey) && !item.routine && !isSafetyAdvice(item);
      selected.sort((a, b) => {
        const reimbursedDelta = Number(reimbursedOnly(a)) - Number(reimbursedOnly(b));
        if (reimbursedDelta !== 0) return reimbursedDelta;
        const priorityDelta =
          (priorityByKey.get(b.opportunityKey) ?? 0) -
          (priorityByKey.get(a.opportunityKey) ?? 0);
        if (priorityDelta !== 0) return priorityDelta;
        if (rankScore(b) !== rankScore(a)) return rankScore(b) - rankScore(a);
        if (a.routine && b.routine && a.routine.key === b.routine.key) return a.routine.stepIndex - b.routine.stepIndex;
        return b.totalScore - a.totalScore;
      });

      // Une même référence ne se propose qu'UNE fois par ordonnance : deux cartes
      // pour le même produit prendraient deux places, compteraient double dans le
      // conseil complet et feraient deux lignes de panier (acheter « MAG 2 » deux
      // fois). La première carte dans l'ordre de la priorité clinique la garde, un
      // conseil de sécurité passant avant tout autre ; l'autre besoin n'est pas
      // reporté sur une référence moins adaptée. Les étapes d'une routine ne sont
      // pas touchées : une référence de routine n'est déjà plus proposée seule.
      // Un conseil du bout de l'arbre de questions du comptoir (la poche de l'épaule, le thermomètre : `TREE_RULE_KEYS`) reste
      // caché tant que le pharmacien n'a pas cliqué la réponse qui le débloque (core/counter/tree-state.ts). Il ne compte donc
      // pas dans le plafond, et les zones ne se disputent pas une même poche : retenu au bip parmi des conseils qu'on ne voit
      // pas, il prenait la place des autres zones — ORD-0337, « Douleur localisée » → « Épaule » : rien, la poche de l'épaule
      // avait été coupée par le plafond de trois au profit de « dos », « genou » et « ailleurs », cachés eux aussi. Deux zones
      // cochées qui retiennent la même poche multi-zones ne la montrent qu'une fois (core/counter/notice.ts) ; une référence
      // déjà montrée par un conseil visible ne revient pas par l'arbre.
      const isTreeAdvice = (item: ScoredRecommendation) => TREE_RULE_KEYS.has(opportunityByKey.get(item.opportunityKey)?.ruleKey ?? item.opportunityKey);
      const owners = new Map<string, ScoredRecommendation>();
      for (const item of selected) {
        if (item.routine || isTreeAdvice(item)) continue;
        const owner = owners.get(item.productId);
        if (!owner || (isSafetyAdvice(item) && !isSafetyAdvice(owner))) owners.set(item.productId, item);
      }
      const distinct = selected.filter((item) => {
        if (item.routine || isTreeAdvice(item) || owners.get(item.productId) === item) return true;
        notes.push(`« ${item.opportunityKey} » : référence déjà proposée pour un autre conseil, non répétée.`);
        return false;
      });
      const visible = distinct.filter((item) => !isTreeAdvice(item));

      // Répartition (retour du fondateur, 13 oct. 2026, MÉTOPIMAZINE + MAALOX : « je veux du conseil sur les deux médicaments
      // scannés ») : avant le plafond, chaque médicament de la vente qui a un conseil possible reçoit son meilleur conseil, dans
      // l'ordre de la priorité clinique ; un deuxième conseil pour un même médicament ne vient qu'après. Un conseil de sécurité
      // reste en tête, et un conseil ouvert par plusieurs médicaments les couvre tous ; une routine compte pour un conseil.
      const linesOf = (item: ScoredRecommendation) => opportunityByKey.get(item.opportunityKey)?.triggeredBy.map((trigger) => trigger.lineIndex) ?? [];
      const covered = new Set<number>();
      const leading = new Set<ScoredRecommendation>();
      const routineLeads = new Map<string, boolean>();
      for (const item of visible) {
        const routineKey = item.routine?.key;
        if (routineKey && routineLeads.has(routineKey)) {
          if (routineLeads.get(routineKey)) leading.add(item);
          continue;
        }
        const lines = routineKey ? visible.filter((other) => other.routine?.key === routineKey).flatMap(linesOf) : linesOf(item);
        const leads = isSafetyAdvice(item) || lines.some((line) => !covered.has(line));
        if (routineKey) routineLeads.set(routineKey, leads);
        if (!leads) continue;
        leading.add(item);
        for (const line of lines) covered.add(line);
      }
      const spread = [...visible.filter((item) => leading.has(item)), ...visible.filter((item) => !leading.has(item))];

      // La limite compte les conseils, et une routine en est un. Avant de
      // tronquer, chaque famille de produit présente dans la liste mérite une
      // place pour son meilleur conseil (src/core/ai/portfolio.ts) : un conseil
      // de sécurité n'est jamais déplacé, ni le premier conseil d'un médicament,
      // ni le seul de sa famille, et sous le plafond rien ne change. La famille
      // se lit sur le produit, elle ne modifie aucun score.
      const profileOf = (item: ScoredRecommendation): PortfolioProfile => {
        const product = catalogById.get(item.productId);
        return {
          family: product ? adviceFamilyOf(product) : "PARAPHARMACIE",
          safety: isSafetyAdvice(item),
          keep: leading.has(item),
          routineKey: item.routine?.key ?? null,
        };
      };
      const balanced = reserveFamilies(spread, maxRecommendations, profileOf);
      const { reservations } = balanced;
      // Ce que la répartition a changé, pour la trace : un conseil gardé au-delà du rang que le plafond seul lui laissait.
      const unitRank = new Map<ScoredRecommendation, number>();
      const routineRank = new Map<string, number>();
      for (const item of visible) {
        const routineKey = item.routine?.key;
        const rank = routineKey && routineRank.has(routineKey) ? (routineRank.get(routineKey) as number) : new Set([...unitRank.values()]).size;
        if (routineKey) routineRank.set(routineKey, rank);
        unitRank.set(item, rank);
      }
      for (const item of balanced.limited) {
        if (leading.has(item) && !item.routine && (unitRank.get(item) ?? 0) >= maxRecommendations) notes.push(`« ${item.opportunityKey} » : gardé pour que chaque médicament de la vente ait son conseil.`);
      }
      const shownProducts = new Set(balanced.limited.map((item) => item.productId));
      const hidden = distinct.filter((item) => {
        if (!isTreeAdvice(item)) return false;
        if (!shownProducts.has(item.productId)) return true;
        notes.push(`« ${item.opportunityKey} » : conseil de l'arbre de questions non gardé, sa référence est déjà montrée par un autre conseil.`);
        return false;
      });
      // L'ordre affiché reste celui de la priorité clinique ; les conseils cachés de l'arbre suivent, hors plafond.
      const limited = [...balanced.limited.sort((a, b) => visible.indexOf(a) - visible.indexOf(b)), ...hidden];
      if (visible.length > balanced.limited.length) {
        notes.push(
          `${visible.length - balanced.limited.length} proposition(s) non affichée(s) : limite de ${maxRecommendations} conseils par ordonnance.`,
        );
      }
      if (hidden.length > 0) notes.push(`${hidden.length} conseil(s) de l'arbre de questions gardé(s) hors plafond : chacun ne se montre qu'après sa réponse.`);
      // Le mélange se compte par conseil, comme le plafond et le bandeau de
      // l'écran : une routine, quel que soit son nombre d'étapes, est UN conseil,
      // de la famille de sa première étape.
      const countedRoutines = new Set<string>();
      const adviceFamilies = balanced.limited.flatMap((item) => {
        if (item.routine) {
          if (countedRoutines.has(item.routine.key)) return [];
          countedRoutines.add(item.routine.key);
        }
        return [profileOf(item).family];
      });
      const mix = describeFamilyMix(countByFamily(adviceFamilies));
      if (mix) notes.push(`Conseil complet : ${mix}.`);
      for (const reservation of reservations) {
        notes.push(`Un conseil de la famille « ${FAMILY_LABELS[reservation.family]} » a été gardé malgré la limite.`);
      }

      // Le produit associé : quand la règle en prévoit un et que la référence
      // l'appelle (un flacon de sérum physiologique appelle une seringue de
      // lavage, un spray non), on le cherche dans le stock, en rayon. Il
      // accompagne la carte ; il n'est jamais ajouté sans un geste.
      const companionFor = (productId: string, opportunityKey: string): { companion: CompanionSuggestion | null; note: string | null } => {
        const product = catalogById.get(productId);
        const rule = opportunityByKey.get(opportunityKey)?.companion;
        if (!rule || !product || !matchesAny([rule.when], product.name)) return { companion: null, note: null };
        // Les motifs sont ordonnés par préférence : le premier qui trouve une
        // référence en rayon l'emporte.
        const eligible = input.catalog.filter(
          (candidate) =>
            candidate.id !== product.id &&
            candidate.isActive &&
            candidate.stockQuantity > 0 &&
            !productSafety.blockedProductIds.has(candidate.id) &&
            !matchesAny(rule.productExclude, candidate.name),
        );
        let companion: CatalogProduct | undefined;
        for (const pattern of rule.productPatterns) {
          companion = eligible.find((candidate) => matchesAny([pattern], candidate.name));
          if (companion) break;
        }
        if (!companion) {
          return { companion: null, note: `« ${product.name} » : ${rule.label.toLowerCase()} recommandé(e), aucune référence en stock.` };
        }
        return {
          companion: {
            productId: companion.id,
            name: companion.name,
            salePriceCents: companion.salePriceCents,
            stockQuantity: companion.stockQuantity,
            label: rule.label,
            reason: rule.reason,
          },
          note: `« ${product.name} » : associé à « ${companion.name} » (${rule.label.toLowerCase()}).`,
        };
      };
      const withCompanions = limited.map((item) => {
        const { companion, note } = companionFor(item.productId, item.opportunityKey);
        if (note) notes.push(note);
        return companion ? { ...item, companion } : item;
      });

      // Les autres références de chaque conseil retenu. Elles se cherchent
      // APRÈS le choix, parmi les candidates que le même besoin a déjà fait
      // passer par la sécurité, les seuils et le stock : elles suivent le
      // conseil, elles ne l'orientent jamais. Une référence retenue pour un
      // conseil — celui-ci ou un autre — n'est pas reproposée à côté.
      const retainedProducts = new Set(withCompanions.map((item) => item.productId));
      const productName = (productId: string) => catalogById.get(productId)?.name ?? "";
      // Leur ordre est celui dans lequel le départage les aurait retenues, une à une : la clinique d'abord (pertinence,
      // sécurité, adéquation au patient, vigilances), puis, entre références cliniquement équivalentes SEULEMENT, les
      // critères de l'officine (formule, préférence, gamme, non remboursée, date courte, challenge, historique, marge
      // HT, stock). Une référence remboursée ne recule donc que devant une équivalente : jamais une alternative moins
      // sûre ou moins pertinente ne lui passe devant parce qu'elle n'est pas remboursée. À égalité parfaite, l'ordre
      // alphabétique tranche, quel que soit l'ordre du catalogue.
      const orderedAlternatives = (opportunityKey: string): ScoredRecommendation[] => {
        const remaining = (byOpportunity.get(opportunityKey) ?? [])
          .filter((candidate) => !retainedProducts.has(candidate.productId))
          .sort((a, b) => productName(a.productId).localeCompare(productName(b.productId), "fr") || a.productId.localeCompare(b.productId));
        const context = tiebreakContextFor(opportunityKey);
        const ordered: ScoredRecommendation[] = [];
        while (ordered.length < MAX_ALTERNATIVES_PER_ADVICE && remaining.length > 0) {
          const { chosen } = chooseAmongEquivalents(remaining, context);
          ordered.push(chosen);
          remaining.splice(remaining.indexOf(chosen), 1);
        }
        return ordered;
      };
      const withAlternatives = withCompanions.map((item) => {
        const alternatives = orderedAlternatives(item.opportunityKey)
          .map((candidate): ScoredAlternative => {
            // Elle porte son propre produit associé : choisie à la place du
            // conseil, elle doit apparaître comme le moteur l'aurait produite.
            const { companion } = companionFor(candidate.productId, item.opportunityKey);
            return {
              productId: candidate.productId,
              totalScore: candidate.totalScore,
              breakdown: candidate.breakdown,
              justification: candidate.justification,
              shortReason: candidate.shortReason,
              patientReason: candidate.patientReason,
              counterScript: candidate.counterScript,
              precautions: candidate.precautions,
              explanation: candidate.explanation,
              vigilances: candidate.vigilances,
              shortDate: candidate.shortDate,
              ...(companion ? { companion } : {}),
            };
          });
        notes.push(`« ${item.opportunityKey} » : ${alternatives.length} alternative(s) retenue(s).`);
        return alternatives.length > 0 ? { ...item, alternatives } : item;
      });

      return { output: withAlternatives, count: withAlternatives.length, notes };
    },
  );

  // ---------------------------------------------------------------- ÉTAPE 8
  // ASSOCIATIONS DE PRODUITS — le second axe : un produit de la vente en appelle un autre, sans médicament.
  // Elles passent APRÈS tout le reste et par les mêmes garde-fous : stock, produits écartés par la sécurité pour
  // ce patient, médicament à prescription, produit déjà dans la vente ou déjà proposé par le moteur.
  const associationAdvice =
    input.associations && input.associations.rules.length > 0
      ? recorder.run("PRODUCT_ASSOCIATIONS", "Associations de l'officine", input.associations.rules.length, () => {
          const advice = buildAssociationAdvice({
            association: input.associations as AssociationInput,
            lines: usableLines.map((line) => ({ lineIndex: line.lineIndex, drugName: line.drugName })),
            catalog: input.catalog,
            blockedProductIds: productSafety.blockedProductIds,
            alreadyProposedProductIds: new Set(recommendations.flatMap((item) => [item.productId, ...(item.companion ? [item.companion.productId] : [])])),
            patient: input.patient,
            history: input.history,
          });
          return { output: advice, count: advice.recommendations.length, notes: advice.notes };
        })
      : { opportunities: [], recommendations: [], skipped: [], notes: [] };
  // ---------------------------------------------------------------- ÉTAPE 9
  // CAMPAGNES DE SURSTOCK — le produit que l'officine veut écouler passe en premier, à la place d'un conseil de la même
  // famille, avec les mêmes garde-fous (stock, prescription, sécurité du patient, déjà dans la vente).
  const withoutOverstock = [...recommendations, ...associationAdvice.recommendations];
  const overstockAdvice =
    input.overstock && input.overstock.campaigns.length > 0
      ? recorder.run("OVERSTOCK_CAMPAIGNS", "Campagnes de surstock", input.overstock.campaigns.length, () => {
          const triggeredBy = new Map([...opportunities, ...associationAdvice.opportunities].map((opportunity) => [opportunity.key, opportunity.triggeredBy]));
          const result = applyOverstockCampaigns({
            overstock: input.overstock as OverstockInput,
            lines: usableLines.map((line) => ({ lineIndex: line.lineIndex, drugName: line.drugName })),
            catalog: input.catalog,
            blockedProductIds: productSafety.blockedProductIds,
            recommendations: withoutOverstock,
            patient: input.patient,
            triggeredBy,
            priorityByKey: new Map([...opportunities, ...associationAdvice.opportunities].map((opportunity) => [opportunity.key, opportunity.priority])),
          });
          return { output: result, count: result.opportunities.length, notes: result.notes };
        })
      : { recommendations: withoutOverstock, opportunities: [], notes: [] };
  // ---------------------------------------------------------------- ÉTAPE 10
  // TROIS CONSEILS AU PLUS au comptoir, tout compris (fondateur, 27 oct. 2026) : surstock, règle n° 1, sécurité, date courte,
  // challenge, puis la meilleure marge (advice-cap.ts). Les autres ne sont pas montrés ; les alternatives restent.
  const shownOpportunities = new Map([...opportunities, ...associationAdvice.opportunities, ...overstockAdvice.opportunities].map((opportunity) => [opportunity.key, opportunity]));
  const maxShown = input.maxShown ?? MAX_ADVICE_SHOWN;
  const isHiddenTree = (item: ScoredRecommendation) => TREE_RULE_KEYS.has(shownOpportunities.get(item.opportunityKey)?.ruleKey ?? item.opportunityKey);
  const overCap = overstockAdvice.recommendations.filter((item) => !isHiddenTree(item)).length > maxShown;
  const capped = !overCap ? { kept: overstockAdvice.recommendations, dropped: [] } : recorder.run("ADVICE_CAP", "Trois conseils au plus", overstockAdvice.recommendations.length, () => {
    const result = capShownAdvice({
      recommendations: overstockAdvice.recommendations,
      max: maxShown,
      catalogById,
      isHidden: isHiddenTree,
      isSafety: (item) => shownOpportunities.get(item.opportunityKey)?.kind === "SAFETY",
    });
    return { output: result, count: result.kept.length, notes: result.dropped.map((item) => `« ${item.opportunityKey} » non montré : trois conseils au plus (surstock, règle n° 1, sécurité, date courte, challenge, puis la marge).`) };
  });
  const allRecommendations = capped.kept;

  // Ce que le stock a répondu à chaque besoin non bloqué : c'est ce qui permet au titulaire de voir les
  // besoins réels que son assortiment ne couvre pas. N'influence aucun conseil.
  const adviceKeys = new Set(recommendations.map((r) => r.opportunityKey));
  const scoredKeys = new Set(scored.map((s) => s.opportunityKey));
  const coverageByKey = new Map<string, OpportunityCoverage>();
  for (const opportunity of eligibleOpportunities) {
    const candidates = candidatesByOpportunity.get(opportunity.key) ?? [];
    coverageByKey.set(
      opportunity.key,
      adviceKeys.has(opportunity.key) || scoredKeys.has(opportunity.key)
        ? "COVERED"
        : candidates.length > 0
          ? "NO_SUITABLE"
          : (outOfStockByOpportunity.get(opportunity.key) ?? 0) > 0
            ? "OUT_OF_STOCK"
            : "NOT_REFERENCED",
    );
  }
  const opportunitiesWithCoverage = opportunities.map((opportunity) => ({ ...opportunity, coverage: coverageByKey.get(opportunity.key) ?? null }));

  const hasPartial = recorder.trace.some((s) => s.status === "PARTIAL");

  const outcome = deriveOutcome({
    recommendationCount: allRecommendations.length,
    opportunityCount: opportunities.length,
    blockedOpportunityCount: opportunities.filter((o) => o.isBlocked).length,
    stockConfigured,
    inStockCandidateCount: matchingSignals.inStockCandidates,
    outOfStockCandidateCount: matchingSignals.outOfStockCandidates,
    safetyRemovedCount: matchingSignals.safetyRemoved,
    aiUnavailable: input.aiUnavailable ?? false,
    failed: false,
  });

  return {
    engineVersion: ENGINE_VERSION,
    status: hasPartial ? "PARTIAL" : "COMPLETED",
    outcome,
    safetyFindings: allSafetyFindings,
    explanations,
    opportunities: [...opportunitiesWithCoverage, ...associationAdvice.opportunities, ...overstockAdvice.opportunities],
    recommendations: allRecommendations,
    trace: recorder.trace,
    blockedReasons,
    usedSimulatedProviders: input.usedSimulatedProviders,
    vigilances,
  };
}
