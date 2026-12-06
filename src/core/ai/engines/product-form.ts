import { normalizeProductName } from "@/core/ai/engines/product-name";

/**
 * Le produit proposé doit être celui que dit le conseil validé (Donna, 5 déc. 2026 : « une recharge de brosse à dents pour
 * du Zolpidem, je n'ai jamais validé ce conseil »). Le conseil validé disait « spray buccal hydratant » ; ses étiquettes
 * (« hygiène bucco-dentaire ») attrapaient aussi la recharge INAVA du stock, et elle a été proposée.
 *
 * Règle : une brosse à dents, une recharge, une brossette, un fil dentaire ou un hydropulseur n'est JAMAIS proposé par un
 * conseil dont le texte ne parle pas de brosse. « En complément du brossage » ne suffit pas : c'est un geste, pas le produit.
 */
export const TOOTHBRUSH_PRODUCT = [
  String.raw`bross`,
  String.raw`\bbden\b`,
  String.raw`\bb\.? ?a\.? ?d\b`,
  String.raw`\binava\b(?=.*\b(?:rech|recharge|power|souple|hybrid|\d+ ?/ ?\d+)\b)`,
  String.raw`fil dentaire`,
  String.raw`hydropulseur`,
  String.raw`jet dentaire`,
  String.raw`interdentaire`,
];

/** Le texte du conseil parle-t-il d'une brosse (le produit), et pas seulement du geste de brossage ? */
export function adviceNamesToothbrush(...texts: (string | null | undefined)[]): boolean {
  const text = normalizeProductName(texts.filter(Boolean).join(" "));
  return /\bbrosses?\b|brossette|\bbrins?\b|fil dentaire|hydropulseur|interdentaire|brossage (?:tres |ultra|extra|plus )?-?souple/.test(text);
}

/** Les motifs à exclure pour un conseil : les brosses et accessoires, sauf si le conseil les nomme. */
export function formExclusionsFor(...texts: (string | null | undefined)[]): string[] {
  return adviceNamesToothbrush(...texts) ? [] : TOOTHBRUSH_PRODUCT;
}
