import { normalizeSearchText } from "@/core/reference/search";
import { unitMarginHt } from "@/core/catalog/margin";
import { isForAnimals } from "../../vidal/market-filters";
import type { AdviceOpportunityResult, CatalogProduct, PatientContext, ProductValidationHistory, ScoredAlternative, ScoredRecommendation } from "../types";
import { suggestionVigilances } from "./population-vigilance";
import { routesAllow } from "@/core/associations/routes";

/**
 * Les associations de produits de l'officine : le SECOND axe du conseil.
 *
 * Premier axe — un MÉDICAMENT déclenche un produit conseil (les règles du moteur : amoxicilline → spray nasal).
 * Second axe — un PRODUIT conseil en appelle un autre, sans qu'aucun médicament ne soit en cause : une vente
 * spontanée du spray nasal propose Olioseptil Bronche. C'est le pharmacien qui écrit l'association ; ce module ne
 * fait que l'APPLIQUER, avec les mêmes garde-fous que tout conseil. Une association ne contourne jamais :
 *
 *  • le stock : on ne propose pas ce qu'on ne peut pas remettre ;
 *  • la sécurité : un produit écarté pour ce patient (contre-indication déclarée, vigilance, interaction) reste écarté ;
 *  • l'ordonnance : un médicament à prescription obligatoire ne se propose jamais en vente additionnelle ;
 *  • la vente elle-même : ce qui y est déjà n'est pas reproposé, ni ce que le moteur propose déjà par ailleurs.
 *
 * Le PRODUIT PROPOSÉ est un produit de l'officine, ou un médicament SANS ordonnance de son stock (« presentation:<id> », la
 * boîte la mieux fournie de la spécialité choisie) : il passe par les mêmes contrôles, prescription d'abord.
 *
 * Le DÉCLENCHEUR est soit un produit du stock (« product:<id> »), soit un médicament du catalogue national, reconnu par
 * son nom sans la forme (« drug:CORYZALIA » pour « CORYZALIA, comprimé orodispersible » comme pour « CORYZALIA, solution
 * buvable ») : un médicament conseil se lit par son code CIP, il n'est pas dans le stock de l'officine.
 *
 * Module PUR : aucune base, aucune API, aucune horloge. Les textes affichés sont ceux que le pharmacien a écrits ;
 * rien n'est généré, aucune allégation de santé n'est ajoutée.
 */

/** La clé d'un produit du stock comme déclencheur. */
export const productKey = (productId: string): string => `product:${productId}`;

/** La clé d'un déclencheur par code ATC (« atc:D10BA01 ») ; un code plus court (« D10AD ») vaut pour tous ceux qu'il commence. */
export const atcKey = (code: string): string => `atc:${code.replace(/\s+/g, "").toUpperCase()}`;

/**
 * La clé d'un médicament comme déclencheur : son nom sans la forme galénique, sans accents ni casse.
 * « CORYZALIA, comprimé orodispersible » et « Coryzalia » donnent la même clé ; « DOLIPRANE 500 mg » et
 * « DOLIPRANE 1000 mg » en donnent deux (le dosage fait partie du nom).
 */
export function drugKey(name: string): string {
  return `drug:${normalizeSearchText(name.split(",")[0])}`;
}

/** Le nom tel qu'on le dit à voix haute : sans la forme galénique. */
const spokenName = (name: string): string => name.split(",")[0].trim();

export type ProductAssociationRule = {
  id: string;
  /** Ce qui déclenche : `productKey(id)` ou `drugKey(nom)`. */
  triggerKey: string;
  adviceProductId: string;
  /**
   * Les produits ÉQUIVALENTS validés dans la console (même usage, autre gamme : advice_equivalents), retrouvés dans le stock de
   * cette officine. Le comptoir propose, parmi le produit et ses équivalents, celui qui est en stock et rapporte le plus.
   */
  alternativeProductIds?: string[];
  /** Ce que le pharmacien dit au patient, écrit par lui. */
  sentence: string | null;
  /** Les formes du médicament déclencheur pour lesquelles l'association vaut (« ORAL », « SKIN »…). Absent ou vide : toutes. */
  routes?: string[];
  /** Le plus petit d'abord. */
  sortOrder: number;
};

