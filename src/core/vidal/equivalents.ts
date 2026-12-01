import type { CatalogProduct } from "@/core/ai/types";
import { normalizeProductText } from "@/core/catalog/product-vocabulary";

/**
 * Les ÉQUIVALENTS d'un conseil (fondateur, 1er déc. 2026) : « sous antibiotique, PharmaBoost doit pouvoir proposer TOUS les
 * probiotiques adaptés — Lactibiane ATB, Ultra-Levure, Saccharomyces boulardii — et choisir selon le stock et la marge ; et
 * ce travail pour toutes les associations, dans toutes les gammes ». Module PUR : la liste des produits à comparer, la
 * consigne du modèle, la lecture de sa réponse.
 *
 * Le modèle ne choisit que dans la liste qu'on lui donne (les produits réels des stocks), en lisant leur fiche VIDAL quand
 * VIDAL la connaît. Chaque équivalent attend la validation d'Adam ou Donna avant d'aller au comptoir.
 */

export type EquivalentTarget = {
  /** « association:<id> » ou « rule:<clé> ». */
  key: string;
  /** Ce que la console affiche : « Antibiotique → Lactibiane ATB », « Probiotique sous antibiotique ». */
  label: string;
  /** Le besoin, en clair : pourquoi ce produit est proposé. */
  need: string;
  category: string | null;
  tags: string[];
  /** Les noms qui désignent le bon produit (préférences de la règle, produit de référence). */
  preferWords: string[];
  /** Le produit de référence (association), s'il y en a un : il n'est pas son propre équivalent. */
  referenceEan: string | null;
  referenceName: string | null;
};

export type EquivalentCandidate = { shortId: string; ean: string; name: string; brand: string | null; category: string; tags: string[]; vidal: string | null };

export const EQUIVALENT_MAX_CANDIDATES = 80;
export const EQUIVALENT_TOOL = "choisir_equivalents";

const words = (text: string) => normalizeProductText(text).split(" ").filter((word) => word.length >= 4);

/**
 * Les produits des stocks à comparer : même rayon, ou une étiquette d'usage commune, ou un nom que le conseil préfère.
 * Les plus proches d'abord ; jamais un médicament remboursé ni un produit sans code-barres (l'équivalent se retrouve dans
 * chaque pharmacie par son code).
 */
export function equivalentPool(target: EquivalentTarget, catalog: readonly CatalogProduct[], limit = EQUIVALENT_MAX_CANDIDATES, keywords: readonly string[] = []): CatalogProduct[] {
  const tags = new Set(target.tags.map((tag) => tag.toLowerCase()));
  // Les noms préférés du conseil, et les mots que le modèle donne pour ce type de produit (« boulardii », « hémorroïde »…).
  const prefer = [...target.preferWords, ...keywords].flatMap(words);
  const seen = new Set<string>();
  return catalog
    .filter((product) => product.ean && product.ean.replace(/\D/g, "").length >= 8 && product.ean !== target.referenceEan && product.reimbursed !== true)
    .map((product) => {
      const name = normalizeProductText(product.name);
      const tagHits = product.matchingTags.filter((tag) => tags.has(tag.toLowerCase())).length;
      const preferHit = prefer.some((word) => name.includes(word));
      const categoryHit = target.category !== null && product.category === target.category;
      return { product, score: tagHits * 2 + (preferHit ? 3 : 0) + (categoryHit ? 1 : 0), relevant: tagHits > 0 || preferHit || (categoryHit && tags.size === 0) };
    })
    .filter((item) => item.relevant)
    .sort((a, b) => b.score - a.score || a.product.name.localeCompare(b.product.name, "fr"))
    .filter((item) => !seen.has(item.product.ean!) && seen.add(item.product.ean!))
    .slice(0, limit)
    .map((item) => item.product);
}

export const EQUIVALENT_SYSTEM = `Tu aides la pharmacienne de PharmaBoost à compléter un conseil d'officine en France : pour un besoin donné, quels produits de la liste sont de VRAIS ÉQUIVALENTS, c'est-à-dire qu'un pharmacien pourrait proposer l'un à la place de l'autre ?

Un équivalent :
- répond exactement au même besoin (même usage : un probiotique adapté à la prise d'antibiotique, une crème pour les hémorroïdes…) ;
- s'adresse au même public (un produit pour enfant n'est pas l'équivalent d'un produit adulte, sauf s'il couvre les deux) ;
- a une forme qui convient au même usage.
Tu t'appuies d'abord sur la fiche VIDAL quand elle est donnée (composition, propriétés, conseils d'utilisation). Sans fiche VIDAL, tu ne retiens un produit que si son nom ne laisse aucun doute.

Pour chaque équivalent : son identifiant (« E01 ») et une raison courte (120 caractères au plus) qui dit sur quoi tu t'appuies (« VIDAL : souche Saccharomyces boulardii, à prendre pendant l'antibiotique »). Aucune allégation, aucune posologie.

Mieux vaut oublier un produit douteux qu'en ajouter un faux. Réponds toujours en appelant l'outil ${EQUIVALENT_TOOL}, même avec une liste vide.`;

