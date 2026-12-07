import { field, parseFeed, vidalNumber, type VidalEntry } from "./atom";

/**
 * Ce que PharmaBoost retient d'une fiche VIDAL, à partir des flux bruts. Module PUR (les flux sont lus par
 * `server/vidal/facts.ts`), testé sur de vraies réponses.
 */

export type VidalKind = "MEDICAMENT" | "PARAPHARMACIE" | "AUTRE";

export type VidalHit = { vidalId: string; name: string };

export type VidalSheet = {
  vidalId: string;
  name: string;
  kind: VidalKind;
  /** « BETAMETHASONE (dipropionate) 5 mg/ml + … susp inj ser préremplie » : la composition officielle des médicaments. */
  composition: string | null;
  marketStatus: string | null;
  withoutPrescription: boolean | null;
  list: string | null;
  refundRate: string | null;
  laboratory: string | null;
  /** Le code ATC le plus précis et son libellé (« H02AB01 · bétaméthasone »). */
  atc: { code: string; label: string } | null;
  /** Les classes VIDAL, de la plus large à la plus précise (« Anti-inflammatoires › AIS › AIS voie injectable : action prolongée »). */
  classes: string[];
  routes: string[];
  indications: string[];
  contraindications: { label: string; absolute: boolean }[];
  sideEffects: string[];
  foodInteractions: string[];
  /** La fiche texte (parapharmacie : composition, propriétés, conseils d'utilisation, précautions, grossesse). */
  monograph: string | null;
  /** La date de la base VIDAL lue. */
  baseDate: string | null;
};

/** VIDAL range les médicaments en `itemType` « VIDAL » ; la parapharmacie en « DIETETIC », « SAUMON » (fiches Parapharmacie)… */
export function kindOf(itemType: string | null, bestDocType: string | null): VidalKind {
  const type = (itemType ?? "").toUpperCase();
  if (type === "VIDAL") return "MEDICAMENT";
  if (type || (bestDocType ?? "").toUpperCase() === "SAUMON") return "PARAPHARMACIE";
  return "AUTRE";
}

/** Les produits d'une recherche (par nom ou par code) : chaque produit une seule fois, dans l'ordre de VIDAL. */
export function hitsOf(xml: string): VidalHit[] {
  const seen = new Set<string>();
  const hits: VidalHit[] = [];
  for (const entry of parseFeed(xml).entries) {
    const id = vidalNumber(entry.id, "product") ?? vidalNumber(entry.links.PRODUCT ?? "", "product");
    if (!id || seen.has(id)) continue;
    seen.add(id);
    hits.push({ vidalId: id, name: entry.title });
  }
  return hits;
}

const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Les résultats d'une recherche par nom, le produit DEMANDÉ d'abord : « kardegic » doit donner KARDEGIC, pas une aspirine
 * injectable que VIDAL range aussi sous la même substance. Nom qui commence par la demande, puis qui contient tous ses mots,
 * puis le reste, dans l'ordre de VIDAL.
 */
export function rankHits(query: string, hits: VidalHit[]): VidalHit[] {
  const q = plain(query);
  const words = q.split(" ").filter(Boolean);
  const score = (hit: VidalHit) => {
    const name = plain(hit.name);
    if (name.startsWith(q)) return 0;
    if (words.length > 0 && words.every((word) => name.includes(word))) return 1;
    return 2;
  };
  return hits.map((hit, index) => ({ hit, index, score: score(hit) })).sort((a, b) => a.score - b.score || a.index - b.index).map((item) => item.hit);
}

const titles = (xml: string, max = 40): string[] => [...new Set(parseFeed(xml).entries.map((entry) => entry.title).filter(Boolean))].slice(0, max);

/** La classification ATC : l'entrée la plus profonde porte le code complet. */
export function atcOf(xml: string): { code: string; label: string } | null {
  let best: { code: string; label: string } | null = null;
  for (const entry of parseFeed(xml).entries) {
    const code = field(entry, "code");
    if (code && /^[A-Z]\d{2}/.test(code) && (!best || code.length > best.code.length)) best = { code, label: entry.title };
  }
  return best;
}