export type AssociationInput = {
  /** Les associations actives de l'officine. */
  rules: ProductAssociationRule[];
  /**
   * Chaque ligne de la vente : les clés qu'elle porte (le médicament qu'elle est, le produit du stock qu'elle est) et, le
   * cas échéant, ce produit du stock — pour ne pas reproposer ce qui est déjà dans la vente.
   */
  lines: { lineIndex: number; keys: string[]; productId: string | null; /** Les formes du médicament de la ligne ; vide : inconnues. */ routes?: string[] }[];
};

/**
 * Combien d'associations au plus se proposent : par BOÎTE scannée (chaque boîte a les siennes — une boîte qui en a beaucoup
 * ne prend plus la place des autres, fondateur, 13 oct. 2026), et sur toute la vente (au-delà, le comptoir est noyé).
 */
export const MAX_ASSOCIATION_PER_LINE = 2;
export const MAX_ASSOCIATION_ADVICE = 6;

export type AssociationSkipReason = "NOT_IN_CATALOG" | "PRESCRIPTION_ONLY" | "ALREADY_IN_SALE" | "SAFETY" | "OUT_OF_STOCK" | "ALREADY_PROPOSED" | "LIMIT";

/** Pourquoi une association qui s'applique n'est pas proposée : lu dans la trace de l'analyse. */
export const ASSOCIATION_SKIP_LABELS: Record<AssociationSkipReason, string> = {
  NOT_IN_CATALOG: "le produit conseillé n'est plus au catalogue de l'officine",
  PRESCRIPTION_ONLY: "le produit conseillé est soumis à prescription : jamais en vente additionnelle",
  ALREADY_IN_SALE: "le produit conseillé est déjà dans la vente",
  SAFETY: "le produit conseillé est écarté par la sécurité pour ce patient",
  OUT_OF_STOCK: "le produit conseillé est en rupture de stock",
  ALREADY_PROPOSED: "le produit conseillé est déjà proposé pour un autre conseil",
  LIMIT: `limite de ${MAX_ASSOCIATION_PER_LINE} associations par boîte scannée (${MAX_ASSOCIATION_ADVICE} par vente)`,
};

/** Combien d'autres produits du stock une association garde en réserve, si le patient ne veut pas du produit conseillé. */
/** Minuscules, sans accents : les mots se comparent ainsi. */
const fold = (value: string): string => normalizeSearchText(value).toLowerCase();

export const MAX_ASSOCIATION_ALTERNATIVES = 2;

/**
 * Les mots qui changent l'USAGE d'un produit d'une même catégorie : la voie (une crème n'est pas une gélule) et la personne (un
 * produit pour enfant n'est pas celui de l'adulte). Un mot présent dans un nom et pas dans l'autre écarte le candidat.
 */
const USAGE_WORDS: [string, RegExp][] = [
  ["peau", /\b(topic|topique|creme|baume|lotion|pommade|onguent|gel douche|lait corps|serum)\b/],
  ["bouche", /\b(bucco|buccodental|dentifrice|bain de bouche|gingival)\b/],
  ["nez", /\b(nasal|narine|spray nez)\b/],
  ["yeux", /\b(collyre|oculaire|yeux)\b/],
  ["intime", /\b(intime|vaginal|ovule|gyneco)\b/],
  ["cheveux", /\b(shampo\w*|capillaire|cheveux)\b/],
  ["enfant", /\b(enfant|enfants|junior|kids?|bebe|baby\w*|nourrisson|pediatrique)\b/],
];
const usageOf = (name: string): Set<string> => {
  const text = fold(name);
  return new Set(USAGE_WORDS.filter(([, pattern]) => pattern.test(text)).map(([usage]) => usage));
};