export const EQUIVALENT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["equivalents"],
  properties: {
    equivalents: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "raison"],
        properties: { id: { type: "string" }, raison: { type: "string" } },
      },
    },
  },
} as const;

const clean = (value: string) => value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();

export function equivalentPrompt(target: EquivalentTarget, candidates: EquivalentCandidate[]): string {
  return [
    `Conseil : ${clean(target.label)}`,
    `Besoin : ${clean(target.need)}`,
    target.referenceName ? `Produit de référence choisi par la pharmacienne : ${clean(target.referenceName)}` : null,
    "",
    `Produits présents dans les pharmacies (${candidates.length}) — identifiant · nom · marque · rayon · usages · fiche VIDAL :`,
    ...candidates.map((c) =>
      [c.shortId, clean(c.name).slice(0, 120), c.brand ? `marque ${clean(c.brand).slice(0, 40)}` : null, c.category, c.tags.length ? `usages : ${c.tags.join(", ")}` : null, c.vidal ? `VIDAL : ${clean(c.vidal).slice(0, 500)}` : "pas de fiche VIDAL"]
        .filter(Boolean)
        .join(" · "),
    ),
  ]
    .filter((line) => line !== null)
    .join("\n");
}

/** La réponse du modèle : seuls les identifiants de la liste, une raison non vide, chaque produit une fois. */
export function parseEquivalents(raw: unknown, candidates: readonly EquivalentCandidate[]): { candidate: EquivalentCandidate; reason: string }[] {
  const list = raw && typeof raw === "object" && Array.isArray((raw as { equivalents?: unknown }).equivalents) ? (raw as { equivalents: unknown[] }).equivalents : [];
  const byId = new Map(candidates.map((c) => [c.shortId, c]));
  const out: { candidate: EquivalentCandidate; reason: string }[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const { id, raison } = item as { id?: unknown; raison?: unknown };
    const candidate = typeof id === "string" ? byId.get(id.trim()) : undefined;
    const reason = typeof raison === "string" ? clean(raison).slice(0, 200) : "";
    if (!candidate || !reason || seen.has(candidate.ean)) continue;
    seen.add(candidate.ean);
    out.push({ candidate, reason });
  }
  return out;
}

/** Une fiche VIDAL de parapharmacie réduite à ce qui dit l'usage : composition, propriétés, conseils d'utilisation. */
export function vidalUsage(monograph: string | null, composition: string | null): string | null {
  if (monograph) {
    const start = monograph.search(/COMPOSITION|PROPRI[ÉE]T[ÉE]S/i);
    return monograph.slice(start >= 0 ? start : 0, (start >= 0 ? start : 0) + 700);
  }
  return composition;
}

// ---------------------------------------------------------------- Étape 1 : les mots qui désignent ce type de produit

export const KEYWORDS_TOOL = "mots_produits";

export const KEYWORDS_SYSTEM = `Tu aides à retrouver, dans les stocks de pharmacies françaises (libellés courts, souvent abrégés et en majuscules), TOUS les produits qui répondent à un besoin de conseil, toutes marques et toutes gammes confondues.
Donne les mots qui apparaissent dans le NOM de ces produits : substances ou souches (« boulardii », « rhamnosus »), mots d'usage (« hémorroïde », « hemoroid »), noms de gammes et de marques connues en officine française (« ultra levure », « titanoreine »). Mots simples, sans accent obligatoire, 4 lettres au moins, 25 au plus. Rien de vague (« soin », « gélule »).
Réponds en appelant l'outil ${KEYWORDS_TOOL}.`;

export const KEYWORDS_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["mots"],
  properties: { mots: { type: "array", items: { type: "string" } } },
} as const;

export function keywordsPrompt(target: EquivalentTarget): string {
  return [`Conseil : ${clean(target.label)}`, `Besoin : ${clean(target.need)}`, target.referenceName ? `Produit de référence : ${clean(target.referenceName)}` : null].filter(Boolean).join("\n");
}

const VAGUE = new Set(["soin", "soins", "gelule", "gelules", "creme", "comprime", "sachet", "produit", "complement", "alimentaire", "naturel", "adulte", "enfant", "bebe"]);

export function parseKeywords(raw: unknown): string[] {
  const list = raw && typeof raw === "object" && Array.isArray((raw as { mots?: unknown }).mots) ? (raw as { mots: unknown[] }).mots : [];
  return [...new Set(list.filter((w): w is string => typeof w === "string").map((w) => normalizeProductText(w)).filter((w) => w.length >= 4 && !VAGUE.has(w)))].slice(0, 25);
}