export function classesOf(xml: string): string[] {
  return titles(xml).filter((title) => title !== "Classes thérapeutiques");
}

export function contraindicationsOf(xml: string): { label: string; absolute: boolean }[] {
  return parseFeed(xml).entries.slice(0, 40).map((entry) => ({ label: entry.title, absolute: field(entry, "relativity") === "ABSOLUTE" }));
}

export function buildSheet(input: {
  product: string;
  atc?: string | null;
  classification?: string | null;
  routes?: string | null;
  indications?: string | null;
  contraindications?: string | null;
  sideEffects?: string | null;
  foodInteractions?: string | null;
  document?: string | null;
}): VidalSheet | null {
  const entry: VidalEntry | undefined = parseFeed(input.product).entries[0];
  if (!entry) return null;
  const vidalId = vidalNumber(entry.id, "product");
  if (!vidalId) return null;
  const docEntry = input.document ? parseFeed(input.document).entries[0] : undefined;
  const bool = (name: string): boolean | null => {
    const value = field(entry, name);
    return value === "true" ? true : value === "false" ? false : null;
  };
  const updated = input.product.match(/<updated>(\d{4}-\d{2}-\d{2})/);
  return {
    vidalId,
    name: field(entry, "name") ?? entry.title,
    kind: kindOf(field(entry, "itemType"), field(entry, "bestDocType")),
    composition: entry.summary,
    marketStatus: field(entry, "marketStatus"),
    withoutPrescription: bool("withoutPrescription"),
    list: field(entry, "list"),
    refundRate: field(entry, "refundRate"),
    laboratory: field(entry, "company") ?? field(entry, "owner") ?? null,
    atc: input.atc ? atcOf(input.atc) : null,
    classes: input.classification ? classesOf(input.classification) : [],
    routes: input.routes ? titles(input.routes) : [],
    indications: input.indications ? titles(input.indications, 30) : [],
    contraindications: input.contraindications ? contraindicationsOf(input.contraindications) : [],
    sideEffects: input.sideEffects ? titles(input.sideEffects, 30) : [],
    foodInteractions: input.foodInteractions ? titles(input.foodInteractions, 10) : [],
    monograph: docEntry?.content ? docEntry.content.slice(0, 80_000) : null,
    baseDate: updated ? updated[1] : null,
  };
}

// ---------------------------------------------------------------- Analyse d'une liste de produits (interactions)

export type VidalAlert = {
  type: string;
  /** « Interaction médicamenteuse : SEROPLEX … + IBUPROFENE … » */
  title: string;
  text: string;
  /** LEVEL_1 (le plus grave) à LEVEL_4. */
  severity: string | null;
  /** « Contre-indication », « Association déconseillée », « Précaution d'emploi », « A prendre en compte ». */
  level: string | null;
  source: string | null;
};

/** Les alertes qui disent quelque chose de l'ASSOCIATION des produits — pas la liste de tous les effets indésirables. */
const KEPT_ALERTS = new Set(["DRUG_INTERACTION", "REDUNDANT_ACTIVE_INGREDIENT", "REDUNDANCY", "PHYSICO_CHEMICAL_INTERACTION", "CONTRAINDICATION", "PRECAUTION", "ALLERGY", "FOOD_INTERACTION"]);