/** Les étiquettes d'usage d'un produit : celles qui ne sont pas tirées de son propre nom ou de sa marque (« lactibiane », « 4st »). */
const needTagsOf = (product: CatalogProduct): Set<string> => {
  const words = new Set(fold(`${product.name} ${product.brand ?? ""}`).split(/[^a-z0-9]+/).filter(Boolean));
  return new Set(product.matchingTags.map((tag) => fold(tag)).filter((tag) => tag && !tag.split(/[^a-z0-9]+/).every((word) => !word || words.has(word))));
};

/**
 * Si le patient ne veut pas du produit conseillé (fondateur, 19 oct. 2026 : « il ne veut pas prendre le Lactibiane Imedia : trouve
 * dans le stock de chaque pharmacie une alternative ») : d'autres produits de SON stock qui servent au même usage — même
 * catégorie, TOUTES les étiquettes d'usage du produit conseillé, même voie, même public — remis sans ordonnance et sûrs pour ce
 * patient. Un produit sans étiquette d'usage n'a pas d'alternative : rien plutôt qu'un produit au hasard.
 *
 * Deux au plus : le plus proche du produit conseillé (même gamme, même forme), puis le plus proche d'une AUTRE marque — le patient
 * qui refuse une marque n'attend pas sa sœur. À proximité égale, la meilleure marge HT, puis le stock.
 */
export function associationAlternatives(args: {
  advice: CatalogProduct;
  catalog: CatalogProduct[];
  excluded: ReadonlySet<string>;
  blockedProductIds: ReadonlySet<string>;
}): CatalogProduct[] {
  const need = needTagsOf(args.advice);
  if (need.size === 0) return [];
  const usage = usageOf(args.advice.name);
  const tags = new Set(args.advice.matchingTags.map((tag) => fold(tag)));
  const brandOf = (product: CatalogProduct) => fold(product.brand ?? product.name.split(/\s+/)[0] ?? "");
  const margin = (product: CatalogProduct) => unitMarginHt(product)?.marginCents ?? 0;
  const candidates = args.catalog
    .filter((candidate) => {
      if (candidate.id === args.advice.id || args.excluded.has(candidate.id) || args.blockedProductIds.has(candidate.id)) return false;
      if (!candidate.isActive || candidate.stockQuantity <= 0 || candidate.prescriptionConditions.length > 0 || candidate.salePriceCents <= 0) return false;
      if (candidate.category !== args.advice.category) return false;
      const theirs = needTagsOf(candidate);
      if (![...need].every((tag) => theirs.has(tag))) return false;
      const their = usageOf(candidate.name);
      return their.size === usage.size && [...usage].every((word) => their.has(word));
    })
    .map((candidate) => ({ candidate, close: candidate.matchingTags.filter((tag) => tags.has(fold(tag))).length }))
    .sort((a, b) => b.close - a.close || margin(b.candidate) - margin(a.candidate) || b.candidate.stockQuantity - a.candidate.stockQuantity || a.candidate.name.localeCompare(b.candidate.name, "fr"));
  const first = candidates[0]?.candidate;
  if (!first) return [];
  const other = candidates.find(({ candidate }) => candidate !== first && brandOf(candidate) !== brandOf(args.advice) && brandOf(candidate) !== brandOf(first))?.candidate
    ?? candidates.find(({ candidate }) => candidate !== first && brandOf(candidate) !== brandOf(args.advice))?.candidate
    ?? candidates[1]?.candidate;
  return [first, ...(other ? [other] : [])].slice(0, MAX_ASSOCIATION_ALTERNATIVES);
}

export type AssociationSkip = { ruleId: string; reason: AssociationSkipReason };

export type AssociationAdvice = {
  opportunities: AdviceOpportunityResult[];
  recommendations: ScoredRecommendation[];
  skipped: AssociationSkip[];
  notes: string[];
};

type Group = {
  advice: CatalogProduct;
  rules: ProductAssociationRule[];
  triggers: { lineIndex: number; name: string; productId: string }[];
  /** Les deux autres produits retenus pour ce conseil parmi ceux de ses associations (voir `pickAssociationTrio`). */
  picks?: CatalogProduct[];
};

const listNames = (names: string[]): string => {
  const unique = [...new Set(names)];
  const quoted = unique.map((name) => `« ${name} »`);
  return quoted.length <= 1 ? (quoted[0] ?? "") : `${quoted.slice(0, -1).join(", ")} et ${quoted[quoted.length - 1]}`;
};

