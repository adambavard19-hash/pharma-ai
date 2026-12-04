import type { CatalogProduct } from "./types";
import { brandKey, productMatchesBrand } from "../catalog/brand";
import { AROMATHERAPY_RANGES } from "./engines/advice";

/**
 * Les modules de conseil (fondateur, 29 oct. 2026) : « certains pharmaciens sont plus orientés huiles essentielles et
 * phytothérapie, d'autres médicaments conseils chimiques ; je veux que le pharmacien ait le choix ». Une pharmacie choisit
 * un ou plusieurs modules ; pour chaque conseil, une référence de ses modules passe devant les autres.
 *
 * Le module ne choisit que parmi des références DÉJÀ admises pour ce conseil (pertinentes, sûres pour ce patient, en
 * stock) : il ne fait jamais entrer un produit écarté, et un conseil sans référence du module reste proposé tel quel.
 *
 * Module PUR : la pharmacie garde son choix dans `Pharmacy.settings.modules`, le moteur l'applique ici.
 */

export const ADVICE_MODULES = [
  { code: "PHYTOTHERAPIE", label: "Phytothérapie", short: "Plantes", description: "Gélules, tisanes, extraits et sirops aux plantes." },
  { code: "AROMATHERAPIE", label: "Aromathérapie", short: "Huiles essentielles", description: "Huiles essentielles et complexes aux huiles essentielles." },
  { code: "MEDICAMENT_CONSEIL", label: "Médicaments conseil", short: "Chimiques", description: "Médicaments sans ordonnance d'allopathie : sirops, comprimés, pastilles, crèmes." },
] as const;

export type AdviceModuleCode = (typeof ADVICE_MODULES)[number]["code"];

export const MODULES_SETTING_KEY = "modules";

const CODES = new Set<string>(ADVICE_MODULES.map((item) => item.code));

export const moduleLabel = (code: string): string => ADVICE_MODULES.find((item) => item.code === code)?.label ?? code;

/** Lit le choix enregistré : seuls les codes connus, sans doublon, dans l'ordre des modules. */
export function readModules(value: unknown): AdviceModuleCode[] {
  if (!Array.isArray(value)) return [];
  const chosen = new Set(value.filter((code): code is string => typeof code === "string" && CODES.has(code)));
  return ADVICE_MODULES.map((item) => item.code).filter((code) => chosen.has(code));
}

const ESSENTIAL_OIL = new RegExp(String.raw`huiles? essentielles?|\bhe\b|\bhle ess|aromath|${AROMATHERAPY_RANGES}`, "i");
/** L'homéopathie a un code de médicament, mais elle n'est pas un médicament conseil chimique. */
const HOMEOPATHY = /boiron|lehning|\bgranules?\b|\b\d+\s?(?:ch|dh|k)\b|homeop|homéop/i;
/** Un code CIP de médicament (34009…) : une boîte autorisée comme médicament, pas une référence de parapharmacie. */
const MEDICINE_CODE = /^34009\d{8}$/;

/** Le module d'un produit, d'après son libellé, sa catégorie et son code ; null : aucun des trois. */
export function productModule(product: Pick<CatalogProduct, "name" | "brand" | "category" | "ean">): AdviceModuleCode | null {
  const label = `${product.name} ${product.brand ?? ""}`;
  if (ESSENTIAL_OIL.test(label)) return "AROMATHERAPIE";
  if (product.category === "PHYTOTHERAPIE") return "PHYTOTHERAPIE";
  if (product.ean && MEDICINE_CODE.test(product.ean) && !HOMEOPATHY.test(label)) return "MEDICAMENT_CONSEIL";
  return null;
}

// ---------------------------------------------------------------------------------------------------------------
// Les modules créés dans la console et leurs gammes (fondateur, 4 déc. 2026)
// ---------------------------------------------------------------------------------------------------------------
//
// « Donne-moi la possibilité de créer d'autres modules ; ils ne sont en ligne qu'une fois validés un par un ; je veux insérer
// les laboratoires et les gammes de chaque module (Pranarôm, Puressentiel pour l'aromathérapie ; Arkopharma, Prescription
// Nature, Naturactive pour la phytothérapie). » Le catalogue est gardé dans PlatformSetting « advice.modules ».

export const MODULE_CATALOGUE_KEY = "advice.modules";

export type ModuleStatus = "DRAFT" | "VALIDATED";

export type ModuleDefinition = { code: string; label: string; short: string; description: string; builtIn: boolean; status: ModuleStatus; gammes: string[] };

/** Ce qu'une pharmacie a choisi, prêt pour le moteur : le module et ses gammes. */
export type AdviceModuleChoice = { code: string; gammes: string[] };