/** Le corps XML d'une analyse VIDAL : des produits seulement, un patient vide (aucune donnée de santé ne sort). */
export function alertsRequest(vidalIds: string[]): string {
  const lines = vidalIds
    .filter((id) => /^\d+$/.test(id))
    .map((id) => `<prescription-line><drug>vidal://product/${id}</drug></prescription-line>`)
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><prescription><patient/><prescription-lines>${lines}</prescription-lines></prescription>`;
}

export function alertsOf(xml: string): VidalAlert[] {
  const out: VidalAlert[] = [];
  for (const entry of parseFeed(xml).entries) {
    const type = field(entry, "type");
    if (!type || !KEPT_ALERTS.has(type)) continue;
    // Une précaution ou contre-indication déclenchée par l'âge ou le sexe n'a pas de sens : on n'envoie ni l'un ni l'autre.
    const triggers = (entry.fields.triggeredBy ?? []).map((t) => t.attrs.type);
    if ((type === "PRECAUTION" || type === "CONTRAINDICATION") && triggers.length > 0 && triggers.every((t) => t === "AGE" || t === "GENDER")) continue;
    out.push({
      type,
      title: entry.title,
      text: entry.content ?? "",
      severity: field(entry, "severity"),
      level: entry.fields.subType?.[0]?.text || field(entry, "alertType"),
      source: entry.contributors[0] ?? null,
    });
  }
  const rank = (alert: VidalAlert) => (alert.type === "DRUG_INTERACTION" ? 0 : 1) * 10 + Number((alert.severity ?? "LEVEL_9").slice(-1));
  return out.sort((a, b) => rank(a) - rank(b));
}

// ---------------------------------------------------------------- Le catalogue (Donna, 2 déc. 2026 : « tout le catalogue VIDAL »)

export type VidalPackage = { vidalId: string; ean: string | null; name: string; available: boolean; withoutPrescription: boolean; itemType: string | null; company: string | null };

/** Les conditionnements d'une recherche par nom (« magnésium ») : leurs numéros VIDAL, sans doublon. */
export function packageIdsOf(xml: string): string[] {
  const ids: string[] = [];
  for (const entry of parseFeed(xml).entries) {
    const id = vidalNumber(entry.id, "package");
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

/** Un conditionnement : son code-barres (EAN), s'il est commercialisé, s'il se vend sans ordonnance, son laboratoire. */
export function packageOf(xml: string): VidalPackage | null {
  const entry = parseFeed(xml).entries[0];
  if (!entry) return null;
  const vidalId = vidalNumber(entry.id, "package");
  if (!vidalId) return null;
  const ean = (field(entry, "ean") ?? "").replace(/\D/g, "");
  const holder = (entry.fields.company ?? []).find((c) => c.attrs.type === "HOLDER")?.text ?? null;
  return {
    vidalId,
    ean: ean.length >= 8 ? ean : null,
    name: field(entry, "name") ?? entry.title,
    available: (entry.fields.marketStatus?.[0]?.attrs.name ?? "") === "AVAILABLE",
    withoutPrescription: field(entry, "withoutPrescription") === "true",
    itemType: entry.fields.itemType?.[0]?.attrs.name ?? null,
    company: holder && holder !== "Inconnu" ? holder : null,
  };
}

/** Un produit du marché pour le choisir dans la console : commercialisé (ou nouveau), avec code-barres. */
export type VidalMarketItem = { vidalId: string; ean: string; name: string; company: string | null; itemType: string | null; withoutPrescription: boolean };

/**
 * Tous les conditionnements d'une page de `packages?q=…` (fondateur, 4 déc. 2026 : « tous les magnésiums du marché ») : le flux
 * donne déjà le code-barres, le statut et le laboratoire de chacun, sans relire chaque fiche. Écartés : supprimés, sans
 * code-barres. « Nouveau » compte comme commercialisé.
 */
export function marketPackagesOf(xml: string): VidalMarketItem[] {
  const out: VidalMarketItem[] = [];
  for (const entry of parseFeed(xml).entries) {
    const vidalId = vidalNumber(entry.id, "package");
    const ean = (field(entry, "ean") ?? "").replace(/\D/g, "");
    const status = entry.fields.marketStatus?.[0]?.attrs.name ?? "";
    if (!vidalId || ean.length < 8 || (status !== "AVAILABLE" && status !== "NEW")) continue;
    const holder = (entry.fields.company ?? []).find((c) => c.attrs.type === "HOLDER")?.text?.trim() ?? null;
    out.push({
      vidalId,
      ean,
      name: (field(entry, "name") ?? entry.title).trim(),
      company: holder && holder !== "Inconnu" ? holder : null,
      itemType: entry.fields.itemType?.[0]?.attrs.name ?? null,
      withoutPrescription: field(entry, "withoutPrescription") === "true",
    });
  }
  return out;
}

/** Le nombre d'entrées d'une page (pour savoir s'il y en a une suivante), même supprimées. */
export function feedSize(xml: string): number {
  return parseFeed(xml).entries.length;
}