/**
 * Les trois produits d'un conseil d'association (Donna, 22 déc. 2026 : « tu dois me proposer 3 magnésiums différents en stock,
 * en priorité là où le stock est le plus important, là où il existe un challenge laboratoire et là où la marge est la plus
 * intéressante »). Tous sont en stock : `eligible` est déjà filtré.
 *
 * Règle fixée par le fondateur le 27 déc. 2026 (« c'est obligatoire, quoi qu'il arrive ») :
 *  1. un produit en challenge laboratoire, puis un produit en date courte, passent TOUJOURS en premier ;
 *  2. puis le mieux en stock, puis celui qui rapporte le plus ; une place libre va au suivant le mieux en stock ;
 *  3. sans challenge ni date courte, les trois sont aussi bons : le premier proposé tourne d'une vente à l'autre — celui
 *     qui a été le moins proposé dans cette officine passe devant (« propose des conseils un peu différents à chaque fois,
 *     pour pas qu'ils aient tout le temps la même chose à proposer »).
 */
export function pickAssociationTrio(eligible: CatalogProduct[], preferredId?: string, history: ProductValidationHistory = {}): CatalogProduct[] {
  const marginOf = (product: CatalogProduct) => unitMarginHt(product)?.marginCents ?? -1;
  const preferred = (a: CatalogProduct, b: CatalogProduct) => (a.id === preferredId ? -1 : b.id === preferredId ? 1 : 0);
  const byStock = [...eligible].sort((a, b) => b.stockQuantity - a.stockQuantity || marginOf(b) - marginOf(a) || preferred(a, b) || a.name.localeCompare(b.name, "fr"));
  const picks: CatalogProduct[] = [];
  const add = (product: CatalogProduct | undefined) => {
    if (product && picks.length < 3 && !picks.includes(product)) picks.push(product);
  };
  add(byStock.find((product) => product.activeChallenge));
  add(byStock.find((product) => product.shortDate && !picks.includes(product)));
  const priority = picks.length > 0;
  add(byStock.find((product) => !picks.includes(product)));
  add([...eligible].filter((product) => !picks.includes(product)).sort((a, b) => marginOf(b) - marginOf(a) || b.stockQuantity - a.stockQuantity || preferred(a, b) || a.name.localeCompare(b.name, "fr"))[0]);
  for (const product of byStock) add(product);
  if (priority) return picks;
  const proposed = (product: CatalogProduct) => history[product.id]?.proposed ?? 0;
  // Tri stable : à égalité de propositions, l'ordre du stock et de la marge reste.
  return [...picks].sort((a, b) => proposed(a) - proposed(b));
}

