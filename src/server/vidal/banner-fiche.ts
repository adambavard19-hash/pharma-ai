import { findVidalProducts, vidalConfigured, vidalSheet } from "@/server/vidal/facts";
import { ficheOf, type BannerFiche } from "@/core/vidal/fiche";

export type BannerFicheResult = { ok: true; fiche: BannerFiche } | { ok: false; error: string };

/**
 * La fiche VIDAL d'un produit de la bannière, par son libellé de caisse (fondateur, 6-7 déc. 2026 : « toujours pouvoir cliquer
 * sur le produit et avoir sa fiche, grâce à VIDAL, en ligne aussi »). Seul le nom du produit part à VIDAL, jamais rien du patient.
 * Gardée en mémoire 12 h : une même fiche n'est pas redemandée à chaque clic.
 */
const CACHE = new Map<string, { at: number; result: BannerFicheResult }>();
const TTL = 12 * 60 * 60 * 1000;

export async function loadBannerFiche(query: string): Promise<BannerFicheResult> {
  const name = query.replace(/\s+/g, " ").trim();
  if (name.length < 2 || name.length > 160) return { ok: false, error: "Produit manquant." };
  if (!vidalConfigured()) return { ok: false, error: "VIDAL n'est pas branché sur ce serveur." };
  const key = fold(name);
  const cached = CACHE.get(key);
  if (cached && Date.now() - cached.at < TTL) return cached.result;
  try {
    const { hit, otherDose } = await findByName(name);
    const sheet = hit ? await vidalSheet(hit.vidalId, { withDocument: true }) : null;
    const result: BannerFicheResult = !hit ? { ok: false, error: "Produit introuvable dans VIDAL." } : !sheet ? { ok: false, error: "Fiche VIDAL illisible." } : { ok: true, fiche: { ...ficheOf(sheet), ...(otherDose ? { otherDose: true } : {}) } };
    if (CACHE.size > 2000) CACHE.clear();
    CACHE.set(key, { at: Date.now(), result });
    return result;
  } catch {
    return { ok: false, error: "VIDAL ne répond pas." };
  }
}

const fold = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/**
 * Un libellé de logiciel de caisse (« CERAVE CREME LAVANTE HYDRATANTE 236ML ») ne se trouve pas tel quel dans VIDAL : on retire
 * contenances et dosages, puis on raccourcit mot par mot (jamais sous deux mots) ; le produit trouvé doit porter le premier mot
 * (la marque), sinon rien — jamais la fiche d'un autre produit. Un code-barres, quand on l'a, est cherché tel quel.
 */
export async function findByName(query: string) {
  if (/^\d{7,13}$/.test(query)) return { hit: (await findVidalProducts(query, 1))[0], otherDose: false };
  const words = query.split(/\s+/).filter((word) => !/^(\d+([.,]\d+)?)?(ml|g|mg|l|cl|cp|gel|gelules?|comprimes?|x\d+|\d+)$/i.test(word));
  const brand = fold(words[0] ?? "");
  const asked = fold(query);
  const withUnit = [...asked.matchAll(/\b(\d+(?:[.,]\d+)?)\s?(mg|g)\b/g)].map((match) => ({ value: match[1], unit: match[2] }));
  // « Ibuprofène 400 », « Kardégic 75 » : un nombre seul après le nom, au comptoir, ce sont des milligrammes.
  const bare = withUnit.length ? [] : [...asked.matchAll(/\b(\d{2,4})\b(?!\s?(?:ml|cl|l|gel|cp|comprimes?|gelules?|sachets?))/g)].map((match) => ({ value: match[1], unit: "mg" }));
  const doses = [...withUnit, ...bare];
  // Une forme enfant ou bébé n'est jamais prise pour la forme adulte (posologie différente), sauf si le libellé le dit.
  const otherPublic = (name: string) => /\b(enfants?|bebes?|nourrissons?|junior|kids?)\b/.test(fold(name)) && !/\b(enfants?|bebes?|nourrissons?|junior|kids?)\b/.test(asked);
  // Le libellé avec son dosage d'abord (« AMOXICILLINE BIOGARAN 1 g »), puis raccourci.
  const doseText = doses.map((dose) => `${dose.value} ${dose.unit}`).join(" ");
  const attempts = [...(doseText ? [`${words.slice(0, 3).join(" ")} ${doseText}`] : []), ...Array.from({ length: Math.max(0, Math.min(words.length, 6) - Math.min(2, words.length) + 1) }, (_, i) => words.slice(0, Math.min(words.length, 6) - i).join(" "))];
  // Toutes les recherches partent en même temps (fondateur, 7 déc. 2026 : trop lent) ; on garde la première qui convient, dans l'ordre.
  const unique = [...new Set(attempts)].slice(0, 5);
  const results = await Promise.all(unique.map((attempt) => findVidalProducts(attempt, 10).catch(() => [])));
  for (const hits of results) {
    // Une association (« AMOXICILLINE/ACIDE CLAVULANIQUE ») n'est jamais prise pour le produit seul.
    const combined = (name: string) => /[/+]/.test(name) && !/[/+]/.test(query);
    const fitting = hits.filter((candidate) => fold(candidate.name).includes(brand) && !otherPublic(candidate.name) && !combined(candidate.name));
    // Le dosage du libellé (« 200 MG ») départage : jamais 100 mg pour 200 mg quand VIDAL a le bon.
    const exact = fitting.find((candidate) => doses.length > 0 && doses.every((dose) => new RegExp(`\\b${dose.value}\\s?${dose.unit}\\b`).test(fold(candidate.name))));
    if (exact) return { hit: exact, otherDose: false };
    // Pas le même dosage dans VIDAL : la fiche de la même spécialité, et la bannière le DIT (jamais un dosage faux en silence).
    if (fitting[0] && doses.length === 0) return { hit: fitting[0], otherDose: false };
  }
  // Aucun bon dosage nulle part : la même spécialité, signalée.
  for (const hits of results) {
    const fitting = hits.filter((candidate) => fold(candidate.name).includes(brand) && !otherPublic(candidate.name) && !(/[/+]/.test(candidate.name) && !/[/+]/.test(query)));
    if (fitting[0]) return { hit: fitting[0], otherDose: doses.length > 0 };
  }
  return { hit: undefined, otherDose: false };
}
