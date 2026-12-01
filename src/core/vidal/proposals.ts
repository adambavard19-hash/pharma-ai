import { ROBOT_NEED_KEYS, ROBOT_NEED_LABELS, ROBOT_TOOL_NAME } from "@/core/ai/robot-suggestion";
import type { VidalAlert, VidalSheet } from "./sheet";

/**
 * La préparation des associations à partir de VIDAL (fondateur, 1er déc. 2026 : « Donna ne peut pas tout rentrer à la main »).
 * Module PUR : la consigne du modèle, ce qu'on lui dit du médicament (sa fiche VIDAL), et ce qui écarte un produit.
 *
 * Rien ne part au comptoir d'ici : chaque proposition attend dans Console › Conseils (« Proposés par le robot ») qu'Adam ou
 * Donna la valide — une à une ou toutes celles d'un groupe d'un clic (fondateur, 1er déc. 2026 : « Donna valide en masse »).
 */

export const VIDAL_PROPOSAL_SYSTEM = `Tu prépares, pour la pharmacienne de PharmaBoost, des associations de conseil en officine en France : quand ce médicament est délivré, quel produit (parapharmacie, complément, dispositif, hygiène) le pharmacien peut-il proposer en plus ? Elle relira chaque proposition avant qu'elle n'aille au comptoir.

Tu t'appuies sur la fiche VIDAL du médicament (ses indications, ses effets indésirables fréquents, sa voie d'administration) : le produit répond à un besoin qui découle de CE traitement (un effet indésirable à accompagner, une hygiène liée à la maladie traitée, une forme à protéger). Tu choisis UNIQUEMENT dans la liste des produits reçue.

Ce que tu choisis :
- un produit de confort, d'hygiène, de soin, de nutrition ou un dispositif qui accompagne logiquement ce traitement, tel que VIDAL le décrit ;
- jamais un produit qui ferait doublon avec le médicament (même usage, même actif) ni un médicament ;
- jamais un produit pour enfant, bébé ou nourrisson si le médicament n'est pas pédiatrique ;
- jamais un produit qui n'a de sens que pour une autre forme du médicament (rien « pour l'estomac » après une crème ou une injection) ;
- jamais un produit dont l'association avec ce médicament pose un problème connu ;
- rien si aucun produit ne convient : une liste vide est une bonne réponse, bien meilleure qu'un produit forcé.

Pour chaque produit : son identifiant (« P01 »), le besoin dans la liste fermée, une raison pour la pharmacienne (140 caractères au plus) qui cite le fait VIDAL sur lequel elle repose (« VIDAL : diarrhée fréquente »), et une phrase que le pharmacien peut dire (250 caractères au plus), qui contient {product} à la place du nom du produit. La phrase est sobre : elle propose, elle ne promet rien ; aucune allégation thérapeutique ni promesse d'effet (« guérit », « soigne », « soulage », « traite », « calme », « apaise », « efficace », « contre les… »…), aucun dosage, aucune posologie, aucun chiffre.

Réponds toujours en appelant l'outil ${ROBOT_TOOL_NAME}, même pour ne rien proposer.

Besoins possibles : ${ROBOT_NEED_KEYS.map((key) => `${key} (${ROBOT_NEED_LABELS[key]})`).join(" · ")}.`;

const list = (items: string[], max: number) => (items.length > 0 ? items.slice(0, max).join(" ; ") : "non précisé");

/** Ce qu'on dit au modèle du médicament : sa fiche VIDAL, et rien d'autre. */
export function vidalContext(sheet: VidalSheet): string {
  return [
    `Fiche VIDAL du médicament : ${sheet.name}`,
    `Composition : ${sheet.composition ?? "non précisée"}`,
    `Classes VIDAL : ${list(sheet.classes, 6)}`,
    `Voies d'administration : ${list(sheet.routes, 8)}`,
    `Indications : ${list(sheet.indications, 10)}`,
    `Effets indésirables : ${list(sheet.sideEffects, 20)}`,
    `Contre-indications : ${list(sheet.contraindications.map((c) => c.label), 12)}`,
  ].join("\n");
}

/**
 * Une alerte VIDAL qui interdit de proposer ce produit avec ce médicament : une contre-indication, une association
 * déconseillée, une redondance de substance. « À prendre en compte » et « précaution d'emploi » n'écartent pas : la
 * pharmacienne les lit sur la proposition.
 */
export function blocksProposal(alert: VidalAlert): boolean {
  if (alert.type === "CONTRAINDICATION" || alert.type === "REDUNDANT_ACTIVE_INGREDIENT" || alert.type === "REDUNDANCY" || alert.type === "ALLERGY") return true;
  if (alert.type !== "DRUG_INTERACTION") return false;
  return /contre-indi|d[ée]conseill/i.test(`${alert.level ?? ""} ${alert.text}`);
}

/** Un médicament qu'un conseil écrit (règle du code) couvre déjà : pas de proposition en double. */
export function coveredByRules(atcCode: string, rules: readonly { atcPrefixes: string[] }[]): boolean {
  return rules.some((rule) => rule.atcPrefixes.some((prefix) => prefix.length >= 3 && atcCode.startsWith(prefix)));
}

/** Ce que la fiche VIDAL d'un produit de parapharmacie dit de la grossesse, de l'allaitement et de l'enfant : une ligne. */
export function paraWarnings(monograph: string | null): string | null {
  if (!monograph) return null;
  const match = monograph.match(/(?:FERTILIT[ÉE][^\n]*|GROSSESSE[^\n]*)\n+([^\n]{3,200})/i);
  return match ? match[1].trim() : null;
}
