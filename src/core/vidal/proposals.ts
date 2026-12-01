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

// ---------------------------------------------------------------- Les routines (fondateur, 2 déc. 2026)

export const ROUTINE_TOOL = "proposer_routine";

/**
 * Une ROUTINE autour d'un médicament (soins de peau sous rétinoïde, flore et confort digestif sous antibiotique…) : 2 à 4
 * étapes, un produit de la liste par étape. Elle n'est proposée que si elle a vraiment du sens pour CE traitement, tel que
 * VIDAL le décrit ; sinon, rien. Elle arrive « à relire » dans la console, comme une routine écrite à la main.
 */
export const VIDAL_ROUTINE_SYSTEM = `Tu prépares, pour la pharmacienne de PharmaBoost, une ROUTINE de conseil en officine en France autour d'un médicament : 2 à 4 étapes successives (par exemple « Nettoyer », « Hydrater », « Protéger ») qui accompagnent ce traitement, chacune remplie par UN produit de la liste reçue. Elle relira la routine avant qu'elle n'aille au comptoir.

Ne propose une routine que si elle a vraiment du sens pour ce traitement, d'après sa fiche VIDAL (effets indésirables fréquents à accompagner, soin quotidien lié à la maladie traitée). Un seul produit utile n'est pas une routine : réponds alors « aucune ». Jamais un produit pour enfant si le traitement n'est pas pédiatrique, jamais un médicament, jamais deux étapes qui font la même chose.

Si tu proposes une routine : un titre court (60 caractères au plus, « Routine peau sous isotrétinoïne »), une raison pour la pharmacienne qui cite VIDAL (140 caractères au plus), une phrase que le pharmacien dit au patient (250 caractères au plus, vouvoiement, qui contient {product} là où s'écrit le premier produit), et les étapes : un nom court (25 caractères au plus) et l'identifiant du produit (« P01 »). Aucune allégation thérapeutique, aucune posologie, aucun chiffre.

Réponds toujours en appelant l'outil ${ROUTINE_TOOL}.`;

export const ROUTINE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["aucune"],
  properties: {
    aucune: { type: "boolean", description: "Vrai si aucune routine n'a de sens pour ce traitement." },
    titre: { type: "string" },
    raison: { type: "string" },
    phrase: { type: "string" },
    etapes: {
      type: "array",
      items: { type: "object", additionalProperties: false, required: ["nom", "id"], properties: { nom: { type: "string" }, id: { type: "string" } } },
    },
  },
} as const;

const cleanText = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");

/** La réponse du modèle, relue : 2 à 4 étapes, des identifiants de la liste, chacun une fois, une phrase avec {product}. */
export function parseRoutine(raw: unknown, ids: ReadonlySet<string>): { title: string; reason: string; script: string; steps: { label: string; id: string }[] } | null {
  const input = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (input.aucune === true || !Array.isArray(input.etapes)) return null;
  const seen = new Set<string>();
  const steps = input.etapes.flatMap((step) => {
    const item = (step && typeof step === "object" ? step : {}) as Record<string, unknown>;
    const id = cleanText(item.id, 8);
    const label = cleanText(item.nom, 40);
    if (!ids.has(id) || seen.has(id) || label.length < 2) return [];
    seen.add(id);
    return [{ label, id }];
  });
  const title = cleanText(input.titre, 80);
  const reason = cleanText(input.raison, 160);
  const script = cleanText(input.phrase, 420);
  if (steps.length < 2 || steps.length > 4 || title.length < 4 || reason.length < 4 || !script.includes("{product}")) return null;
  return { title, reason, script, steps };
}