export function buildAssociationAdvice(args: {
  association: AssociationInput;
  lines: { lineIndex: number; drugName: string | null }[];
  catalog: CatalogProduct[];
  /** Les produits que le moteur de sécurité a écartés pour ce patient (contre-indications, vigilances, interactions). */
  blockedProductIds: ReadonlySet<string>;
  /** Les produits que le moteur propose déjà par ailleurs : pas deux cartes pour la même référence. */
  alreadyProposedProductIds: ReadonlySet<string>;
  patient: PatientContext;
  /** Combien de fois chaque produit a déjà été proposé dans cette officine : pour faire tourner le premier choix. */
  history?: ProductValidationHistory;
  max?: number;
}): AssociationAdvice {
  const max = args.max ?? MAX_ASSOCIATION_ADVICE;
  const catalogById = new Map(args.catalog.map((product) => [product.id, product]));
  const lineNameOf = (lineIndex: number) => args.lines.find((line) => line.lineIndex === lineIndex)?.drugName ?? null;

  // Pour chaque clé de la vente : où elle se trouve, et sous quel nom elle est affichée.
  const triggersByKey = new Map<string, { lineIndex: number; name: string; productId: string; routes: string[] }[]>();
  for (const { lineIndex, keys, productId, routes } of args.association.lines) {
    const name = spokenName(lineNameOf(lineIndex) ?? (productId ? catalogById.get(productId)?.name : undefined) ?? "ce produit");
    for (const key of keys) triggersByKey.set(key, [...(triggersByKey.get(key) ?? []), { lineIndex, name, productId: productId ?? "", routes: routes ?? [] }]);
  }
  const inSale = new Set(args.association.lines.map((line) => line.productId).filter((id): id is string => id !== null));
  // Un médicament proposé déjà dans la vente, sous cette forme ou une autre (même nom sans la forme) : pas reproposé.
  const drugsInSale = new Set(args.lines.flatMap((line) => (line.drugName ? [drugKey(line.drugName)] : [])));

  const skipped: AssociationSkip[] = [];
  const notes: string[] = [];
  const groups = new Map<string, Group>();
  const rules = [...args.association.rules].sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));

  // Les associations d'un même déclencheur avec la même phrase forment UN conseil (Donna, 22 déc. 2026 : « vitamine D → 246
  // magnésiums » = une carte, trois magnésiums en stock au choix) : leurs produits sont mis en commun.
  const bundles = new Map<string, ProductAssociationRule[]>();
  for (const rule of rules) {
    // Seulement celles de la console PharmaBoost, ajoutées par lot ; celles d'une officine restent chacune son conseil.
    const key = rule.id.startsWith("central:") ? `${rule.triggerKey}\u0000${fold(rule.sentence ?? "")}` : rule.id;
    bundles.set(key, [...(bundles.get(key) ?? []), rule]);
  }

  for (const bundle of bundles.values()) {
    // Une association limitée à certaines formes (« à avaler » pour un IPP sous anti-inflammatoire) ne part que des boîtes
    // de cette forme : un gel ou un patch ne la déclenchent pas (fondateur, 10 nov. 2026).
    const live = bundle.flatMap((rule) => {
      const found = triggersByKey.get(rule.triggerKey)?.filter((trigger) => routesAllow(rule.routes, trigger.routes)) ?? [];
      return found.length > 0 ? [{ rule, found }] : [];
    });
    // Le déclencheur n'est pas dans la vente : l'association ne s'applique pas, et il n'y a rien à dire.
    if (live.length === 0) continue;
    const rule = live[0].rule;
    const triggers = live[0].found;
    const main = catalogById.get(rule.adviceProductId);
    // Pourquoi un produit ne peut pas être proposé ici (null : il peut l'être).
    const refusal = (product: CatalogProduct | undefined): AssociationSkipReason | null => {
      // Un produit de l'officine, ou un médicament SANS ordonnance de son stock (« presentation:… », choisi dans « Mes associations »).
      if (!product || !product.isActive) return "NOT_IN_CATALOG";
      if (product.prescriptionConditions.length > 0) return "PRESCRIPTION_ONLY";
      if (inSale.has(product.id) || (product.origin === "NATIONAL_DRUG" && drugsInSale.has(drugKey(product.name)))) return "ALREADY_IN_SALE";
      if (args.blockedProductIds.has(product.id)) return "SAFETY";
      // Un produit pour animaux ne suit jamais un médicament ou un produit humain (Donna, 22 déc. 2026 : Equisport, pour chevaux).
      if (isForAnimals({ name: product.name }) && !triggers.some((trigger) => isForAnimals({ name: trigger.name }))) return "SAFETY";
      if (product.stockQuantity <= 0) return "OUT_OF_STOCK";
      if (args.alreadyProposedProductIds.has(product.id)) return "ALREADY_PROPOSED";
      return null;
    };
    // Le produit du conseil et ses équivalents validés : celui qui peut être proposé et rapporte le plus (fondateur, 1er déc.
    // 2026 : « en fonction du stock et de la marge du pharmacien »), puis le mieux en stock, puis le produit du conseil.
    // Un produit déjà dans la vente arrête tout : le patient a déjà ce qu'il faut.
    const options = [...new Set(live.flatMap(({ rule: one }) => [one.adviceProductId, ...(one.alternativeProductIds ?? [])]))].map((id) => catalogById.get(id));
    const eligible = options.filter((product): product is CatalogProduct => refusal(product) === null);
    const alreadyHas = options.some((product) => product && refusal(product) === "ALREADY_IN_SALE");
    const trio = alreadyHas ? [] : pickAssociationTrio(eligible, rule.adviceProductId, args.history);
    const advice = trio[0];
    const note = (reason: AssociationSkipReason) => {
      skipped.push({ ruleId: rule.id, reason });
      notes.push(`Association ${listNames(triggers.map((t) => t.name))} → ${listNames([main?.name ?? "produit inconnu"])} non proposée : ${ASSOCIATION_SKIP_LABELS[reason]}.`);
    };
    if (!advice) { note(alreadyHas ? "ALREADY_IN_SALE" : (refusal(main) ?? "NOT_IN_CATALOG")); continue; }

    const group = groups.get(advice.id);
    if (group) {
      group.rules.push(...live.map(({ rule: one }) => one));
      for (const trigger of triggers) if (!group.triggers.some((known) => known.lineIndex === trigger.lineIndex)) group.triggers.push(trigger);
    } else {
      groups.set(advice.id, { advice, rules: live.map(({ rule: one }) => one), triggers: [...triggers], picks: trio.slice(1) });
    }
  }

  // Chaque boîte scannée a sa file (une association va à la première boîte qui la déclenche) ; on sert les boîtes à tour
  // de rôle — la première association de chaque boîte, puis la deuxième… — jusqu'aux plafonds.
  const queues = new Map<number, Group[]>();
  for (const group of groups.values()) {
    const line = Math.min(...group.triggers.map((trigger) => trigger.lineIndex));
    queues.set(line, [...(queues.get(line) ?? []), group]);
  }
  const lineOrder = [...queues.keys()].sort((a, b) => a - b);
  const retainedSet = new Set<Group>();
  for (let round = 0; round < MAX_ASSOCIATION_PER_LINE; round += 1) {
    for (const line of lineOrder) {
      const group = queues.get(line)?.[round];
      if (group && retainedSet.size < max) retainedSet.add(group);
    }
  }
  // L'ordre d'origine (celui choisi par le pharmacien) est gardé pour l'affichage.
  const retained = [...groups.values()].filter((group) => retainedSet.has(group));
  for (const dropped of [...groups.values()].filter((group) => !retainedSet.has(group))) {
    for (const rule of dropped.rules) {
      skipped.push({ ruleId: rule.id, reason: "LIMIT" });
      notes.push(`Association vers ${listNames([dropped.advice.name])} non proposée : ${ASSOCIATION_SKIP_LABELS.LIMIT}.`);
    }
  }

  const opportunities: AdviceOpportunityResult[] = [];
  const recommendations: ScoredRecommendation[] = [];
  // Une alternative n'est jamais ce qui est déjà dans la vente ou déjà proposé (par le moteur ou par une autre association).
  const taken = new Set<string>([...inSale, ...args.alreadyProposedProductIds, ...retained.map((group) => group.advice.id)]);
  retained.forEach((group, index) => {
    const { advice, rules: groupRules, triggers } = group;
    const names = listNames(triggers.map((trigger) => trigger.name));
    // La phrase du pharmacien qui prime : la première association (dans l'ordre choisi) qui en porte une.
    const sentence = groupRules.map((rule) => rule.sentence?.trim()).find((text): text is string => Boolean(text)) ?? null;
    const key = `association:${groupRules[0].id}`;
    // Les deux autres produits choisis par la pharmacienne pour ce conseil ; à défaut, les produits du même usage du stock.
    const picked = (group.picks ?? []).filter((other) => !taken.has(other.id));
    const reserve = picked.length > 0 ? picked : associationAlternatives({ advice, catalog: args.catalog, excluded: taken, blockedProductIds: args.blockedProductIds });
    for (const other of reserve) taken.add(other.id);
    // Une association commune à toutes les officines (écrite dans la console de PharmaBoost) le dit ; celle de l'officine passe avant.
    const common = groupRules[0].id.startsWith("central:");
    const shortReason = common ? `Association PharmaBoost avec ${names}` : `Association de votre officine avec ${names}`;

    opportunities.push({
      key,
      kind: "COMFORT",
      category: advice.category,
      title: `Associé à ${names}`,
      rationale: `${common ? "PharmaBoost associe" : "Votre officine associe"} ${names} à « ${advice.name} ».`,
      shortReason,
      counterScriptTemplate: sentence ?? "",
      patientReasonTemplate: "",
      clinicalContext: null,
      safetyNotes: [],
      // Une association se range APRÈS les besoins cliniques : la priorité clinique est le premier critère de tri.
      priority: 5,
      isBlocked: false,
      blockReason: null,
      matchingTags: [],
      excludeTags: [],
      benefits: [],
      triggeredBy: triggers.map((trigger) => ({ lineIndex: trigger.lineIndex, drugName: trigger.name })),
      coverage: "COVERED",
      question: null,
      requiresConfirmation: false,
      needKey: null,
      ruleKey: key,
      ruleVersion: "1",
      confirmedReason: null,
    });

    recommendations.push({
      opportunityKey: key,
      productId: advice.id,
      source: "ASSOCIATION",
      totalScore: Math.max(0.5, 0.7 - index * 0.02),
      breakdown: { relevance: 1, safety: 1, availability: 1, patientFit: 1, pharmacistPreference: 1, validationHistory: 0, commercial: 0 },
      justification: `Association définie par ${common ? "PharmaBoost" : "votre officine"} : ${names} → « ${advice.name} ». Elle passe par les mêmes contrôles que tout conseil : stock, sécurité, fiche produit, patient.`,
      shortReason,
      patientReason: "",
      // Les mots du pharmacien s'il en a écrit ; sinon une phrase neutre, sans aucune allégation.
      counterScript: sentence ?? `Avec ${names}, je peux aussi vous proposer « ${advice.name} ».`,
      precautions: [...advice.precautions],
      explanation: [
        { dimension: "pharmacistPreference", label: common ? "Association PharmaBoost" : "Association de votre officine", value: 1, weight: 1, detail: `${names} ${triggers.length > 1 ? "sont" : "est"} dans la vente : ${common ? "PharmaBoost a associé" : "vous avez associé"} « ${advice.name} ».`, role: "SCORE" },
        { dimension: "availability", label: "Disponibilité", value: 1, weight: 0, detail: `${advice.stockQuantity} en stock : le produit peut être remis.`, role: "FILTRE" },
        { dimension: "safety", label: "Sécurité", value: 1, weight: 0, detail: "Aucune vigilance bloquante sur la fiche produit pour ce patient.", role: "FILTRE" },
      ],
      vigilances: suggestionVigilances([], advice, args.patient),
      shortDate: advice.shortDate ?? null,
      tiebreak: null,
      alternatives: reserve.map(
        (other): ScoredAlternative => ({
          productId: other.id,
          totalScore: Math.max(0.4, 0.6 - index * 0.02),
          breakdown: { relevance: 0.9, safety: 1, availability: 1, patientFit: 1, pharmacistPreference: 0.5, validationHistory: 0, commercial: 0 },
          justification: picked.length > 0 ? `Autre produit choisi par ${common ? "PharmaBoost" : "votre officine"} pour ce conseil, en stock.` : `Si le patient ne veut pas de « ${advice.name} » : « ${other.name} », en stock, sert au même usage (même catégorie, mêmes indications d'usage, même voie).`,
          shortReason: `Autre choix que « ${advice.name} »`,
          patientReason: "",
          counterScript: `Si vous préférez, je peux aussi vous proposer « ${other.name} ».`,
          precautions: [...other.precautions],
          explanation: [{ dimension: "relevance", label: "Même usage", value: 0.9, weight: 1, detail: `Même catégorie et mêmes indications d'usage que « ${advice.name} ».`, role: "SCORE" }],
          vigilances: suggestionVigilances([], other, args.patient),
          shortDate: other.shortDate ?? null,
        }),
      ),
    });
    notes.push(`Association ${names} → « ${advice.name} » proposée.`);
  });

  return { opportunities, recommendations, skipped, notes };
}
