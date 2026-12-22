/**
 * Les filtres du marché VIDAL dans la console (Donna, 22 déc. 2026) : « je ne veux que la vitamine C per os, pas les sérums
 * visage », « je veux pouvoir cliquer que sur des formes adultes », « toutes les vitamines C 500 mg et 1000 mg », et jamais un
 * produit pour chevaux (Equisport) proposé avec un médicament humain.
 *
 * Tout est lu dans le LIBELLÉ VIDAL (« Cpr eff », « Gél », « S buv », « Sérum », « Cr ») et son type (« VETERINARY ») : une
 * forme qui n'est pas écrite n'est pas devinée — le produit est alors « forme non écrite ».
 */

export type MarketForm = "ORAL" | "EXTERNAL" | "UNKNOWN";
export type MarketAudience = "CHILD" | "ADULT";

const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** Ce qui s'avale : comprimé, gélule, capsule, poudre, sachet, stick, buvable, sirop, ampoule, gomme, pastille… */
const ORAL = /\b(cpr|cp|comprimes?|gelules?|caps|capsules?|pdr|poudres?|sach|sachets?|sticks?|buv|buvables?|sirops?|amp|ampoules?|gommes?|gummies|gummy|past|pastilles?|effervescent\w*|eff|a croquer|a sucer|orodispersibles?|microbilles?|gle|granules?|tablettes?|softgels?|perles?|infusions?|tisanes?|cps|oursons?|sucettes?|bonbons?|gom|a macher|liquide|effe|barres?|\w*gommes)\b|\b\d+\s*gel\b/;
/** « Gél » (gélule) n'est pas « Gel » (gel cutané) : lu avant la suppression des accents. */
const GELULE = /\bgél\b/i;
/** Ce qui s'applique : sérum, crème, lait, lotion, baume, masque, mousse, shampooing, patch, vernis… */
const EXTERNAL = /\b(serums?|cr|cremes?|lait (?:corps|corporel|hydratant|demaquillant|solaire|nettoyant|apres)|lotions?|baumes?|masques?|mousses?|shampo\w*|apres-shampo\w*|gel douche|gel nettoyant|demaquill\w*|vernis|base coat|top coat|patchs?|roll-on|deodorants?|dentifrices?|bain de bouche|collyres?|spray nasal|creme|pommades?|onguents?|soin|contour des yeux|fond de teint|ecran|spf\s*\d+|huile seche|huile corps|huile visage|savon|exfoliant|gommage|scrub|micellaire|eau de toilette|brume|bme|masq|huile de douche|huile peaux|coffret|vanity)\b/;

/** La forme d'un produit, lue dans son libellé VIDAL. */
export function marketFormOf(name: string): MarketForm {
  const text = fold(name);
  if (EXTERNAL.test(text)) return "EXTERNAL";
  if (GELULE.test(name) || ORAL.test(text)) return "ORAL";
  return "UNKNOWN";
}

const CHILD = /\b(enfants?|junior|kids?|bebes?|baby|nourrissons?|pediatri\w*|\d+\s*(mois|ans)|\d+\s*-\s*\d+\s*ans|3-18)\b/;

/** Pour l'enfant quand le libellé le dit (« ENFANT », « Junior », « 4 ans », « 3-18 ans ») ; adulte sinon. */
export function marketAudienceOf(name: string): MarketAudience {
  return CHILD.test(fold(name)) ? "CHILD" : "ADULT";
}

const ANIMALS = /\b(chiens?|chiots?|chats?|chatons?|chevaux|cheval|equins?|equides?|poulains?|yearling|cochons? d'inde|lapins?|rongeurs?|oiseaux|furets?|nac|bovins?|ovins?|animaux|veterinaire)\b/;

/** Un produit pour animaux : rangé « VETERINARY » par VIDAL, ou une espèce écrite dans le libellé. */
export function isForAnimals(item: { name: string; itemType?: string | null }): boolean {
  return item.itemType === "VETERINARY" || ANIMALS.test(fold(item.name));
}

const UNITS = "mg|g|µg|mcg|ui|ml|%|kg|l";
const UNIT_AFTER = new RegExp(`^\\s*(${UNITS})\\b`);

/** « 1000 mg », « 1000mg » et « 1 000 mg » se lisent de la même façon : « 1000mg ». */
function compactDoses(text: string): string {
  return text.replace(/(\d)\s+(?=\d{3}\b)/g, "$1").replace(new RegExp(`(\\d)\\s+(${UNITS})\\b`, "g"), "$1$2");
}

/** Un mot de dosage (« 1000mg », « 500 ») trouvé dans un libellé : avec son unité, ou en nombre seul (« Vitamine C 1000 Cpr »). */
function hasDose(text: string, num: string, unit: string | undefined): boolean {
  const pattern = new RegExp(`(^|[^0-9,.])${num.replace(".", "\\.")}(?![0-9])`, "g");
  for (const match of text.matchAll(pattern)) {
    const after = text.slice((match.index ?? 0) + match[0].length);
    const written = after.match(UNIT_AFTER)?.[1];
    if (!written || (unit && written === unit)) return true;
  }
  return false;
}

function wordMatches(text: string, word: string): boolean {
  const dose = word.match(new RegExp(`^(\\d+(?:[.,]\\d+)?)(${UNITS})?$`));
  if (dose) return hasDose(text, dose[1].replace(",", "."), dose[2]);
  return text.includes(word);
}

/**
 * « Affiner » : des mots qui doivent tous être dans le libellé (« magnésium bisglycinate »), la virgule pour « ou »
 * (« 500 mg, 1000 mg »), un tiret devant un mot pour l'écarter (« -sérum »). Sans accents ni majuscules.
 */
export function refineMatches(label: string, query: string): boolean {
  const text = compactDoses(fold(label)).replace(/(\d),(\d)/g, "$1.$2");
  const groups = compactDoses(fold(query))
    .split(/[,;]|\bou\b/)
    .map((group) => group.trim().split(/\s+/).filter(Boolean))
    .filter((group) => group.length > 0);
  const excluded = groups.flat().filter((word) => word.startsWith("-") && word.length > 1).map((word) => word.slice(1));
  if (excluded.some((word) => wordMatches(text, word))) return false;
  const wanted = groups.map((group) => group.filter((word) => !word.startsWith("-"))).filter((group) => group.length > 0);
  return wanted.length === 0 || wanted.some((group) => group.every((word) => wordMatches(text, word)));
}