const LIMITS = { label: 60, short: 30, description: 240, gammes: 60, gamme: 60, modules: 40 } as const;
const cleanText = (value: unknown, max: number): string => (typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const cleanGammes = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    const name = cleanText(item, LIMITS.gamme);
    const key = brandKey(name);
    if (name.length >= 2 && key && !seen.has(key)) {
      seen.add(key);
      out.push(name);
    }
  }
  return out.slice(0, LIMITS.gammes);
};

/** Un code de module créé dans la console : « PERSO_HOMEOPATHIE » à partir de son nom. */
export function customModuleCode(label: string): string {
  const slug = label.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 30);
  return `PERSO_${slug || "MODULE"}`;
}

/**
 * Le catalogue des modules : les trois de PharmaBoost (toujours validés ; leurs gammes se complètent), puis ceux créés dans la
 * console, chacun avec son statut. Une valeur abîmée ne casse rien : on garde ce qui se lit.
 */
export function readModuleCatalogue(value: unknown): ModuleDefinition[] {
  const stored = Array.isArray((value as { modules?: unknown } | null)?.modules) ? ((value as { modules: unknown[] }).modules) : [];
  const byCode = new Map<string, Record<string, unknown>>();
  for (const item of stored) {
    if (item && typeof item === "object" && typeof (item as { code?: unknown }).code === "string") byCode.set((item as { code: string }).code, item as Record<string, unknown>);
  }
  const builtIns: ModuleDefinition[] = ADVICE_MODULES.map((item) => ({ ...item, builtIn: true, status: "VALIDATED", gammes: cleanGammes(byCode.get(item.code)?.gammes) }));
  const customs: ModuleDefinition[] = [];
  for (const [code, item] of byCode) {
    if (CODES.has(code) || !/^PERSO_[A-Z0-9_]{1,40}$/.test(code)) continue;
    const label = cleanText(item.label, LIMITS.label);
    if (label.length < 2) continue;
    customs.push({ code, label, short: cleanText(item.short, LIMITS.short) || label, description: cleanText(item.description, LIMITS.description), builtIn: false, status: item.status === "VALIDATED" ? "VALIDATED" : "DRAFT", gammes: cleanGammes(item.gammes) });
  }
  return [...builtIns, ...customs.slice(0, LIMITS.modules)];
}

/** Ce que la base garde du catalogue : les gammes des modules PharmaBoost, et les modules créés en entier. */
export function storedCatalogue(modules: ModuleDefinition[]): { modules: Record<string, unknown>[] } {
  return { modules: modules.map((item) => (item.builtIn ? { code: item.code, gammes: item.gammes } : { code: item.code, label: item.label, short: item.short, description: item.description, status: item.status, gammes: item.gammes })) };
}

/** Vérifie un module créé ou modifié dans la console. */
export function parseModuleDraft(raw: unknown): { ok: true; value: { label: string; short: string; description: string; gammes: string[] } } | { ok: false; error: string } {
  const input = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const label = cleanText(input.label, LIMITS.label);
  if (label.length < 2) return { ok: false, error: "Donnez un nom au module (« Homéopathie », « Micronutrition »…)." };
  return { ok: true, value: { label, short: cleanText(input.short, LIMITS.short) || label, description: cleanText(input.description, LIMITS.description), gammes: cleanGammes(input.gammes) } };
}

/** Les modules choisis par une pharmacie, ceux du catalogue VALIDÉS seulement, avec leurs gammes, dans l'ordre du catalogue. */
export function choicesOf(value: unknown, catalogue: ModuleDefinition[]): AdviceModuleChoice[] {
  if (!Array.isArray(value)) return [];
  const chosen = new Set(value.filter((code): code is string => typeof code === "string"));
  return catalogue.filter((item) => item.status === "VALIDATED" && chosen.has(item.code)).map((item) => ({ code: item.code, gammes: item.gammes }));
}

/**
 * Le module d'un produit parmi ceux d'une pharmacie : une gamme du module (Pranarôm…) d'abord, puis la reconnaissance
 * habituelle des trois modules PharmaBoost (huiles essentielles, plantes, code de médicament). `null` : aucun.
 */
export function moduleOfProduct(product: Pick<CatalogProduct, "name" | "brand" | "category" | "ean">, choices: readonly AdviceModuleChoice[]): string | null {
  if (choices.length === 0) return null;
  for (const choice of choices) if (choice.gammes.some((gamme) => productMatchesBrand(product, brandKey(gamme)))) return choice.code;
  const builtIn = productModule(product);
  return builtIn && choices.some((choice) => choice.code === builtIn) ? builtIn : null;
}

/** Le nom d'un module, dans un catalogue (repli : les trois de PharmaBoost, puis le code). */
export function moduleLabelIn(code: string, catalogue: readonly ModuleDefinition[]): string {
  return catalogue.find((item) => item.code === code)?.label ?? moduleLabel(code);
}
