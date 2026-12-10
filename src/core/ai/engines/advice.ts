import { formExclusionsFor } from "@/core/ai/engines/product-form";
import { drugRoutesOf } from "@/core/associations/routes";
import type { PopulationVigilanceRule } from "./population-vigilance";
import { applyPriorityRankings, type PriorityRankings } from "../priority-ranking";
import { SKIN_SERIES_2_ADVICE_RULES } from "./conseil-peau-serie-2";
import { SKIN_SERIES_3_ADVICE_RULES } from "./conseil-peau-serie-3";
import { SKIN_SERIES_4_ADVICE_RULES } from "./conseil-peau-serie-4";
import { SKIN_SERIES_5_ADVICE_RULES } from "./conseil-peau-serie-5";
import { SKIN_SERIES_1_ADVICE_RULES } from "./conseil-peau-serie-1";
import { PAIN_ZONE_RULES } from "./pain-zones";
import { passesNameGate, type NameGate } from "./name-gate";
import type {
  AdviceOpportunityResult,
  CatalogProduct,
  DrugKnowledge,
  PatientContext,
  ProductCategoryCode,
} from "../types";
import type { IdentifiedNeed, NeedKey } from "../../understanding";

/**
 * Moteur d'opportunités de conseil (étape D).
 *
 * Point essentiel : on ne fait PAS « antibiotique ⇒ probiotique ». On évalue un
 * faisceau de conditions, on pondère, et on expose systématiquement la raison.
 * Chaque règle déclare :
 *   • ce qui la déclenche (classe ATC / classe thérapeutique / effet fréquent) ;
 *   • ce qui la renforce ou l'affaiblit selon le contexte patient ;
 *   • ce qui la BLOQUE ;
 *   • la formulation destinée au pharmacien.
 *
 * Une opportunité n'est jamais un produit : c'est un besoin de conseil. Le
 * rapprochement avec le catalogue n'intervient qu'à l'étape suivante.
 */

/**
 * Nature du conseil.
 *
 * `SAFETY` désigne un conseil dont l'absence expose le patient à un risque
 * (photosensibilisation, par exemple) : il ne peut jamais être classé derrière
 * un conseil de confort. Cette garantie est appliquée par `PRIORITY_FLOOR`
 * plus bas et vérifiée par un test.
 */
export type AdviceKind = "SAFETY" | "TOLERANCE" | "COMFORT";

/** Priorité minimale garantie selon la nature du conseil. */
export const PRIORITY_FLOOR: Record<AdviceKind, number> = {
  SAFETY: 80,
  TOLERANCE: 0,
  COMFORT: 0,
};

/** Priorité maximale autorisée selon la nature du conseil. */
export const PRIORITY_CEILING: Record<AdviceKind, number> = {
  SAFETY: 100,
  TOLERANCE: 79,
  COMFORT: 79,
};

/**
 * Ce qui autorise une règle à se déclencher.
 *
 * `CLASS_ONLY` : la règle affirme quelque chose sur la CLASSE du médicament
 * (« ce traitement est un anti-inflammatoire »). Elle ne peut donc se
 * déclencher que sur une correspondance de classe ATC ou thérapeutique — un
 * effet indésirable partagé, comme « troubles digestifs », ne suffit pas et
 * produirait une affirmation fausse.
 *
 * `CLASS_OR_SIDE_EFFECT` : la règle porte sur l'EFFET lui-même (sécheresse
 * buccale, photosensibilisation). Un effet indésirable documenté est alors un
 * déclencheur légitime, quelle que soit la classe.
 */
export type AdviceTriggerMode = "CLASS_ONLY" | "CLASS_OR_SIDE_EFFECT";

/**
 * Où en est la validation professionnelle d'une règle.
 *
 * `PENDING` : écrite et testée, pas encore relue par un pharmacien. Elle peut
 * parler au comptoir — avec des « peut », jamais des « doit » — mais
 * l'administration la montre comme telle. `VALIDATED` : relue, datée, signée.
 */
export type RuleValidation =
  | { status: "PENDING" }
  | { status: "VALIDATED"; validatedAt: string; validatedBy: string };

export type AdviceRule = {
  key: string;
  title: string;
  /** Lignes de la Base maître « Connecteur Pharma » V1 que cette règle couvre. */
  sourceRules?: number[];
  /** Les lignes d'un document de conseil reçu (« Conseil peau — Série 2 ») que cette règle porte. */
  documentRows?: { document: string; rows: number[] };
  kind: AdviceKind;
  /** Version de la règle. Toute modification de fond l'incrémente. */
  version: string;
  validation: RuleValidation;
  triggerMode: AdviceTriggerMode;
  category: ProductCategoryCode;
  /** Préfixes de code ATC déclenchant la règle. */
  atcPrefixes: string[];
  /**
   * Préfixes de code ATC pour lesquels la règle s'efface : une règle plus précise (écrite pour ce
   * médicament, avec sa question) s'en charge. Sans cela, deux règles proposeraient le même
   * hydratant, et la plus générale le ferait sans poser la question que la plus précise exige.
   */
  excludeAtcPrefixes?: string[];
  /**
   * La règle parle d'un traitement par voie générale (flore intestinale ou vaginale, convalescence) : un médicament local —
   * crème, pommade, collyre, gouttes auriculaires, ovule — ne l'ouvre jamais (fondateur, 26 oct. 2026 : la mupirocine crème
   * proposait des probiotiques). Voir `isLocalDrug`.
   */
  systemicOnly?: boolean;
  /**
   * Les règles dont ce conseil n'est que le REPLI : il s'efface dès que l'une d'elles a retenu une référence pour la même
   * vente (pipeline, étape 7). Sans elle — rien en rayon, règle bloquée pour ce patient, supprimée depuis la console —, le
   * repli reste proposé : c'est sa raison d'être. Le lavage oculaire ne s'affiche pas à côté du collyre anti-allergique ; il
   * le remplace quand l'officine n'en a pas.
   */
  fallbackFor?: string[];
  /**
   * Des formules préférées selon le CONTEXTE de la vente : quand un médicament déclencheur porte l'un de ces préfixes ATC,
   * ces motifs passent devant `productPrefer`. Le même lavage nasal se choisit « allergie » sous antihistaminique ; dans un
   * contexte infectieux, l'ordre de la règle reste le seul.
   */
  contextPrefer?: { atcPrefixes: string[]; productPrefer: string[] }[];
  /**
   * La règle s'efface quand une ligne de la VENTE (pas seulement celles qui l'ont ouverte) porte l'un de ces préfixes ATC :
   * le produit qu'elle propose y est déjà. Sans quoi un collyre anti-allergique viendrait s'ajouter à celui de l'ordonnance
   * (doublement thérapeutique) — le garde-fou des substances identiques ne compare pas deux substances différentes.
   */
  blockedWhenSaleHas?: { atcPrefixes: string[]; reason: string };
  /**
   * Un médicament proposé par cette règle doit être une boîte reconnue du catalogue national, dont les conditions de
   * délivrance sont lues (et la liste I ou II écartée, au chargement comme au moteur de sécurité). Un produit de l'officine
   * qui porte un code CIP (3400…) n'a pas ces conditions lues : il n'est pas proposé par cette règle, quelles que soient ses
   * étiquettes (dictionnaire, modèle ou anciennes étiquettes en base).
   */
  verifiedMedicinesOnly?: boolean;
  /**
   * Une porte sur le NOM du médicament, quand l'ATC ne suffit pas à le distinguer d'un autre (clobétasol crème ou
   * shampooing : même code D07AD01). Voir `name-gate.ts`.
   */
  nameGate?: NameGate;
  /** Classes thérapeutiques (libellés du référentiel) déclenchant la règle. */
  therapeuticClasses: string[];
  /** Effets indésirables fréquents qui rendent le conseil pertinent. */
  sideEffectTriggers: string[];
  /**
   * Besoins de la compréhension IA (`src/core/understanding/needs.ts`) qui
   * déclenchent la règle. Le modèle identifie le besoin ; la règle, elle,
   * décide de ce qui en découle. Une règle sans `needTriggers` ne peut être
   * déclenchée que par la couche éditoriale.
   */
  needTriggers?: NeedKey[];
  /**
   * Le texte de la règle NOMME la classe du médicament (« Opioïde ({drug}) », « Antibiothérapie ({drug}) ») : un besoin compris
   * ne l'ouvre jamais sur un médicament dont le code ATC est connu et n'est pas celui de la règle. Sans cela, un Phloroglucinol
   * (antispasmodique) a été présenté comme un « opioïde » sur le besoin « constipation » (fondateur, 22 oct. 2026).
   */
  namesDrugClass?: boolean;
  /**
   * La question à poser au patient AVANT de proposer quoi que ce soit.
   *
   * Écrite ici, relue, versionnée : jamais formulée par le modèle. Dès qu'une
   * règle en porte une, la proposition attend la réponse — quel que soit ce
   * qui a déclenché la règle. Un conseil de confort ne se justifie que si le
   * patient ressent la gêne ; l'ordonnance seule ne le dit pas.
   */
  question?: string;
  /**
   * Le « pourquoi » une fois que le patient a répondu oui : la gêne n'est
   * plus plausible, elle est confirmée. Une phrase, pour le pharmacien.
   */
  confirmedReasonTemplate?: string;
  /** Priorité clinique de base, 0 → 100. Indépendante de toute marge. */
  basePriority: number;
  matchingTags: string[];
  excludeTags: string[];
  /**
   * Motifs (sur le nom du produit, sans accents, en minuscules) qui ÉCARTENT
   * une référence pour cette règle, sauf si un motif de `productPrefer` la
   * sauve. Un bain de bouche alcoolisé après un corticoïde inhalé, par exemple.
   */
  productExclude?: string[];
  /** Motifs qui font préférer une référence à ses équivalentes (« sans alcool »). */
  productPrefer?: string[];
  /**
   * Motifs de préférence et d'exclusion qui DÉPENDENT du patient : un
   * nourrisson ou une personne âgée fragile reçoit un vrai soluté de
   * réhydratation orale, pas des pastilles de confort. Ajoutés aux motifs
   * fixes au moment où l'opportunité se construit.
   */
  productPreferFor?: (patient: PatientContext) => string[];
  productExcludeFor?: (patient: PatientContext) => string[];
  /**
   * Le produit à associer à la proposition, quand la référence retenue en
   * appelle un : `when` reconnaît la référence (un flacon, pas un spray), les
   * `productPatterns` reconnaissent le produit associé dans le stock.
   */
  companion?: { when: string; productPatterns: string[]; productExclude?: string[]; label: string; reason: string };
  /**
   * Ce que le conseil apporte dans ce contexte : trois mots-clés au plus,
   * écrits ici et relus — jamais tirés de l'argumentaire d'un produit. Ils se
   * lisent sur la carte du comptoir, sous la référence proposée.
   */
  benefits?: string[];
  /**
   * Une routine : plusieurs étapes, chacune appariée à une référence du stock,
   * proposées ensemble et si possible dans la même gamme. Chaque étape a ses
   * propres étiquettes d'appariement ; la règle porte le pourquoi commun.
   */
  routine?: {
    title: string;
    /**
     * Une routine composée dans la console (fondateur, 28 oct. 2026) : chaque étape a SA gamme (lavant CeraVe, crème Eucerin,
     * soin La Roche-Posay) — le moteur ne cherche pas une gamme commune ; et les gammes prioritaires du titulaire passent
     * devant la gamme choisie dans la console.
     */
    perStepBrands?: boolean;
    /** Une routine d'un laboratoire (NHCO…) : seuls ses produits, jamais un autre en remplacement (fondateur, 4 déc. 2026). */
    brandOnly?: boolean;
    /** Le nombre d'étapes en rayon sous lequel la routine s'efface au profit de ses conseils seuls. */
    minSteps?: number;
    steps: {
      key: string;
      label: string;
      matchingTags: string[];
      productExclude?: string[];
      productPrefer?: string[];
      benefit: string;
      /** La catégorie du produit de cette étape (une routine de la console mêle lavant, crème, soin) ; absente : celle de la règle. */
      category?: ProductCategoryCode;
      /** La gamme choisie dans la console pour cette étape, et son produit de référence. */
      brand?: string | null;
      ean?: string | null;
    }[];
  };
  /** Explication en langage pharmacien. `{drug}` est remplacé. */
  rationaleTemplate: string;
  /**
   * La même raison en une ligne, lisible sans s'arrêter de parler au patient.
   *
   * Contrainte tenue : elle dit POURQUOI ce conseil surgit pour CE traitement,
   * jamais ce que fait le produit — sans quoi ce serait un argumentaire. Un
   * test vérifie qu'elle reste courte et qu'elle nomme le médicament
   * déclencheur.
   */
  shortReasonTemplate: string;
  /**
   * La phrase à dire au patient, au comptoir. `{drug}` et `{product}` sont
   * remplacés — le reste est écrit ici, relu, versionné.
   *
   * Elle n'est JAMAIS rédigée à la volée : c'est ce qui garantit qu'aucune
   * justification médicale ne peut être inventée pour vendre davantage. Elle
   * énonce un fait lié au traitement, propose, et ne promet rien. Une règle
   * qui peut se déclencher sur un simple effet indésirable
   * (`CLASS_OR_SIDE_EFFECT`) ne doit pas affirmer ce QU'EST le médicament ;
   * un test le vérifie.
   *
   * `{drug}` est substitué à l'étape des opportunités, `{product}` seulement au
   * scoring : l'étape qui juge de la pertinence ne voit toujours pas le
   * catalogue.
   */
  counterScriptTemplate: string;
  /**
   * Le POURQUOI destiné au patient, écrit dans ses mots.
   *
   * Distinct des trois autres : `rationaleTemplate` parle au pharmacien,
   * `shortReasonTemplate` résume le déclencheur clinique, `counterScriptTemplate`
   * est ce qu'on prononce. Celui-ci est ce que le patient LIT — sur la carte du
   * comptoir et sur son plan de traitement. Il énonce le lien entre son
   * traitement et le conseil, sans jargon et sans promesse.
   *
   * Il est écrit ici, relu et versionné — jamais dérivé de l'argumentaire
   * commercial du produit : une raison médicale ne se fabrique pas à partir
   * d'une accroche marketing.
   */
  patientReasonTemplate: string;
  clinicalContext: string;
  safetyNotes: string[];
  /** Renvoie une raison de blocage, ou `null` si la règle reste applicable. */
  blockedFor?: (patient: PatientContext) => string | null;
  /**
   * Une durée de traitement CONNUE et inférieure à `minDays` écarte la règle pour les médicaments
   * dont le code ATC commence par l'un de ces préfixes, et pour eux seuls. Une cure courte de
   * corticoïde (5 jours) n'expose pas l'os : le conseil suppose plus de 3 mois.
   *
   * Durée inconnue : la règle reste telle quelle, avec sa question. Le préfixe est le garde-fou de
   * la portée : la durée d'une boîte de biphosphonate (M05B) ou de vitamine D n'est pas celle du
   * traitement, elle ne doit jamais écarter la règle pour ces préfixes.
   */
  durationGate?: { atcPrefixes: string[]; minDays: number };
  /**
   * Pour ces préfixes ATC, seule la forme À AVALER ouvre la règle : une injection unique de corticoïde (Diprostène, infiltration)
   * n'est pas une corticothérapie orale au long cours (fondateur, 23 nov. 2026 : « Pediakid vitamine D3 pour un Diprostène ? »).
   * Forme connue et autre qu'à avaler : la ligne est écartée. Forme inconnue : la règle reste, la question tranche.
   */
  oralOnlyAtcPrefixes?: string[];
  /**
   * Les règles qui se TAISENT pour le médicament qui ouvre celle-ci par son code ATC, et pour lui seul : le conseil écrit pour
   * ce médicament remplace le conseil générique. Après une métopimazine, le pharmacien fondateur veut les huiles essentielles
   * digestives et la réhydratation, pas le substitut salivaire (13 oct. 2026). Un autre médicament de la vente qui ouvre la
   * règle tue la garde (un antidépresseur garde sa sécheresse buccale) ; la garde tient même si ce conseil-ci est écarté pour
   * le patient : elle dit ce qui n'est pas pertinent pour ce médicament, pas ce qui le remplace.
   */
  silences?: string[];
  /**
   * Les vigilances par population (grossesse, allaitement, asthme, épilepsie,
   * enfant) que la règle porte, écrites à partir de ses propres sources. Elles
   * s'affichent sur la carte ; elles ne remplacent pas `blockedFor`, qui reste
   * le seul à écarter le conseil quand le patient est concerné.
   */
  populations?: PopulationVigilanceRule[];
  /** Ajustement de priorité selon le contexte patient (−30 → +30). */
  adjustPriority?: (patient: PatientContext) => number;
};

/**
 * Base de règles de conseil.
 *
 * ⚠️ Ce jeu de règles est un socle de démonstration structuré pour le MVP. Il
 * doit être revu et validé par un pharmacien avant toute utilisation réelle,
 * et idéalement adossé à des recommandations professionnelles référencées.
 * Voir docs/CONFORMITE.md.
 */
/**
 * Nourrisson, jeune enfant ou personne âgée : la réhydratation ne se fait pas
 * avec un complément de confort mais avec un soluté de réhydratation orale.
 * Seuils issus du document « Médicaments et électrolytes » (nourrisson ou
 * jeune enfant ; personne âgée fragile). Un âge inconnu est traité comme un
 * adulte : on ne suppose pas la fragilité, on la constate.
 */
export function isFragileForRehydration(patient: PatientContext): boolean {
  return patient.ageYears !== null && (patient.ageYears < 6 || patient.ageYears >= 75);
}

/** Des comprimés effervescents ou des pastilles d'électrolytes, par leur libellé de stock (« PAST EFF 20 », « PAST EFFV »). */
const EFFERVESCENT_TABLETS = String.raw`(?:efferv|\beffv?\d*\b|\bpast\b|pastill)`;

/**
 * Les gammes d'aromathérapie, par leur nom de gamme : CHOIX ASSUMÉ, et LISTE À MAINTENIR. Un libellé d'export de stock ne dit
 * souvent rien de la composition — « OLISEPTIL GASTRO GELU 15 » (la faute d'un export réel) ne porte aucune mention « huile
 * essentielle », et un produit de parapharmacie n'a pas de composition en base : sans le nom de sa gamme, il n'est pas
 * reconnu. Une gamme absente de cette liste n'est reconnue que si son libellé dit « huiles essentielles » ou « HE ». Le même
 * choix existait déjà pour les gélules respiratoires (core/catalog/product-vocabulary.ts). La règle, elle, ne nomme aucune
 * marque : ni ses étiquettes, ni ses textes au comptoir — le produit proposé est celui du stock de l'officine.
 */
export const AROMATHERAPY_RANGES = String.raw`olio?septil|aromaforce|aromatherap|pranarom|puressentiel|phytosun|arkoessentiel`;

/**
 * Un complexe d'huiles essentielles à visée digestive, par son libellé de stock : une mention d'huiles essentielles ou une gamme
 * d'aromathérapie (`AROMATHERAPY_RANGES`), ET un mot de la sphère digestive. Ni une tisane, ni une boisson digestive, ni une
 * gamme d'huiles essentielles pour les bronches ou la gorge.
 */
export const DIGESTIVE_ESSENTIAL_OIL = String.raw`^(?=.*(?:huiles? essentielles?|\bhe\b|\bhle ess|${AROMATHERAPY_RANGES}))(?=.*(?:gastro|intestin|digest|ventre|transit|ballonn))`;

/**
 * Une chambre d'inhalation, par son nom de fichier de stock : « chambre d'inhalation »,
 * « CHAMB INHAL », « CH/INHAL », ou une marque connue (Aerochamber, Babyhaler, Optichamber,
 * Volumatic). Sert d'ancre aux motifs d'âge : « masque » ou « bébé » ne désignent une chambre
 * que s'ils accompagnent ce mot.
 */
const CHAMBER_NAME = String.raw`(?:\b(?:chamb(?:res?)?|ch)[ /.]*(?:d['’ ]\s?)?inhal|aero ?chamb|opti ?chamb|babyhaler|volumatic|nebuhaler|\bspacer\b)`;

/**
 * Les chambres que l'âge du patient fait préférer : masque et petit volume avant 6 ans, embout ensuite.
 * Un motif préféré lève une exclusion (matching.ts) : de 2 à 5 ans, il refuse donc d'abord la chambre
 * réservée à l'adulte, que `chamberExcludeFor` écarte — sans quoi « AEROCHAMBER masque adulte » serait
 * sauvé par « masque ». La chambre « nourrisson » n'y est pas préférée à la chambre « enfant » : elle
 * reste possible, faute de mieux, mais derrière.
 */
function chamberPreferFor(ageYears: number | null): string[] {
  if (ageYears === null || ageYears >= 6) return [];
  if (ageYears < 2) return [String.raw`babyhaler`, `${CHAMBER_NAME}.*(?:nourr?iss|bebe|baby)`];
  const notBabyOnly = String.raw`^(?!.*(?:adulte|\+ ?(?:6|12) ?ans|nourr?iss|bebe|baby)).*`;
  return [`${notBabyOnly}${CHAMBER_NAME}.*(?:masque|enfant|pediatr)`];
}

/** Les chambres que l'âge écarte : adulte avant 6 ans, nourrisson ensuite, et « enfant » à partir de 12 ans. */
function chamberExcludeFor(ageYears: number | null): string[] {
  if (ageYears === null) return [];
  // Une chambre « enfant/adulte » sert les deux : seule la chambre réservée à l'autre âge est écartée.
  if (ageYears < 6) return [String.raw`^(?!.*(?:enfant|nourr?iss|bebe|baby|pediatr)).*(?:adulte|\+ ?(?:6|12) ?ans)`];
  if (ageYears < 12) return [String.raw`bebe`, String.raw`nourr?iss`, String.raw`babyhaler`];
  return [String.raw`bebe`, String.raw`nourr?iss`, String.raw`babyhaler`, String.raw`^(?!.*adulte).*(?:enfant|pediatr)`];
}

// ---------------------------------------------------------------------------
// Contexte allergique — retour du fondateur, pharmacien, 13 octobre 2026 : après une CÉTIRIZINE 10 mg, le conseil réussi
// est le produit de L'ALLERGIE (collyre anti-allergique, eau de mer « nez allergique », comprimé à sucer pour la gorge),
// pas un gel lubrifiant ni un substitut salivaire remboursé. Tout ce qui suit le reconnaît par les données — substances du
// catalogue national, étiquettes du dictionnaire d'usage, libellés du stock —, jamais par une marque.
// ---------------------------------------------------------------------------

/** Antihistaminiques H1 de l'allergie (cétirizine R06AE07, desloratadine R06AX27…) : pas les phénothiazines antitussives (R06AD). */
const ALLERGY_ANTIHISTAMINES = ["R06AE", "R06AX"];

/**
 * Un produit aux huiles essentielles, par son nom de fichier de stock : la mention (« huiles essentielles », « HE »,
 * « Hle ess »), une plante ou un composé terpénique courant, une gamme d'aromathérapie que le dictionnaire reconnaît déjà
 * (core/catalog/product-vocabulary.ts), ou un nom en « …force » (« AROMAFORCE »). Large exprès : il n'écarte qu'un patient
 * à risque, et à tort il écarte un produit de trop, jamais un de moins. Le nom ne dit pas tout : la fiche produit
 * (« enfant », « grossesse ») et les vigilances déclarées par l'officine écartent aussi (safety.ts, population-vigilance.ts).
 */
export const ESSENTIAL_OIL_NAME = String.raw`(?:huiles? essentielles?|\bhe\b|\bhle ess|essentiel|aroma|eucalypt|ravintsar|niaouli|menthol|camphr|terpen|olioseptil|pranarom|phytosun|force\b)`;

const ESSENTIAL_OIL_SOURCE = "ANSM — huiles essentielles, précautions d'emploi";

/** Les contre-indications des huiles essentielles (règle « confort respiratoire pendant la toux », même source). */
const ESSENTIAL_OIL_POPULATIONS: PopulationVigilanceRule[] = [
  { population: "ASTHMA", level: "CONTRAINDICATION", text: "Huiles essentielles : contre-indiquées en cas d'asthme.", sources: [ESSENTIAL_OIL_SOURCE] },
  { population: "EPILEPSY", level: "CONTRAINDICATION", text: "Huiles essentielles : contre-indiquées en cas d'épilepsie ou d'antécédent de convulsions.", sources: [ESSENTIAL_OIL_SOURCE] },
  { population: "PREGNANCY", level: "CONTRAINDICATION", text: "Huiles essentielles : contre-indiquées pendant la grossesse.", sources: [ESSENTIAL_OIL_SOURCE] },
  { population: "BREASTFEEDING", level: "CONTRAINDICATION", text: "Huiles essentielles : contre-indiquées pendant l'allaitement.", sources: [ESSENTIAL_OIL_SOURCE] },
  { population: "CHILD", level: "CONTRAINDICATION", maxAgeYears: 12, text: "Huiles essentielles : contre-indiquées avant 12 ans.", sources: [ESSENTIAL_OIL_SOURCE] },
];

/**
 * Les mêmes, pour une règle qui propose AUSSI des produits sans huile essentielle (une eau de mer, une pastille au miel) :
 * elles ne s'affichent que sur la référence dont le nom en porte (population-vigilance.ts, `productPattern`).
 */
const ESSENTIAL_OIL_POPULATIONS_BY_NAME: PopulationVigilanceRule[] = ESSENTIAL_OIL_POPULATIONS.map((rule) => ({ ...rule, productPattern: ESSENTIAL_OIL_NAME }));

/**
 * Asthme ou épilepsie déclarés, grossesse, allaitement, moins de 12 ans : un produit aux huiles essentielles ne se propose
 * pas (mêmes situations que la règle de la toux, qui s'efface alors entièrement). Un âge inconnu n'écarte rien : la carte
 * porte alors la vigilance, à valider par le pharmacien.
 */
function essentialOilExcludeFor(patient: PatientContext): string[] {
  const atRisk =
    patient.chronicConditions.some((c) => /asthm|epilep|épilep|convuls/i.test(c)) ||
    patient.isPregnant ||
    patient.isBreastfeeding ||
    (patient.ageYears !== null && patient.ageYears < 12);
  return atRisk ? [ESSENTIAL_OIL_NAME] : [];
}

/** Un médicament ACTIF du nez (corticoïde, antihistaminique, vasoconstricteur) : un traitement, pas un lavage. */
const NASAL_ACTIVE = String.raw`(?:beclomet|mometason|fluticason|budesonid|triamcinolon|cortico|azelastin|olopatadin|cromoglic|levocabastin|oxymetazolin|xylometazolin|naphazolin|tuaminoheptan|phenylephrin|pseudoephedrin|ipratropium|vasoconstric)`;

/** Un nom de collyre (ou de solution pour les yeux). */
const EYE_DROP_WORDS = String.raw`(?:collyre|opht|oculaire|\byeux\b|\boeil\b|unidose)`;
/** Ce qui, dans un nom qui parle des yeux, n'est pas un collyre : un soin du contour, un démaquillant, un produit du nez. */
const NOT_EYE_DROP_WORDS = String.raw`(?:creme|\bcr\b|contour|demaquill|maquill|mascara|lingette|baume|nasal|\bnez\b|rhin|\bnas\b|auricul|oreille)`;

/**
 * Ce qu'un comprimé à sucer pour la gorge ne doit pas être : un antiseptique ou un anesthésique local (médicament « maux de
 * gorge »), reconnu à sa substance, ou à la marque quand une officine le range en parapharmacie sans substance — celles que
 * le dictionnaire d'usage met déjà au rayon gorge (core/catalog/product-vocabulary.ts).
 */
const THROAT_MEDICINE = String.raw`(?:maux de gorge|mal de gorge|lidoca|tetraca|benzoca|ambroxol|amylmetacres|dichlorobenz|cetylpyrid|chlorhex|hexamid|biclotymol|lysozym|flurbiprof|amylase|benzalkon|tyrothricin|strepsils|lysopa|\bdrill\b|hexaspray|colludol|maxilase)`;
/** Les mêmes, telles que le catalogue national les publie (substances en minuscules, accents compris) : lues dans les étiquettes. */
const THROAT_MEDICINE_SUBSTANCES = ["lidocaïne", "tétracaïne", "benzocaïne", "ambroxol", "amylmétacrésol", "dichlorobenzyl", "cétylpyridinium", "chlorhexidine", "hexamidine", "biclotymol", "lysozyme", "flurbiprofène", "amylase", "benzalkonium", "tyrothricine"];
/** Une pastille, une gomme, un comprimé à sucer — et leurs abréviations de fichier de stock (« CPR SUC », « PAST »). */
const LOZENGE_WORDS = String.raw`(?:sucer|\bsuc\b|pastill|\bpast\b|gommes?\b|\bgom\b|\bcpr\b|comprim|tablette)`;
/**
 * Ce qui, dans un nom, dit la GORGE : le dictionnaire range toute « pastille » au rayon gorge, y compris une pastille de
 * fleurs de Bach contre le stress. Un comprimé à sucer ne se propose pour la gorge que si son nom en parle (gorge, miel,
 * adoucissant, apaisant, voix…). La propolis seule n'y suffit pas : des gommes « propolis » ne disent pas la gorge, et un
 * produit de la ruche chez un patient allergique mérite le regard du pharmacien plutôt qu'une proposition d'office.
 */
const THROAT_WORDS = String.raw`(?:gorge|miel|adouc|apais|larynx|pharyn|\bvoix\b|enrou)`;
/** Ce qui porte « miel » sans se mettre en bouche : un savon, un bain, un soin du corps ou des lèvres. */
const THROAT_NOT_FOR_MOUTH = String.raw`(?:\bsav\b|savon|\bbain\b|douche|shampo|creme|\bcr\b|baume|levre|corps|visage|masque|\blait\b)`;

const CORE_ADVICE_RULES: AdviceRule[] = [
  {
    key: "digestive-tolerance-antibiotics",
    namesDrugClass: true,
    // Première série du document de la pharmacienne (7 octobre 2026), ligne 6 : voir conseil-peau-serie-1.ts.
    documentRows: { document: "peau-serie-1", rows: [6] },
    sourceRules: [1, 2],
    benefits: ["Accompagne la flore pendant la cure", "À distance de l'antibiotique", "Cure de la durée du traitement"],
    title: "Tolérance digestive pendant l'antibiothérapie",
    kind: "TOLERANCE",
    version: "1.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    systemicOnly: true,
    needTriggers: ["ANTIBIOTIC_DIGESTIVE_TOLERANCE"],
    category: "PROBIOTIQUES",
    atcPrefixes: ["J01"],
    therapeuticClasses: ["Antibiotique", "Antibactérien"],
    sideEffectTriggers: ["diarrhée", "troubles digestifs"],
    // LA règle prioritaire sous antibiotique (fondateur, 26 oct. 2026) : devant tous les autres conseils, photoprotection de
    // la doxycycline comprise. Seule une campagne de surstock passe avant elle.
    basePriority: 90,
    matchingTags: ["probiotique", "flore intestinale", "tolérance digestive"],
    excludeTags: ["immunodépression"],
    // Les références du fondateur sous antibiotique (26 oct. 2026) : Lactibiane ATB puis Ultra-Levure, avant les autres.
    productPrefer: [String.raw`lactibiane\W*atb`, String.raw`ultra\W*levure`],
    shortReasonTemplate:
      "Antibiothérapie ({drug}) : la flore intestinale peut être perturbée pendant la cure.",
    rationaleTemplate:
      "Une antibiothérapie ({drug}) peut perturber la flore intestinale. Un accompagnement de la tolérance digestive peut être pertinent selon le patient et la durée du traitement.",
    counterScriptTemplate:
      "« {drug} est un antibiotique : il peut perturber la flore intestinale. {product} l'accompagne, à prendre à distance de l'antibiotique. »",
    patientReasonTemplate:
      "Votre antibiotique ({drug}) peut déséquilibrer la flore de votre intestin pendant la cure. {product} l'accompagne, à prendre à distance de l'antibiotique.",
    clinicalContext:
      "À apprécier au cas par cas : durée du traitement, antécédents digestifs, âge, état immunitaire.",
    // « Prise à distance de l'antibiotique » a quitté cette liste : la phrase de
    // comptoir le dit désormais au patient. Le répéter ici l'afficherait trois
    // fois sur la même carte — la précaution produit le mentionne aussi — et au
    // comptoir une information répétée est une information survolée.
    safetyNotes: ["Déconseillé en cas d'immunodépression sévère."],
    blockedFor: (patient) =>
      patient.chronicConditions.some((c) =>
        /immunod|leucémie|greffe|vih/i.test(c),
      )
        ? "Contexte d'immunodépression déclaré : ce conseil relève d'un avis médical."
        : null,
    adjustPriority: (patient) => (patient.ageYears !== null && patient.ageYears > 70 ? 8 : 0),
  },
  {
    key: "gastric-protection-nsaid",
    namesDrugClass: true,
    title: "Confort gastrique sous anti-inflammatoire",
    kind: "TOLERANCE",
    version: "1.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    // Un anti-inflammatoire en gel, crème ou patch (Niflugel, Voltarène Emulgel, Flector) ne passe pas par l'estomac :
    // jamais de conseil gastrique pour lui (fondateur, 10 nov. 2026).
    systemicOnly: true,
    needTriggers: ["GASTRIC_DISCOMFORT"],
    question: "Le patient ressent-il des brûlures ou une gêne à l'estomac ?",
    category: "SOINS",
    atcPrefixes: ["M01A"],
    therapeuticClasses: ["Anti-inflammatoire non stéroïdien", "AINS"],
    sideEffectTriggers: ["gastralgie", "troubles gastriques"],
    basePriority: 64,
    matchingTags: ["confort gastrique", "estomac", "digestion"],
    excludeTags: [],
    shortReasonTemplate:
      "Anti-inflammatoire ({drug}) : l'inconfort gastrique fait souvent arrêter le traitement.",
    rationaleTemplate:
      "{drug} est un anti-inflammatoire ; l'inconfort gastrique est un motif fréquent d'arrêt du traitement. Un rappel des règles de prise, éventuellement accompagné d'un conseil, peut améliorer l'observance.",
    counterScriptTemplate:
      "« {drug} est un anti-inflammatoire : prenez-le au milieu d'un repas, jamais à jeun. En cas de gêne, {product} peut aider au confort, sans remplacer un protecteur prescrit. »",
    confirmedReasonTemplate: "Gêne gastrique confirmée sous anti-inflammatoire.",
    patientReasonTemplate:
      "{drug} est un anti-inflammatoire : il peut irriter l'estomac, surtout à jeun. {product} aide au confort digestif pendant le traitement.",
    clinicalContext:
      "Vérifier l'existence d'une protection gastrique déjà prescrite avant tout conseil complémentaire.",
    safetyNotes: [
      "Ne se substitue jamais à une protection gastrique prescrite.",
      "Antécédent d'ulcère : orienter vers le médecin.",
    ],
    adjustPriority: (patient) => (patient.ageYears !== null && patient.ageYears > 65 ? 10 : 0),
  },
  {
    key: "hydration-dermato-topical",
    namesDrugClass: true,
    benefits: ["Peau moins sèche, moins irritée", "Application quotidienne", "Sans parfum à privilégier"],
    title: "Accompagnement cutané d'un traitement dermatologique",
    kind: "TOLERANCE",
    version: "1.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    needTriggers: ["SKIN_DRYNESS"],
    category: "DERMOCOSMETIQUE",
    atcPrefixes: ["D07", "D05", "D10"],
    // Dermocorticoïdes, rétinoïdes et peroxyde de benzoyle : « Conseil peau — Série 2 » écrit une règle
    // précise, avec sa question, pour chacun (conseil-peau-serie-2.ts) ; les séries 3, 4 et 5 en font autant pour l'acide
    // azélaïque (D10AX), l'érythromycine cutanée (D10AF), le calcipotriol et le calcitriol (D05AX) et l'acitrétine (D05BB).
    // Celle-ci garde le reste.
    excludeAtcPrefixes: ["D07A", "D10AD", "D10AE", "D10AF", "D10AX", "D05AX", "D05BB"],
    therapeuticClasses: ["Dermocorticoïde", "Traitement dermatologique"],
    sideEffectTriggers: ["sécheresse cutanée", "irritation"],
    basePriority: 68,
    matchingTags: ["hydratation", "peau sensible", "émollient", "apaisant"],
    excludeTags: ["parfum"],
    shortReasonTemplate:
      "Traitement dermatologique local ({drug}) : sécheresse cutanée fréquente.",
    rationaleTemplate:
      "Un traitement dermatologique local ({drug}) s'accompagne souvent d'une sécheresse ou d'une sensibilité cutanée. Un soin émollient adapté peut soutenir la tolérance du traitement.",
    counterScriptTemplate:
      "« Ce traitement local ({drug}) assèche souvent la peau. {product} s'applique sur peau propre, à distance du traitement actif, pour limiter l'inconfort. »",
    patientReasonTemplate:
      "Votre traitement pour la peau ({drug}) assèche souvent la zone traitée. {product} l'hydrate et limite les tiraillements.",
    clinicalContext:
      "Privilégier une formule sans parfum sur peau lésée. Application à distance du traitement actif.",
    safetyNotes: ["Ne pas appliquer sur une plaie ouverte sans avis."],
  },
  {
    key: "magnesium-fatigue",
    benefits: ["Compense une absorption réduite", "Contribue à réduire la fatigue", "Forme bien tolérée à privilégier"],
    title: "Fatigue et tension musculaire",
    kind: "COMFORT",
    version: "1.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_OR_SIDE_EFFECT",
    needTriggers: ["FATIGUE_CRAMPS"],
    question: "Le patient se plaint-il de fatigue ou de crampes ?",
    category: "MAGNESIUM",
    atcPrefixes: ["N05B", "N06A"],
    therapeuticClasses: ["Anxiolytique", "Antidépresseur"],
    sideEffectTriggers: ["fatigue", "crampes", "asthénie"],
    basePriority: 48,
    matchingTags: ["magnésium", "fatigue", "crampes", "vitamine b6"],
    excludeTags: [],
    shortReasonTemplate:
      "Fatigue fréquemment rapportée dans le contexte de {drug}.",
    rationaleTemplate:
      "Le contexte du traitement ({drug}) s'accompagne fréquemment d'une fatigue rapportée au comptoir. Un apport en magnésium peut être discuté si l'alimentation est insuffisante.",
    counterScriptTemplate:
      "« Vous ressentez de la fatigue ou des crampes ? {product} apporte du magnésium ; sinon ce n'est pas utile. »",
    confirmedReasonTemplate: "Fatigue ou crampes confirmées dans ce contexte.",
    patientReasonTemplate:
      "Une fatigue ou des crampes sont fréquentes dans ce contexte. {product} apporte du magnésium — utile seulement si vous ressentez ces signes.",
    clinicalContext:
      "Conseil pertinent uniquement si le patient exprime une fatigue ou des crampes. À ne pas proposer systématiquement.",
    safetyNotes: [
      "Contre-indiqué en cas d'insuffisance rénale.",
      "Vérifier l'absence de supplémentation déjà en cours.",
    ],
    blockedFor: (patient) =>
      patient.renalImpairment
        ? "Insuffisance rénale déclarée : un apport en magnésium relève d'un avis médical."
        : null,
  },
  {
    key: "magnesium-ppi-longterm",
    sourceRules: [4, 5, 6, 7],
    title: "Magnésium sous IPP au long cours",
    kind: "TOLERANCE",
    version: "1.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    category: "MAGNESIUM",
    atcPrefixes: ["A02BC"],
    therapeuticClasses: ["Inhibiteur de la pompe à protons"],
    sideEffectTriggers: [],
    // L'hypomagnésémie sous IPP est un effet du long cours : la question
    // écarte la cure courte, où le conseil n'aurait pas de sens.
    question: "Le traitement par IPP dure-t-il depuis plus de trois mois, ou le patient a-t-il des crampes ou une fatigue inhabituelle ?",
    confirmedReasonTemplate: "IPP au long cours ({drug}) : l'absorption du magnésium peut être diminuée, et le patient le ressent.",
    basePriority: 64,
    matchingTags: ["magnésium", "fatigue", "crampes"],
    excludeTags: [],
    benefits: ["Compense une absorption réduite", "Contribue à réduire la fatigue", "Forme bien tolérée à privilégier"],
    shortReasonTemplate:
      "IPP ({drug}) : au long cours, l'absorption intestinale du magnésium peut diminuer.",
    rationaleTemplate:
      "Les inhibiteurs de la pompe à protons ({drug}) peuvent entraîner une diminution de l'absorption intestinale du magnésium, surtout au-delà de trois mois de traitement. Une supplémentation peut être proposée, en particulier en cas de crampes ou de fatigue.",
    counterScriptTemplate:
      "« {drug} pris longtemps peut faire baisser le magnésium. {product} compense cet apport ; à prendre à distance des autres médicaments. »",
    patientReasonTemplate:
      "Votre traitement ({drug}), pris sur la durée, peut réduire l'absorption du magnésium. {product} compense cet apport.",
    clinicalContext:
      "Hypomagnésémie décrite sous IPP prolongé (ANSM, 2011). Un dosage se discute en cas de symptômes persistants ou de traitement associé (diurétique, digoxine).",
    safetyNotes: ["En cas d'insuffisance rénale, l'apport en magnésium relève d'un avis médical."],
    blockedFor: (patient) =>
      patient.renalImpairment ? "Insuffisance rénale déclarée : l'apport en magnésium relève d'un avis médical." : null,
  },
  {
    key: "vitamin-d-elderly",
    sourceRules: [20, 21],
    title: "Statut vitaminique D",
    kind: "COMFORT",
    version: "1.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    category: "VITAMINES",
    // H02 : corticoïdes SYSTÉMIQUES. Un corticoïde inhalé (R03BA) n'expose
    // pas l'os de la même façon et ne doit pas déclencher ce conseil.
    atcPrefixes: ["M05B", "H05", "H02"],
    therapeuticClasses: [
      "Traitement de l'ostéoporose",
      "Corticoïde par voie orale",
      "Corticoïde systémique",
      "Corticothérapie au long cours",
    ],
    sideEffectTriggers: [],
    basePriority: 55,
    matchingTags: ["vitamine d", "os", "calcium"],
    excludeTags: [],
    // Un contexte osseux d'adulte : jamais une référence pour enfant (Pediakid gommes, « enfant », « bébé »…).
    productExclude: [String.raw`pediakid`, String.raw`enfant`, String.raw`\bkids?\b`, String.raw`junior`, String.raw`bebe`, String.raw`bébé`, String.raw`nourr?iss`, String.raw`\bbb\b`],
    // Une cure de corticoïde de moins de 3 mois (le cas ORL le plus courant) n'est pas un contexte
    // osseux. Seul le préfixe H02 est concerné : la durée d'une boîte de biphosphonate (M05B) ou
    // d'hormone parathyroïdienne (H05) n'est pas celle du traitement.
    durationGate: { atcPrefixes: ["H02"], minDays: 90 },
    oralOnlyAtcPrefixes: ["H02"],
    shortReasonTemplate:
      "Contexte osseux ({drug}) : le statut en vitamine D mérite d'être évoqué.",
    rationaleTemplate:
      "Le traitement ({drug}) s'inscrit dans un contexte osseux. Le statut en vitamine D mérite d'être évoqué avec le patient.",
    counterScriptTemplate:
      "« Votre traitement ({drug}) concerne la santé osseuse. Votre vitamine D a-t-elle été contrôlée récemment ? {product} est à évoquer avec votre médecin. »",
    patientReasonTemplate:
      "Votre traitement concerne la santé de vos os. {product} apporte de la vitamine D, à évoquer avec votre médecin.",
    clinicalContext:
      "Contexte osseux : le statut en vitamine D mérite d'être évoqué avec le patient.",
    safetyNotes: [],
    adjustPriority: (patient) =>
      patient.ageYears !== null && patient.ageYears >= 65 ? 12 : -8,
  },
  {
    key: "dry-mouth-hygiene",
    title: "Sécheresse buccale",
    kind: "COMFORT",
    // 1.1 (13 oct. 2026) : repli de « antihistamine-dry-throat ». Textes et déclencheurs inchangés ; le comportement change,
    // d'où la version, pour relecture par la pharmacienne.
    // 1.2 (10 déc. 2026, fondateur : « je ne veux pas voir du Dentex nulle part ») : elle proposait un dentifrice (DENTEX) sous
    // ébastine, Fervex Rhume, olanzapine… — l'étiquette « hygiène bucco-dentaire » faisait passer n'importe quel produit de la
    // bouche pour un substitut salivaire. Seuls les vrais produits « bouche sèche / salive » restent, jamais un dentifrice ; et
    // la nouvelle version sort la règle des comptoirs tant qu'Adam ou Donna ne l'ont pas revalidée dans Console → Conseils.
    version: "1.2",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_OR_SIDE_EFFECT",
    needTriggers: ["DRY_MOUTH"],
    question: "Le patient a-t-il la bouche sèche depuis le début du traitement ?",
    // Sous antihistaminique de l'allergie (R06AE, R06AX) SEUL, le comprimé à sucer pour la gorge
    // (« antihistamine-dry-throat ») passe devant le substitut salivaire : celui-ci ne revient que si l'officine n'en a pas
    // (retour du fondateur, 13 oct. 2026). Un antidépresseur, un neuroleptique ou un antihistaminique anticholinergique
    // (R06AA, R06AB, R06AD) sur la même vente garde le substitut salivaire : le repli ne s'efface que si TOUTES les lignes qui
    // l'ont ouvert ont aussi ouvert la règle de la gorge (pipeline, étape 7).
    fallbackFor: ["antihistamine-dry-throat"],
    category: "HYGIENE",
    atcPrefixes: ["N06A", "R06A", "N05A"],
    therapeuticClasses: ["Antihistaminique", "Antidépresseur", "Neuroleptique"],
    sideEffectTriggers: ["sécheresse buccale", "bouche sèche"],
    basePriority: 44,
    matchingTags: ["bouche sèche", "salive"],
    excludeTags: [],
    productExclude: ["dentifrice", "dentex", "brosse", "fil dentaire"],
    shortReasonTemplate:
      "Sécheresse buccale : effet fréquent de {drug}.",
    rationaleTemplate:
      "La sécheresse buccale figure parmi les effets fréquents de {drug}. Un conseil d'hygiène bucco-dentaire adapté peut améliorer le confort quotidien.",
    counterScriptTemplate:
      "« Vous avez la bouche sèche depuis le début du traitement ? C'est fréquent. {product} aide au confort, en complément du brossage. »",
    confirmedReasonTemplate: "Bouche sèche confirmée sous ce traitement.",
    patientReasonTemplate:
      "{drug} donne souvent la bouche sèche. {product} aide à retrouver du confort au quotidien.",
    clinicalContext: "Conseil de confort ; à évoquer si le patient rapporte la gêne.",
    safetyNotes: [],
  },
  {
    key: "iron-absorption-support",
    title: "Tolérance d'une supplémentation martiale",
    kind: "TOLERANCE",
    version: "1.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    // Pas de `needTriggers: ["CONSTIPATION"]` : ce besoin est aussi dérivé des opioïdes (N02A) et
    // des antispasmodiques (A03), et la règle leur disait « le fer ralentit le transit » : une
    // fausse raison, et le même laxatif proposé deux fois avec « opioid-transit ». Le fer (B03A)
    // suffit à la déclencher ; la constipation d'un opioïde reste servie par « opioid-transit ».
    category: "NUTRITION",
    atcPrefixes: ["B03A"],
    therapeuticClasses: ["Supplémentation en fer"],
    sideEffectTriggers: ["constipation", "troubles digestifs"],
    basePriority: 58,
    matchingTags: ["transit", "fibres", "confort digestif"],
    excludeTags: [],
    shortReasonTemplate:
      "Supplémentation martiale ({drug}) : absorption et tolérance digestive à surveiller.",
    rationaleTemplate:
      "Une supplémentation martiale ({drug}) entraîne fréquemment une constipation. Un accompagnement du transit peut favoriser l'observance.",
    counterScriptTemplate:
      "« Le fer ({drug}) ralentit souvent le transit. Prenez-le à distance du thé et du café, qui gênent son absorption. Si le transit devient difficile, {product} peut vous accompagner. »",
    patientReasonTemplate:
      "Le fer ({drug}) ralentit souvent le transit. {product} l'accompagne ; pensez à prendre le fer à distance du thé et du café.",
    clinicalContext:
      "Rappeler la prise à distance du thé et du café, qui réduisent l'absorption du fer.",
    safetyNotes: ["Orienter vers le médecin en cas de douleurs abdominales."],
  },
  {
    key: "sun-photosensitivity",
    benefits: ["Prévient la réaction au soleil", "Indice 50+ à privilégier", "À renouveler toutes les 2 heures"],
    title: "Photosensibilisation",
    kind: "SAFETY",
    version: "1.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_OR_SIDE_EFFECT",
    needTriggers: ["PHOTOSENSITIVITY"],
    category: "DERMOCOSMETIQUE",
    atcPrefixes: ["J01A", "C03", "L01"],
    // La doxycycline a sa règle (question sur l'exposition, produit pour peau à tendance acnéique) :
    // « Conseil peau — Série 2 ». Le fluorouracile cutané a la sienne (Série 5, avec sa question sur la peau érodée).
    // Les autres cyclines et les diurétiques restent ici.
    excludeAtcPrefixes: ["J01AA02", "L01BC02"],
    therapeuticClasses: ["Cycline", "Diurétique"],
    sideEffectTriggers: ["photosensibilisation", "photosensibilité"],
    basePriority: 88,
    matchingTags: ["protection solaire", "spf", "photoprotection"],
    excludeTags: [],
    shortReasonTemplate:
      "{drug} photosensibilise : l'exposition au soleil demande une précaution.",
    rationaleTemplate:
      "{drug} est associé à un risque de photosensibilisation. Une protection solaire est un conseil de sécurité, pas un simple conseil de confort.",
    counterScriptTemplate:
      "« Attention : pendant tout le traitement, {drug} rend la peau plus sensible au soleil. Évitez l'exposition directe et couvrez les zones découvertes — {product} est une protection adaptée. »",
    patientReasonTemplate:
      "Pendant tout le traitement, {drug} rend votre peau plus sensible au soleil. {product} protège les zones exposées.",
    clinicalContext:
      "Conseil prioritaire en période ensoleillée et pour toute exposition professionnelle.",
    safetyNotes: ["Rappeler d'éviter l'exposition directe pendant le traitement."],
  },
  // ---------------------------------------------------------------------------
  // Règles déclenchées par un BESOIN compris (contexte thérapeutique), pas par
  // une classe. Elles n'ont ni ATC ni classe : seule la compréhension du
  // traitement peut les activer, et chacune pose sa question au patient avant
  // de proposer quoi que ce soit.
  // ---------------------------------------------------------------------------
  {
    key: "nasal-hygiene-orl",
    // « Sans principe actif » a quitté les bénéfices (1.1) : un spray aux huiles essentielles, que la règle préfère quand
    // le nez est bouché, en contient.
    benefits: ["Lave et dégage le nez", "Compatible avec le traitement"],
    title: "Hygiène nasale en contexte ORL",
    kind: "COMFORT",
    // 1.1 (13 oct. 2026) : la référence « allergie » d'abord sous antihistaminique, les médicaments actifs du nez écartés,
    // les huiles essentielles écartées pour un patient à risque et signalées sinon.
    version: "1.1",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    needTriggers: ["NASAL_CONGESTION"],
    question: "Le patient a-t-il aussi le nez bouché ou qui coule ?",
    category: "SOINS",
    atcPrefixes: ["R06AE", "R06AX"],
    therapeuticClasses: [],
    sideEffectTriggers: [],
    basePriority: 62,
    matchingTags: ["nez", "nasal", "lavage", "eau de mer", "orl", "spray nasal"],
    // « Lavage » est un mot partagé : un collyre ou un produit auriculaire ne
    // lave pas le nez. Écartés par leur nom.
    // Nez bouché confirmé : l'eau de mer hypertonique décongestionne, l'isotonique lave. Un motif préféré lève une
    // exclusion (matching.ts) : chacun refuse d'abord un médicament actif du nez.
    productPrefer: [String.raw`hypertoni`, String.raw`decongestion`, String.raw`décongestion`, String.raw`actirub`, String.raw`aromaforce`, String.raw`\bforce\b`, String.raw`rhume`].map(
      (pattern) => String.raw`^(?!.*(?:${NASAL_ACTIVE}|${LOZENGE_WORDS})).*${pattern}`,
    ),
    // Sous antihistaminique, le nez est celui de l'allergie : l'eau de mer « nez allergique », le spray « rhinite
    // allergique » passent devant l'eau de mer générique et le produit du rhume. Reconnus à leur libellé, quelle que soit
    // la marque ; sans eux en rayon, l'ordre de la règle reste.
    contextPrefer: [{ atcPrefixes: ALLERGY_ANTIHISTAMINES, productPrefer: [String.raw`^(?!.*(?:${NASAL_ACTIVE}|${LOZENGE_WORDS})).*allerg`] }],
    // Un corticoïde, un antihistaminique ou un vasoconstricteur nasal est un traitement, pas un lavage : la phrase de la
    // règle (« lave le nez ») serait fausse, et le vasoconstricteur relève d'un autre conseil. Une pastille non plus (le
    // dictionnaire lui donne « orl ») : sans quoi « AROMAFORCE pastilles », sauvée par « aromaforce », passait pour un lavage.
    productExclude: [String.raw`collyre`, String.raw`oculaire`, String.raw`ophtalm`, String.raw`\byeux\b`, String.raw`larmes`, String.raw`auriculaire`, String.raw`oreille`, NASAL_ACTIVE, LOZENGE_WORDS],
    // Les huiles essentielles (un spray « rhume » ou « allergie » en contient souvent) : écartées pour un patient à risque,
    // signalées sur la carte quand on ne sait pas.
    productExcludeFor: essentialOilExcludeFor,
    populations: ESSENTIAL_OIL_POPULATIONS_BY_NAME,
    // Un flacon de sérum physiologique ne se lave pas le nez tout seul : il
    // faut une seringue ou une poire de lavage. Le spray et la dosette, eux,
    // se suffisent.
    companion: {
      when: String.raw`(bouteille|flacon|(250|500|1000) ?ml)(?!.*(spray|pulv|dosette|unidose))`,
      // Par ordre de préférence : le dispositif nasal dédié d'abord, une
      // seringue sans aiguille ensuite. Jamais une seringue montée, à insuline
      // ou intramusculaire.
      productPatterns: [String.raw`seringue nasale`, String.raw`lavage (nasal|de nez)`, String.raw`poire (nasale|de lavage|a lavement)`, String.raw`rhino ?horn`, String.raw`irrigat`, String.raw`nasal ?kit`, String.raw`seringues? .*sans aig`],
      productExclude: [String.raw`\bim\b`, String.raw`montee`, String.raw`aig(uille)? (verte|orange|noire|bleue)`, String.raw`insuline`, String.raw`madeleine`, String.raw`effil`, String.raw`nutrisens`],
      label: "Seringue ou dispositif de lavage nasal",
      reason: "Pour administrer le sérum physiologique dans le nez et le laver correctement.",
    },
    excludeTags: [],
    shortReasonTemplate:
      "Contexte ORL ({drug}) : une gêne nasale est fréquente et l'ordonnance ne prévoit rien pour le nez.",
    rationaleTemplate:
      "Le traitement ({drug}) s'inscrit dans un contexte ORL ou respiratoire probable. Si le patient signale un nez bouché ou qui coule, un lavage nasal peut compléter la prise en charge.",
    counterScriptTemplate:
      "« Vous avez aussi le nez bouché ? {product} lave le nez et aide à le dégager, en complément de votre traitement. »",
    confirmedReasonTemplate: "Gêne nasale confirmée dans ce contexte ORL.",
    patientReasonTemplate:
      "Dans ce contexte ORL, vous signalez une gêne nasale. {product} lave le nez et aide à dégager les voies nasales, en complément de votre traitement.",
    clinicalContext:
      "À proposer uniquement si le patient confirme la gêne. Préférer une solution isotonique ; un vasoconstricteur relève d'un autre conseil.",
    safetyNotes: [
      "Ne remplace aucun traitement prescrit.",
      "Gêne persistante au-delà d'une semaine : orienter vers le médecin.",
    ],
  },
  {
    key: "sore-throat-orl",
    title: "Gorge irritée en contexte ORL",
    kind: "COMFORT",
    version: "1.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    needTriggers: ["SORE_THROAT"],
    question: "Le patient a-t-il la gorge irritée ou douloureuse ?",
    category: "SOINS",
    atcPrefixes: [],
    therapeuticClasses: [],
    sideEffectTriggers: [],
    basePriority: 58,
    matchingTags: ["gorge", "irritation", "orl", "pastilles", "miel"],
    excludeTags: [],
    shortReasonTemplate:
      "Contexte ORL ({drug}) : l'irritation de la gorge est fréquente et non prise en charge par l'ordonnance.",
    rationaleTemplate:
      "Le traitement ({drug}) s'inscrit dans un contexte ORL probable. Si le patient signale une gorge irritée, un soin local peut apaiser entre les prises.",
    counterScriptTemplate:
      "« Votre gorge est irritée ? {product} l'apaise entre les prises, sans remplacer votre traitement. »",
    confirmedReasonTemplate: "Gorge irritée confirmée dans ce contexte ORL.",
    patientReasonTemplate:
      "Vous signalez une gorge irritée dans ce contexte ORL. {product} apaise localement, en complément de votre traitement.",
    clinicalContext:
      "À proposer uniquement si le patient confirme la gêne. Douleur intense ou difficulté à avaler : orienter vers le médecin.",
    safetyNotes: ["Pastilles à éviter avant 6 ans (risque de fausse route)."],
    populations: [{ population: "CHILD", level: "CAUTION", maxAgeYears: 6, text: "Pastilles à éviter avant 6 ans (risque de fausse route).", sources: ["Règle de conseil PharmaBoost (gorge)"] }],
    // La règle dit « pastilles à éviter avant 6 ans » : elle ne les propose donc plus à cet âge.
    // Spray, miel ou sirop restent possibles ; un âge inconnu n'écarte rien.
    productExcludeFor: (patient) => (patient.ageYears !== null && patient.ageYears < 6 ? [String.raw`pastille`, String.raw`gomme`, String.raw`a sucer`] : []),
  },
  {
    // Retour du fondateur, 13 octobre 2026 : après une cétirizine, la bouche et la gorge se conseillent avec un comprimé à
    // sucer adoucissant (non remboursé), pas un substitut salivaire remboursé. « dry-mouth-hygiene » devient le repli de
    // cette règle : il revient si l'officine n'a rien pour la gorge.
    key: "antihistamine-dry-throat",
    benefits: ["Adoucit la gorge", "En complément du traitement"],
    title: "Bouche ou gorge sèche sous antihistaminique",
    kind: "COMFORT",
    version: "1.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    question: "Le patient a-t-il la bouche ou la gorge sèche, ou la gorge qui gratte ?",
    // Dans un contexte ORL (antibiotique, antitussif), la règle de la gorge irritée s'en charge déjà : une seule carte.
    fallbackFor: ["sore-throat-orl"],
    category: "SOINS",
    atcPrefixes: ALLERGY_ANTIHISTAMINES,
    therapeuticClasses: [],
    sideEffectTriggers: [],
    basePriority: 46,
    // Sans « pastilles » : le dictionnaire la donne à toute pastille, pas à un « CPR A SUCER MIEL » — l'étiquette
    // départagerait sur la façon dont le fichier abrège, pas sur le produit. La forme se lit au nom (`productPrefer`).
    matchingTags: ["gorge", "irritation", "miel"],
    // Un sirop ou une gélule ne se suce pas ; la toux a sa règle ; un antiseptique ou un anesthésique local (médicament
    // « maux de gorge ») n'adoucit pas une gorge sèche — écarté par son nom et, pour une boîte du catalogue national, par sa
    // substance (`excludeTags`). Un nom qui ne dit rien de la gorge (une pastille contre le stress) est écarté aussi.
    productExclude: [String.raw`sirop`, String.raw`toux`, String.raw`gelu`, String.raw`\bgel\b`, String.raw`\bcaps?\b`, String.raw`nasal`, THROAT_MEDICINE, String.raw`^(?:(?!${THROAT_WORDS}).)*$`, THROAT_NOT_FOR_MOUTH],
    excludeTags: THROAT_MEDICINE_SUBSTANCES,
    // Le comprimé à sucer, la pastille, la gomme d'abord. Gardé : un motif préféré lève une exclusion (matching.ts).
    productPrefer: [String.raw`^(?=.*${THROAT_WORDS})(?!.*(?:${THROAT_MEDICINE}|${THROAT_NOT_FOR_MOUTH}|sirop|toux|gelu|\bgel\b|\bcaps?\b|nasal)).*${LOZENGE_WORDS}`],
    shortReasonTemplate: "Antihistaminique ({drug}) : une bouche ou une gorge sèche peut survenir.",
    rationaleTemplate:
      "Sous antihistaminique ({drug}), une sécheresse de la bouche est décrite (fréquente sous cétirizine d'après son RCP). Si le patient signale une bouche ou une gorge sèche, ou une gorge qui gratte, un comprimé à sucer adoucissant peut apporter du confort, en complément du traitement.",
    counterScriptTemplate:
      "« Vous avez la bouche ou la gorge sèche, ou la gorge qui gratte ? Cela peut arriver avec {drug}. {product} adoucit la gorge, en complément de votre traitement. »",
    confirmedReasonTemplate: "Bouche ou gorge sèche confirmée sous {drug}.",
    patientReasonTemplate:
      "{drug} peut donner la bouche ou la gorge sèche. {product} adoucit la gorge, en complément de votre traitement.",
    clinicalContext:
      "RCP CETIRIZINE BIOGARAN 10 mg, comprimé pelliculé sécable — Base de données publique des médicaments (ANSM), CIS 61665908, mis à jour le 10/11/2022, rubrique 4.8 : « sécheresse de la bouche » fréquente (2,09 % sous cétirizine contre 0,82 % sous placebo) ; « pharyngite (maux de gorge) » fréquente, à un taux proche du placebo (1,29 % contre 1,34 %). Le choix d'un comprimé à sucer adoucissant non remboursé plutôt que d'un substitut salivaire vient du pharmacien fondateur (13 octobre 2026). Douleur intense ou difficulté à avaler : orienter vers le médecin.",
    safetyNotes: ["Pastilles à éviter avant 6 ans (risque de fausse route).", "Douleur intense ou difficulté à avaler : orienter vers le médecin."],
    populations: ESSENTIAL_OIL_POPULATIONS_BY_NAME,
    // Les huiles essentielles, écartées pour un patient à risque ; un âge inconnu n'écarte rien, la carte porte la vigilance.
    productExcludeFor: essentialOilExcludeFor,
    // Avant 12 ans, la règle s'efface. Ce qu'elle propose se suce (pastille, bonbon au miel), et l'âge minimal d'un comprimé
    // à sucer est écrit sur sa boîte, jamais dans un fichier de stock (fiche produit sans contre-indication après un
    // import) : souvent « dès 12 ans » pour les comprimés à sucer adoucissants. Choix PRUDENT, sans source réglementaire, en
    // attendant la validation de la pharmacienne. Le substitut salivaire, son repli, reste proposé. Un âge inconnu n'écarte rien.
    blockedFor: (patient) =>
      patient.ageYears !== null && patient.ageYears < 12
        ? "Avant 12 ans : pas de comprimé à sucer proposé d'office (l'âge minimal du produit n'est pas connu du stock) — le substitut salivaire reste proposé."
        : null,
  },
  {
    key: "cough-throat-comfort",
    title: "Toux irritante",
    kind: "COMFORT",
    version: "1.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    needTriggers: ["COUGH_COMFORT"],
    question: "La toux irrite-t-elle la gorge du patient ?",
    category: "SOINS",
    atcPrefixes: [],
    therapeuticClasses: [],
    sideEffectTriggers: [],
    basePriority: 50,
    matchingTags: ["toux", "gorge", "miel", "irritation"],
    excludeTags: [],
    shortReasonTemplate:
      "Toux plausible dans ce contexte ({drug}), sans traitement de la toux sur l'ordonnance.",
    rationaleTemplate:
      "Le contexte du traitement ({drug}) rend une toux plausible, et l'ordonnance ne la prend pas en charge. Un soin adoucissant peut être discuté si le patient la ressent.",
    counterScriptTemplate:
      "« La toux vous irrite la gorge ? {product} l'adoucit. Si elle dure plus d'une semaine, revoyez votre médecin. »",
    confirmedReasonTemplate: "Toux irritante confirmée, non traitée par l'ordonnance.",
    patientReasonTemplate:
      "La toux irrite votre gorge. {product} l'adoucit ; une toux qui dure doit être signalée à votre médecin.",
    clinicalContext:
      "Ne jamais proposer si un antitussif figure déjà sur l'ordonnance. Toux grasse : ne pas bloquer l'expectoration.",
    safetyNotes: ["Aucun sirop antitussif avant 2 ans sans avis médical."],
    populations: [{ population: "CHILD", level: "PHARMACIST_VALIDATION", maxAgeYears: 2, text: "Aucun sirop antitussif avant 2 ans sans avis médical.", sources: ["Règle de conseil PharmaBoost (toux)"] }],
  },
  {
    key: "fever-thermometer",
    title: "Surveillance de la température",
    kind: "COMFORT",
    version: "1.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    needTriggers: ["FEVER_MONITORING"],
    question: "La température doit-elle être surveillée à la maison ?",
    category: "DISPOSITIFS_MEDICAUX",
    atcPrefixes: [],
    therapeuticClasses: [],
    sideEffectTriggers: [],
    basePriority: 46,
    matchingTags: ["thermomètre", "fièvre", "mesure"],
    excludeTags: [],
    shortReasonTemplate:
      "Contexte infectieux ({drug}) : la température se surveille à domicile.",
    rationaleTemplate:
      "Le traitement ({drug}) s'inscrit dans un contexte infectieux ou fébrile. Si le foyer n'est pas équipé, un thermomètre permet de suivre l'évolution et de savoir quand rappeler le médecin.",
    counterScriptTemplate:
      "« Pour suivre la température à la maison pendant le traitement, {product} permet de la mesurer simplement. »",
    confirmedReasonTemplate: "Surveillance de la température souhaitée à domicile.",
    patientReasonTemplate:
      "Pendant votre traitement, surveillez votre température. {product} permet de la mesurer à la maison.",
    clinicalContext: "Utile surtout pour un enfant, une personne âgée ou fragile.",
    safetyNotes: ["Fièvre au-delà de 3 jours ou supérieure à 39 °C : contacter le médecin."],
  },
  {
    key: "rehydration-digestive",
    title: "Réhydratation",
    kind: "TOLERANCE",
    // 1.2 — consigne du pharmacien fondateur, 13 octobre 2026 : sous métopimazine, la réhydratation se conseille en comprimés
    // effervescents (`contextPrefer`) ; le nourrisson, le jeune enfant et la personne âgée gardent le vrai soluté, et un
    // comprimé effervescent ou une pastille d'électrolytes leur est écarté quelle que soit sa marque. Textes inchangés.
    version: "1.2",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    needTriggers: ["REHYDRATION"],
    // Le principe du document « Médicaments et électrolytes » : les
    // électrolytes se proposent devant des pertes RÉELLES, jamais sur le seul
    // traitement. La question est donc posée même pour un antidiarrhéique.
    question: "Le patient a-t-il réellement une diarrhée ou des vomissements en cours — et, sous antidiarrhéique, sans fièvre ni sang dans les selles ?",
    category: "NUTRITION",
    // Antidiarrhéiques (racécadotril, lopéramide, diosmectite, S. boulardii,
    // charbon), puis les traitements qui provoquent parfois diarrhée ou
    // vomissements : agonistes du GLP-1, metformine et ses associations,
    // amoxicilline-acide clavulanique, azithromycine. Clindamycine et colchicine
    // sont exclues : leurs troubles digestifs appellent un avis médical (vigilances dédiées).
    // Les LAXATIFS (bisacodyl, séné, lactulose) ne déclenchent PLUS ce conseil : on les vend pour une
    // constipation, et proposer un soluté de réhydratation à ce client n'a aucun sens au comptoir
    // (retour de la pharmacienne, octobre 2026). Une diarrhée par excès de laxatif se signale à l'oral,
    // elle ne se présume pas sur le seul produit.
    atcPrefixes: ["A07XA", "A07DA", "A07BC", "A07FA", "A07BA", "A10BJ", "A10BA02", "A10BD", "J01CR02", "J01FA10"],
    therapeuticClasses: ["Antidiarrhéique", "Ralentisseur du transit", "Adsorbant intestinal"],
    sideEffectTriggers: [],
    basePriority: 64,
    matchingTags: ["réhydratation", "diarrhée", "sels minéraux"],
    excludeTags: [],
    // Nourrisson, jeune enfant, personne âgée : un véritable soluté de
    // réhydratation orale (Adiaril, Fanolyte, Viatol), pas un complément de
    // confort comme Hydratis ou Hydrafizz.
    productPreferFor: (patient) => (isFragileForRehydration(patient) ? ["adiaril", "fanolyte", "viatol", "solute de rehydratation", "solution de rehydratation", "\\bsro\\b"] : []),
    productExcludeFor: (patient) => (isFragileForRehydration(patient) ? ["hydratis", "hydrafizz", "pastille", EFFERVESCENT_TABLETS] : []),
    // Sous métopimazine (nausées, vomissements), l'adulte reçoit des comprimés effervescents d'électrolytes plutôt qu'un soluté en
    // sachets : consigne du pharmacien fondateur (13 oct. 2026). Sans elle, l'étiquette « diarrhée » du soluté le rendait plus
    // pertinent d'un cran, et la marge ne départageait jamais (tiebreak.ts) ; entre comprimés équivalents, elle départage.
    contextPrefer: [{ atcPrefixes: ["A04AD05"], productPrefer: [EFFERVESCENT_TABLETS] }],
    benefits: ["Compense l'eau et les sels perdus", "Dès les premières selles liquides", "À distance des autres produits oraux"],
    shortReasonTemplate:
      "Diarrhée ou vomissements plausibles dans ce contexte ({drug}) : la réhydratation compte.",
    rationaleTemplate:
      "Le contexte du traitement ({drug}) rend une diarrhée ou des vomissements plausibles. Compenser les pertes en eau et en sels minéraux est le premier geste : l'antidiarrhéique ne remplace jamais la réhydratation. Chez le nourrisson, l'enfant et la personne âgée fragile, ou en cas de pertes importantes, c'est un véritable soluté de réhydratation orale qu'il faut, pas un complément de confort.",
    counterScriptTemplate:
      "« En cas de diarrhée ou de vomissements, {product} compense les pertes en eau et en sels. Prenez-le à distance des autres produits (2 heures après une argile ou du charbon). Au-delà de 48 heures, avec de la fièvre ou du sang, consultez. »",
    confirmedReasonTemplate: "Diarrhée ou vomissements confirmés : la réhydratation compte.",
    patientReasonTemplate:
      "En cas de diarrhée ou de vomissements, {product} compense les pertes en eau et en sels minéraux.",
    clinicalContext:
      "Adulte sans facteur de risque : électrolytes possibles. Sous lopéramide, vérifier l'absence de fièvre, de sang dans les selles ou de diarrhée infectieuse suspectée. Diosmectite ou charbon : espacer les autres produits oraux d'au moins 2 heures. Sous antidiabétique : vérifier la glycémie et la présence de sucres dans le produit. Nourrisson, personne âgée, diarrhée avec fièvre ou sang, pertes importantes : orienter rapidement vers le médecin.",
    safetyNotes: [
      "Diarrhée persistante au-delà de 48 heures, fièvre ou sang dans les selles : consulter.",
      "Sous antidiabétique : vérifier la glycémie et la présence de sucres dans le produit d'électrolytes.",
      "Diosmectite ou charbon activé : prendre les électrolytes à distance (au moins 2 heures).",
    ],
    adjustPriority: (patient) => (isFragileForRehydration(patient) ? 10 : 0),
  },
  {
    // Retour du fondateur, 13 octobre 2026 : sous antihistaminique, le collyre de l'ALLERGIE d'abord ; le lavage ou le
    // lubrifiant (« eye-irritation-allergy ») n'est que son repli. Une règle à part, parce que ce n'est pas le même produit :
    // un médicament avec ses propres faits (RCP), que la phrase du lavage (« sans principe actif ») rendrait faux.
    key: "eye-allergy-antiallergic-drops",
    benefits: ["Contre l'allergie des yeux", "En complément du comprimé", "Unidoses à privilégier"],
    title: "Collyre anti-allergique en contexte allergique",
    kind: "COMFORT",
    version: "1.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    // Pas de `needTriggers` : l'antihistaminique de l'ordonnance (son code ATC) ouvre seul la règle. Une demande spontanée
    // au comptoir (core/counter/request.ts) n'a pas de médicament : elle garde le lavage, sans médicament proposé d'office.
    question: "Les yeux du patient piquent-ils ou pleurent-ils ?",
    category: "SOINS",
    atcPrefixes: ALLERGY_ANTIHISTAMINES,
    therapeuticClasses: [],
    sideEffectTriggers: [],
    // Devant le lavage (52) : à la même question, la même carte, avec le collyre de l'allergie.
    basePriority: 54,
    // « anti-allergique » : l'étiquette que le dictionnaire d'usage donne au collyre par sa SUBSTANCE (lévocabastine,
    // cromoglicate…, catalogue national) ou par son libellé (« collyre » et « allerg… ») — jamais à un lubrifiant. Un gel ou
    // des larmes n'ont aucune de ces deux étiquettes : ils ne passent pas le seuil de pertinence de cette règle.
    matchingTags: ["anti-allergique", "allergie"],
    // Seul un collyre se propose sous la phrase « collyre contre l'allergie des yeux » : un nom qui ne parle pas des yeux,
    // ou qui parle d'un soin du contour, d'un démaquillant ou du nez, est écarté.
    productExclude: [String.raw`^(?:(?!${EYE_DROP_WORDS}).)*$`, NOT_EYE_DROP_WORDS],
    // L'unidose sans conservateur d'abord. Gardée : un motif préféré lève une exclusion (matching.ts).
    productPrefer: [String.raw`^(?=.*${EYE_DROP_WORDS})(?!.*${NOT_EYE_DROP_WORDS}).*(?:unidose|sans conservateur)`],
    excludeTags: [],
    // Un collyre anti-allergique (S01GX : cromoglicate, lévocabastine, olopatadine, kétotifène…) déjà sur la vente : pas
    // un second. Le lavage, son repli, reste proposé.
    blockedWhenSaleHas: { atcPrefixes: ["S01GX"], reason: "Un collyre anti-allergique est déjà sur la vente : pas de second collyre anti-allergique — le lavage oculaire reste proposé." },
    // Un collyre sur liste (azélastine, olopatadine, kétotifène en collyre…) rangé parmi les produits de l'officine n'a pas
    // ses conditions de délivrance lues : seule une boîte du catalogue national, vérifiée, est proposée.
    verifiedMedicinesOnly: true,
    shortReasonTemplate: "Contexte allergique ({drug}) : une irritation des yeux est fréquente, et rien ne la soulage localement.",
    rationaleTemplate:
      "Le traitement ({drug}) s'inscrit dans un contexte allergique. Si le patient signale des yeux qui piquent ou pleurent, un collyre anti-allergique sans ordonnance (lévocabastine, cromoglicate) est indiqué dans la conjonctivite allergique, en complément du comprimé. Sans collyre anti-allergique en rayon, le lavage oculaire reste proposé.",
    counterScriptTemplate:
      "« Vos yeux piquent ou pleurent ? {product} est un collyre contre l'allergie des yeux, en complément de votre traitement. Si la gêne persiste, parlez-en à votre médecin. »",
    confirmedReasonTemplate: "Yeux qui piquent ou pleurent confirmés dans ce contexte allergique.",
    patientReasonTemplate:
      "Avec l'allergie, les yeux piquent ou pleurent souvent. {product} est un collyre contre l'allergie des yeux, en complément de votre traitement ({drug}).",
    clinicalContext:
      "RCP ALLERGIFLASH 0,05 %, collyre en récipient unidose (lévocabastine) — Base de données publique des médicaments (ANSM), CIS 69456091, mis à jour le 17/02/2023 : « Conjonctivites allergiques » ; « Adulte et enfant âgé d'au moins 6 ans » ; « Le traitement ne devra pas être prolongé au-delà de 5 jours sans avis médical » ; « Le port des lentilles de contact est déconseillé pendant le traitement » ; allaitement : « l'utilisation de la lévocabastine n'est pas recommandée » ; « Médicament non soumis à prescription médicale ». RCP CROMABAK 20 mg/ml, collyre (cromoglicate de sodium) — BDPM, CIS 67898381, mis à jour le 19/03/2024 : « Traitement symptomatique de la conjonctivite allergique » ; « Chez l'enfant, un avis médical est nécessaire » ; utilisable pendant la grossesse et l'allaitement. Le choix du collyre anti-allergique avant le lavage vient du pharmacien fondateur (13 octobre 2026). Œil rouge et douloureux, baisse de vision : orienter vers le médecin.",
    safetyNotes: [
      "Lentilles de contact : port déconseillé sous lévocabastine ; sous cromoglicate, avis médical chez l'allergique (RCP).",
      "Lévocabastine : pas plus de 5 jours sans avis médical (RCP).",
      "Œil rouge et douloureux, baisse de vision : orienter vers le médecin.",
    ],
    populations: [
      { population: "BREASTFEEDING", level: "CAUTION", text: "Lévocabastine : non recommandée pendant l'allaitement ; le cromoglicate peut être utilisé (RCP).", sources: ["RCP Allergiflash 0,05 % (BDPM, CIS 69456091)", "RCP Cromabak 20 mg/ml (BDPM, CIS 67898381)"] },
      { population: "PREGNANCY", level: "CAUTION", text: "Lévocabastine : envisageable avec précaution pendant la grossesse ; le cromoglicate peut être utilisé (RCP).", sources: ["RCP Allergiflash 0,05 % (BDPM, CIS 69456091)", "RCP Cromabak 20 mg/ml (BDPM, CIS 67898381)"] },
    ],
    // Lévocabastine à partir de 6 ans, cromoglicate sur avis médical chez l'enfant (RCP) : avant 12 ans, le choix d'un
    // collyre médicamenteux revient au pharmacien, et le lavage (le repli) reste proposé. Un âge inconnu n'écarte rien.
    blockedFor: (patient) =>
      patient.ageYears !== null && patient.ageYears < 12
        ? "Avant 12 ans : collyre anti-allergique sur avis (RCP : lévocabastine à partir de 6 ans, cromoglicate sur avis médical chez l'enfant) — le lavage oculaire reste proposé."
        : null,
  },
  {
    // La prise en charge globale de l'allergie (fondateur, 28 oct. 2026 : « un collyre anti-allergique, un complément
    // Ergyaller, un spray traitant anti-allergique pour le nez »). Sous antihistaminique, une routine plutôt qu'un seul
    // produit ; chaque étape garde les garde-fous de son conseil seul (collyre vérifié, nez sans actif, huiles essentielles).
    key: "allergy-global-routine",
    title: "Prise en charge globale de l'allergie",
    kind: "COMFORT",
    version: "1.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    category: "SOINS",
    atcPrefixes: ALLERGY_ANTIHISTAMINES,
    therapeuticClasses: [],
    sideEffectTriggers: [],
    basePriority: 64,
    matchingTags: [],
    excludeTags: [],
    // Un collyre sur liste rangé parmi les produits de l'officine n'a pas ses conditions de délivrance lues : seule une boîte du
    // catalogue national, vérifiée, est proposée (comme le collyre seul). Le spray et le complément n'ont pas de code CIP.
    verifiedMedicinesOnly: true,
    routine: {
      title: "Prise en charge globale de l'allergie",
      minSteps: 2,
      steps: [
        {
          key: "eyes",
          label: "Yeux",
          // « anti-allergique » seul : un gel lubrifiant ou des larmes sont des collyres, pas des anti-allergiques.
          matchingTags: ["anti-allergique"],
          productExclude: [String.raw`^(?:(?!${EYE_DROP_WORDS}).)*$`, NOT_EYE_DROP_WORDS],
          productPrefer: [String.raw`^(?=.*${EYE_DROP_WORDS})(?!.*${NOT_EYE_DROP_WORDS}).*(?:allerg|unidose|sans conservateur)`],
          benefit: "Yeux qui piquent ou qui pleurent",
        },
        {
          key: "nose",
          label: "Nez",
          matchingTags: ["nez", "nasal", "spray nasal", "eau de mer"],
          productExclude: [String.raw`collyre`, String.raw`oculaire`, String.raw`ophtalm`, String.raw`\byeux\b`, String.raw`auriculaire`, String.raw`oreille`, NASAL_ACTIVE, LOZENGE_WORDS],
          productPrefer: [String.raw`^(?!.*(?:${NASAL_ACTIVE}|${LOZENGE_WORDS})).*(?:allerg|rhinite)`],
          benefit: "Lave le nez des pollens",
        },
        {
          // Ergyaller (Nutergia) d'abord, nommé par le fondateur ; sinon un autre complément « allergie » du stock.
          key: "supplement",
          label: "Complément",
          // Ergyaller seul : un autre complément « allergie » n'a pas été choisi par le fondateur, et « allergie » seul ramènerait
          // sprays et collyres. Sans Ergyaller en rayon, l'étape n'apparaît pas.
          matchingTags: ["ergyaller"],
          productExclude: [EYE_DROP_WORDS, String.raw`nasal`, String.raw`\bnez\b`, String.raw`spray`, String.raw`\bspr\b`, String.raw`rhin`, String.raw`pulv`, String.raw`creme`, String.raw`\bcr\b`],
          productPrefer: [String.raw`ergyaller`],
          benefit: "En cure pendant la saison des allergies",
        },
      ],
    },
    // Avant 12 ans, le collyre médicamenteux revient au pharmacien (RCP : lévocabastine à partir de 6 ans, cromoglicate sur avis
    // médical) : pas de routine, les conseils seuls et leurs garde-fous reprennent. Un âge inconnu n'écarte rien.
    blockedFor: (patient) => (patient.ageYears !== null && patient.ageYears < 12 ? "Avant 12 ans : pas de prise en charge globale, les conseils seuls (sans collyre médicamenteux) restent proposés." : null),
    // Un collyre anti-allergique déjà sur la vente : pas de routine (elle en proposerait un second) — les conseils seuls reprennent.
    blockedWhenSaleHas: { atcPrefixes: ["S01GX"], reason: "Un collyre anti-allergique est déjà sur la vente : pas de prise en charge globale, les conseils seuls restent proposés." },
    // Les huiles essentielles, comme pour le nez seul.
    productExcludeFor: essentialOilExcludeFor,
    populations: [
      ...ESSENTIAL_OIL_POPULATIONS_BY_NAME,
      { population: "BREASTFEEDING", level: "CAUTION", text: "Lévocabastine : non recommandée pendant l'allaitement ; le cromoglicate peut être utilisé (RCP).", sources: ["RCP Allergiflash 0,05 % (BDPM, CIS 69456091)", "RCP Cromabak 20 mg/ml (BDPM, CIS 67898381)"] },
      { population: "PREGNANCY", level: "CAUTION", text: "Lévocabastine : envisageable avec précaution pendant la grossesse ; le cromoglicate peut être utilisé (RCP).", sources: ["RCP Allergiflash 0,05 % (BDPM, CIS 69456091)", "RCP Cromabak 20 mg/ml (BDPM, CIS 67898381)"] },
    ],
    benefits: ["Yeux soulagés", "Nez lavé des pollens", "Cure pendant la saison"],
    shortReasonTemplate: "Allergie ({drug}) : les yeux et le nez restent gênés malgré le comprimé.",
    rationaleTemplate:
      "Le traitement ({drug}) s'inscrit dans un contexte allergique. Une prise en charge globale complète le comprimé : un collyre anti-allergique sans ordonnance pour les yeux (lévocabastine, cromoglicate), un lavage ou un spray nasal sans principe actif pour chasser les pollens, et un complément en cure pendant la saison.",
    counterScriptTemplate:
      "« En plus de {drug}, je vous propose une prise en charge complète de l'allergie, pour les yeux, le nez et en cure : {product} pour cette étape. »",
    patientReasonTemplate:
      "Votre traitement ({drug}) agit contre l'allergie ; {product} complète la prise en charge, pour les yeux, le nez ou en cure pendant la saison.",
    clinicalContext:
      "Consigne du pharmacien fondateur, 28 octobre 2026 : sous antihistaminique, une prise en charge globale (collyre anti-allergique, spray nasal anti-allergique, complément Ergyaller de Nutergia). Collyre : RCP Allergiflash (lévocabastine, CIS 69456091) et Cromabak (cromoglicate, CIS 67898381). Œil rouge et douloureux, baisse de vision, gêne respiratoire : orienter vers le médecin.",
    safetyNotes: [
      "Lentilles de contact : port déconseillé sous lévocabastine (RCP).",
      "Lévocabastine : pas plus de 5 jours sans avis médical (RCP).",
      "Gêne respiratoire, sifflements : orienter vers le médecin.",
    ],
  },
  {
    key: "eye-irritation-allergy",
    benefits: ["Apaise et lubrifie l'œil", "Sans principe actif", "Unidoses à privilégier"],
    title: "Yeux irrités en contexte allergique",
    kind: "COMFORT",
    // 1.1 (13 oct. 2026) : repli du collyre anti-allergique, qu'elle ne propose plus elle-même (sa phrase — « sans principe
    // actif », « lave l'œil » — serait fausse pour lui).
    version: "1.1",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    needTriggers: ["ALLERGIC_EYE_IRRITATION"],
    question: "Les yeux du patient piquent-ils ou pleurent-ils ?",
    fallbackFor: ["eye-allergy-antiallergic-drops"],
    category: "SOINS",
    // Antihistaminiques de l'allergie (R06AE, R06AX) : pas les phénothiazines antitussives (oxomémazine, R06AD).
    atcPrefixes: ["D10BA01", "R06AE", "R06AX"],
    // L'isotrétinoïne orale a sa règle précise (larmes artificielles, lentilles, orientation ophtalmologique) :
    // « Médicaments déclencheurs et produits conseil », première série, ligne 3 (conseil-peau-serie-1.ts).
    excludeAtcPrefixes: ["D10BA01"],
    therapeuticClasses: [],
    sideEffectTriggers: [],
    basePriority: 52,
    matchingTags: ["yeux", "oculaire", "collyre", "lavage", "larmes"],
    // Une irritation allergique se lave et s'hydrate ; elle ne se traite pas
    // avec un collyre antiseptique ou antibiotique, qui ont d'autres
    // indications et sont écartés par leur nom.
    // Le collyre anti-allergique a sa règle, dont celle-ci est le repli : écarté ici par son libellé (« allerg… ») et par son
    // étiquette (`excludeTags`, posée par le dictionnaire d'après sa substance), pour qu'il ne soit jamais présenté comme un
    // lavage — y compris quand sa règle est bloquée (enfant) ou supprimée depuis la console.
    productExclude: [String.raw`nasal`, String.raw`\bnez\b`, String.raw`rhino`, String.raw`rhinit`, String.raw`\bnas\b`, String.raw`desomedine`, String.raw`desosept`, String.raw`pommade`, String.raw`vitamine a`, String.raw`vita ?pos`, String.raw`hexamidine`, String.raw`antiseptique`, String.raw`antibio`, String.raw`tobramycine`, String.raw`tobrex`, String.raw`rifamycine`, String.raw`azyter`, String.raw`chloramphenicol`, String.raw`ofloxacine`, String.raw`ciprofloxacine`, String.raw`dexamethasone`, String.raw`cortico`, String.raw`allerg`, String.raw`antihistamin`],
    // Un motif préféré lève une exclusion : « AZYTER collyre unidose » ne doit pas être sauvé par « unidose ».
    productPrefer: ["larmes", "lavage", "hydrat", "serum phy", "unidose"].map(
      (pattern) => String.raw`^(?!.*(?:azyter|tobrex|tobramycine|rifamycine|chloramphenicol|ofloxacine|ciprofloxacine|dexamethasone|cortico|antiseptique|antibio|desomedine|desosept|hexamidine|allerg|antihistamin)).*${pattern}`,
    ),
    excludeTags: ["anti-allergique"],
    shortReasonTemplate:
      "Contexte allergique ({drug}) : une irritation des yeux est fréquente.",
    rationaleTemplate:
      "Le traitement ({drug}) s'inscrit dans un contexte allergique. Si le patient signale des yeux qui piquent ou pleurent, un lavage oculaire peut apaiser.",
    counterScriptTemplate:
      "« Vos yeux piquent ? {product} lave l'œil et apaise l'irritation, en complément de votre traitement. »",
    confirmedReasonTemplate: "Irritation des yeux confirmée dans ce contexte allergique.",
    patientReasonTemplate:
      "Dans ce contexte allergique, {product} lave l'œil et apaise l'irritation.",
    clinicalContext: "Douleur oculaire, baisse de vision ou œil rouge unilatéral : orienter vers le médecin.",
    safetyNotes: ["Ne pas utiliser un collyre ouvert depuis plus d'un mois."],
  },
  // ---------------------------------------------------------------------------
  // Règle de classe ajoutée avec la compréhension du traitement : elle se
  // déclenche dès que le médicament est classé, par la fiche éditoriale ou par
  // l'IA. C'est un conseil d'observance, pas de confort : aucune question.
  // ---------------------------------------------------------------------------
  {
    key: "isotretinoin-skin-routine",
    // Première série du document de la pharmacienne (7 octobre 2026), ligne 2 : voir conseil-peau-serie-1.ts.
    documentRows: { document: "peau-serie-1", rows: [2] },
    // Les autres rétinoïdes oraux ont leur règle précise (Série 4) : le baume labial sous acitrétine (D05BB), le soin des mains
    // sous alitrétinoïne (D11AH04, eczéma des mains) — pas la routine de VISAGE de l'acné.
    excludeAtcPrefixes: ["D05BB", "D11AH04"],
    title: "Routine peau sous isotrétinoïne",
    kind: "TOLERANCE",
    version: "1.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    category: "DERMOCOSMETIQUE",
    atcPrefixes: ["D10BA01"],
    therapeuticClasses: ["Rétinoïde oral", "Isotrétinoïne"],
    sideEffectTriggers: [],
    basePriority: 74,
    // Les étiquettes vivent dans les étapes : la règle n'apparie rien elle-même.
    matchingTags: [],
    excludeTags: [],
    productExclude: [String.raw`gommage`, String.raw`exfoli`, String.raw`peeling`, String.raw`acide (glycolique|salicylique|lactique)`, String.raw`\baha\b`, String.raw`\bbha\b`, String.raw`retinol`, String.raw`scrub`],
    routine: {
      title: "Routine peau sous isotrétinoïne",
      steps: [
        {
          key: "cleanse",
          label: "Nettoyer",
          // Le seul mot « nettoyant » : avec « visage », un « fluide visage SPF » (écran solaire) avait
          // une étiquette en commun et remplissait l'étape, puis servait aussi « Protéger ». Les
          // nettoyants du dictionnaire portent déjà « nettoyant » ; l'étape sans nettoyant reste vide.
          matchingTags: ["nettoyant"],
          // Un produit solaire ne nettoie pas, même si son nom parle de nettoyage ou de visage.
          productExclude: [String.raw`solaire`, String.raw`\bspf`, String.raw`uvmune`, String.raw`anthelios`, String.raw`photoprotect`, String.raw`ecran`],
          // Un motif préféré lève une exclusion (matching.ts) : « apaisant » ne doit sauver ni un écran
          // solaire, ni « gommage doux » (exclu sous isotrétinoïne). Chaque préférence refuse donc d'abord
          // ce que la règle et l'étape excluent.
          productPrefer: [
            String.raw`^(?!.*(?:solaire|\bspf|uvmune|anthelios|photoprotect|ecran|gommage|exfoli|peeling|scrub|acide (?:glycolique|salicylique|lactique)|\baha\b|\bbha\b|retinol)).*(?:sans savon|surgras|syndet|apais|purifiant|\bdoux)`,
          ],
          benefit: "Nettoie en douceur, sans dessécher",
        },
        {
          key: "hydrate",
          label: "Hydrater et réparer",
          matchingTags: ["hydratation", "peau sensible", "apaisant", "émollient"],
          productExclude: [String.raw`\bcorps\b`, String.raw`\blait\b`, String.raw`pieds`, String.raw`mains`, String.raw`anti ?age`, String.raw`anti ?rides`, String.raw`solaire`, String.raw`\bspf`, String.raw`levres`, String.raw`lèvres`],
          // Un motif préféré lève une exclusion (matching.ts) : « cicaplast » ne doit pas sauver « CICAPLAST MAINS » ni
          // « CICAPLAST LEVRES », que l'étape écarte. Chaque préférence refuse donc d'abord ce que l'étape exclut.
          // La crème des peaux acnéiques d'abord (fondateur, 28 oct. 2026 : « une crème hydratante adaptée aux peaux acnéiques »).
          productPrefer: ["effaclar h", "cleanance hydra", "hydrance", "sebium hydra", "keracnyl repair", "hyseac", "non comedog", "peaux? (?:grasses?|acneiques?|a imperfections)", "visag", "reparat", "repair", "apais", "ceramide", "hydra", "relipid", "cicalfate", "cicaplast"].map(
            (pattern) => String.raw`^(?!.*(?:\bcorps\b|\blait\b|pieds|mains|anti ?age|anti ?rides|solaire|\bspf|levres|lèvres)).*${pattern}`,
          ),
          benefit: "Répare la barrière cutanée fragilisée",
        },
        {
          // Le soin local des boutons (fondateur, 28 oct. 2026). Sous isotrétinoïne, rien d'exfoliant ni d'asséchant : la règle
          // écarte déjà gommages, peelings, acides et rétinol ; l'étape écarte aussi le peroxyde de benzoyle et les nettoyants.
          key: "spots",
          label: "Traiter les boutons",
          // Les soins locaux se reconnaissent à leur nom : « imperfections », « boutons », ou la ligne du soin (Duo, Comedomed, AKN, SOS).
          matchingTags: ["imperfections", "boutons", "duo", "comedomed", "akn", "sos"],
          productExclude: [String.raw`nettoy`, String.raw`moussant`, String.raw`lavant`, String.raw`micell`, String.raw`solaire`, String.raw`\bspf`, String.raw`peroxyde`, String.raw`benzoyl`, String.raw`\bcorps\b`, String.raw`shamp`, String.raw`\blot\b`, String.raw`coffret`, String.raw`\bpack\b`],
          productPrefer: [String.raw`\bduo\b`, String.raw`\bsos\b`, String.raw`spot`, String.raw`localis`, String.raw`patch`, String.raw`\ba\.?i\b`, String.raw`\bk\+`],
          benefit: "Soin local des boutons, sans dessécher",
        },
        {
          key: "protect",
          label: "Protéger",
          matchingTags: ["protection solaire", "spf", "photoprotection"],
          productExclude: [String.raw`apres ?soleil`, String.raw`après ?soleil`, String.raw`autobronz`, String.raw`\bhuile\b`, String.raw`\bhle\b`, String.raw`enfant`, String.raw`dermoped`, String.raw`\bkids\b`, String.raw`junior`, String.raw`\d+ ?mois`, String.raw`bebe`, String.raw`bébé`, String.raw`\blait\b`, String.raw`\bcorps\b`, String.raw`\bcorp\b`, String.raw`levre`, String.raw`lèvre`, String.raw`stick`, String.raw`brume`, String.raw`\bspr\b`, String.raw`spray`, String.raw`spf ?(15|20|30)\b`],
          // « 50 » ne figure pas ici : un motif préféré sauve une référence de l'exclusion, et un solaire enfant SPF 50 ne doit pas être sauvé.
          productPrefer: [String.raw`visag`, String.raw`\bvis\b`, String.raw`non comedog`, String.raw`fluide`, String.raw`oil control`, String.raw`peau grasse`, String.raw`dry touch`, String.raw`toucher sec`, String.raw`\bmat\b`],
          benefit: "Très haute protection, non comédogène",
        },
      ],
    },
    benefits: ["Peau moins sèche et moins irritée", "Boutons soignés en douceur", "Protection solaire quotidienne"],
    shortReasonTemplate:
      "Isotrétinoïne ({drug}) : sécheresse de la peau et des muqueuses quasi constante pendant le traitement.",
    rationaleTemplate:
      "L'isotrétinoïne ({drug}) entraîne une sécheresse cutanée et muqueuse importante, et une photosensibilité. Une routine dermocosmétique adaptée — nettoyant doux, crème hydratante pour peau acnéique, soin local des boutons non irritant, protection solaire — améliore le confort et la tolérance du traitement.",
    counterScriptTemplate:
      "« {drug} dessèche beaucoup la peau : un nettoyant doux, une crème hydratante, un soin local pour les boutons et une protection solaire chaque jour changent vraiment le confort. {product} est adapté à cette étape. »",
    patientReasonTemplate:
      "Votre traitement ({drug}) rend la peau sèche et fragile. {product} fait partie de la routine quotidienne qui la protège pendant la cure.",
    clinicalContext:
      "Sécheresse cutanéo-muqueuse et photosensibilité attendues sous isotrétinoïne orale ; éviter tout soin exfoliant ou irritant.",
    safetyNotes: [
      "Pas de gommage, d'acide exfoliant ni de rétinol cosmétique pendant le traitement.",
      "Protection solaire indispensable : photosensibilisation.",
    ],
  },
  {
    key: "lip-care-isotretinoin",
    // Première série du document de la pharmacienne (7 octobre 2026), ligne 1 : voir conseil-peau-serie-1.ts.
    documentRows: { document: "peau-serie-1", rows: [1] },
    // L'acitrétine (Soriatane, D05BB) a sa règle de baume labial, avec sa question (« Conseil peau — Série 4 »).
    excludeAtcPrefixes: ["D05BB"],
    title: "Lèvres sous isotrétinoïne",
    kind: "COMFORT",
    version: "1.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    category: "DERMOCOSMETIQUE",
    atcPrefixes: ["D10BA01"],
    therapeuticClasses: ["Rétinoïde oral", "Isotrétinoïne"],
    sideEffectTriggers: [],
    basePriority: 66,
    matchingTags: ["lèvres", "baume"],
    excludeTags: [],
    productPrefer: [String.raw`baume`, String.raw`stick`, String.raw`levres`, String.raw`lèvres`, String.raw`\blev\b`, String.raw`ceralip`, String.raw`cicaplast`, String.raw`reparat`],
    productExclude: [String.raw`gommage`, String.raw`exfoli`, String.raw`teint`, String.raw`gloss`, String.raw`rouge a levres`, String.raw`fievre`, String.raw`herpes`, String.raw`bouton`, String.raw`\bkids\b`, String.raw`chamallow`, String.raw`bubble`, String.raw`vanille`, String.raw`cola\b`, String.raw`\bmain`],
    benefits: ["Lèvres réparées", "À renouveler dans la journée", "Formule sans parfum à privilégier"],
    shortReasonTemplate:
      "Isotrétinoïne ({drug}) : la sécheresse des lèvres (chéilite) touche presque tous les patients.",
    rationaleTemplate:
      "La chéilite est l'effet indésirable le plus constant de l'isotrétinoïne ({drug}). Un baume réparateur appliqué plusieurs fois par jour la prévient et la soulage.",
    counterScriptTemplate:
      "« Avec {drug}, les lèvres se dessèchent presque toujours. {product}, plusieurs fois par jour dès le début du traitement, évite qu'elles ne craquent. »",
    patientReasonTemplate:
      "Votre traitement ({drug}) dessèche les lèvres. {product} s'applique plusieurs fois par jour pour les protéger.",
    clinicalContext: "Chéilite quasi constante sous isotrétinoïne orale.",
    safetyNotes: [],
  },
  {
    key: "herpes-zona-antiseptic",
    namesDrugClass: true,
    title: "Soin des lésions d'herpès ou de zona",
    kind: "TOLERANCE",
    version: "1.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    needTriggers: ["HERPES_LESION_CARE"],
    category: "SOINS",
    atcPrefixes: ["J05AB"],
    therapeuticClasses: ["Antiviral", "Antiherpétique"],
    sideEffectTriggers: [],
    basePriority: 72,
    matchingTags: ["antiseptique", "cutané"],
    excludeTags: [],
    // Biseptine d'abord : c'est l'antiseptique de référence des fiches conseil, sans alcool éthylique, adapté aux muqueuses.
    productPrefer: [String.raw`biseptine`, String.raw`hexomedine`, String.raw`diaseptyl`],
    productExclude: [String.raw`scrub`, String.raw`moussant`, String.raw`alcoolique`, String.raw`gargarisme`, String.raw`bain de bouche`, String.raw`vaginal`, String.raw`ovule`, String.raw`tulle`, String.raw`\bgel\b`, String.raw`dakin`, String.raw`eosine`, String.raw`ophtalm`, String.raw`collyre`, String.raw`oculaire`, String.raw`lavage`, String.raw`nasal`, String.raw`auriculaire`],
    benefits: ["Limite la surinfection", "Sur vésicules et croûtes", "Tamponner, sans frotter"],
    shortReasonTemplate:
      "Antiviral ({drug}) : les lésions d'herpès ou de zona peuvent se surinfecter tant qu'elles ne sont pas sèches.",
    rationaleTemplate:
      "{drug} traite l'infection virale ; il ne protège pas les lésions cutanées ou muqueuses d'une surinfection bactérienne. Un antiseptique cutané doux, appliqué sur les vésicules et croûtes jusqu'à cicatrisation, la limite. L'ordonnance ne prévoit aucun soin local.",
    counterScriptTemplate:
      "« {drug} agit sur le virus. Sur les boutons, tamponnez {product} matin et soir, sans frotter, jusqu'à ce qu'ils soient secs : cela évite qu'ils s'infectent. »",
    patientReasonTemplate:
      "Votre traitement ({drug}) agit sur le virus. {product}, tamponné sur les lésions jusqu'à ce qu'elles soient sèches, limite le risque d'infection.",
    clinicalContext:
      "Herpès labial, génital ou zona sous antiviral oral. Antisepsie locale douce des lésions (Cespharm — fiches conseil herpès et zona ; RCP valaciclovir). Atteinte oculaire : orientation médicale sans délai.",
    safetyNotes: [
      "Œil rouge, douloureux ou gêne visuelle : orientation médicale sans délai.",
      "Lavage des mains après chaque contact avec les lésions ; linge et serviettes à ne pas partager.",
    ],
  },
  {
    key: "herpes-labial-patch",
    title: "Bouton de fièvre",
    kind: "COMFORT",
    version: "1.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    needTriggers: ["HERPES_LESION_CARE"],
    question: "Le patient a-t-il un bouton de fièvre sur les lèvres ?",
    confirmedReasonTemplate: "Bouton de fièvre confirmé sous {drug} : un patch protège la lésion et limite la contagion.",
    category: "SOINS",
    atcPrefixes: ["J05AB"],
    therapeuticClasses: ["Antiviral", "Antiherpétique"],
    sideEffectTriggers: [],
    basePriority: 58,
    matchingTags: ["herpès", "bouton de fièvre"],
    excludeTags: [],
    // Un antiviral local n'ajoute rien à l'antiviral oral prescrit : le patch, lui, protège et isole.
    productPrefer: [String.raw`patch`, String.raw`compeed`, String.raw`invisible`],
    productExclude: [String.raw`aciclovir`, String.raw`activir`, String.raw`herpevir`],
    benefits: ["Protège et isole la lésion", "Discret, se garde sous le maquillage", "Limite le contact avec les doigts"],
    shortReasonTemplate:
      "Herpès sous {drug} : sur les lèvres, la lésion se touche, se transmet et s'assèche mal.",
    rationaleTemplate:
      "Sous {drug}, un bouton de fièvre reste contagieux et exposé. Un patch hydrocolloïde le recouvre, limite les contacts et favorise la cicatrisation. L'antiviral local n'apporte rien de plus à l'antiviral oral.",
    counterScriptTemplate:
      "« Sur le bouton de fièvre, {product} le protège et évite qu'on le touche ; à changer quand il se décolle. »",
    patientReasonTemplate:
      "Avec {drug}, {product} recouvre le bouton de fièvre : il le protège, limite la contagion et aide à cicatriser.",
    clinicalContext: "Herpès labial récurrent ; patch hydrocolloïde en complément de l'antiviral (Cespharm — fiche conseil herpès labial).",
    safetyNotes: ["Ne pas appliquer sur un œil ni dans le nez ; lavage des mains après la pose."],
  },
  {
    key: "herpes-lysine",
    sourceRules: [98],
    title: "Lysine en accompagnement de l'herpès",
    kind: "COMFORT",
    version: "1.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    needTriggers: ["HERPES_LESION_CARE"],
    category: "NUTRITION",
    atcPrefixes: ["J05AB"],
    therapeuticClasses: ["Antiviral", "Antiherpétique"],
    sideEffectTriggers: [],
    basePriority: 60,
    matchingTags: ["lysine"],
    excludeTags: [],
    productExclude: [String.raw`aspegic`, String.raw`acetylsalicyl`, String.raw`aspirine`],
    benefits: ["Conseil classique de l'officine sur l'herpès", "Cure courte, dès la poussée", "Ne remplace pas l'antiviral"],
    shortReasonTemplate:
      "Herpès sous {drug} : la lysine est traditionnellement proposée en accompagnement des poussées et pour espacer les récidives.",
    rationaleTemplate:
      "En accompagnement de {drug}, la L-lysine est un conseil classique de l'officine sur l'herpès : quelques études anciennes de petite taille suggèrent des récidives moins fréquentes à dose élevée, et les revues récentes jugent les preuves limitées. Elle peut être proposée en cure courte, sans promesse, jamais à la place de l'antiviral.",
    counterScriptTemplate:
      "« En plus de {drug}, {product} est souvent conseillé pendant une poussée d'herpès et pour espacer les suivantes : une cure courte, dès maintenant. Ça ne remplace pas votre traitement. »",
    patientReasonTemplate:
      "En complément de {drug}, {product} est un conseil habituel de l'officine sur l'herpès, en cure courte. Il ne remplace pas votre traitement.",
    clinicalContext:
      "Complément alimentaire. Données cliniques limitées (Griffith 1987 ; revues récentes : preuves insuffisantes). Déconseillé en cas d'insuffisance rénale ; pas de complément pendant la grossesse sans avis.",
    safetyNotes: ["Complément alimentaire, sans effet démontré sur le virus : ne remplace pas l'antiviral."],
    populations: [{ population: "PREGNANCY", level: "PHARMACIST_VALIDATION", text: "Grossesse : pas de complément alimentaire sans avis médical.", sources: ["Règle de conseil PharmaBoost (herpès)"] }],
    blockedFor: (patient) =>
      patient.renalImpairment
        ? "Insuffisance rénale déclarée : un apport en acides aminés relève d'un avis médical."
        : patient.isPregnant
          ? "Grossesse déclarée : pas de complément alimentaire sans avis médical."
          : null,
  },
  {
    key: "herpes-zona-skin-repair",
    title: "Réparation de la peau après les vésicules",
    kind: "COMFORT",
    version: "1.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    needTriggers: ["HERPES_LESION_CARE"],
    category: "DERMOCOSMETIQUE",
    atcPrefixes: ["J05AB"],
    therapeuticClasses: ["Antiviral", "Antiherpétique"],
    sideEffectTriggers: [],
    basePriority: 56,
    matchingTags: ["cicatrisant", "apaisant"],
    excludeTags: [],
    productPrefer: [String.raw`cicalfate`, String.raw`cicaplast`, String.raw`cicabio`, String.raw`repar`, String.raw`sensicalm`],
    productExclude: [String.raw`spf`, String.raw`solaire`, String.raw`nettoy`, String.raw`lavant`, String.raw`gel net`, String.raw`lotion`, String.raw`levres`, String.raw`lèvres`, String.raw`\blev\b`],
    benefits: ["Apaise et répare une fois les lésions sèches", "Sans parfum à privilégier", "Après l'antiseptique"],
    shortReasonTemplate:
      "Après les vésicules d'herpès ou de zona sous {drug}, la peau reste irritée et met du temps à se réparer.",
    rationaleTemplate:
      "Une fois les lésions sèches, la peau traitée par {drug} reste irritée. Une crème réparatrice apaisante, sans parfum, accompagne la cicatrisation et limite les marques.",
    counterScriptTemplate:
      "« Quand les boutons seront secs, {product} apaise et aide la peau à se réparer sans laisser de marque. »",
    patientReasonTemplate:
      "Après les lésions traitées par {drug}, {product} apaise la peau et l'aide à se réparer.",
    clinicalContext: "Phase de cicatrisation de l'herpès ou du zona (Cespharm — fiche conseil zona).",
    safetyNotes: ["Jamais sur des vésicules encore ouvertes : d'abord l'antiseptique, la crème une fois sec."],
  },
  {
    key: "hand-hygiene-contagious",
    title: "Hygiène des mains, lésions contagieuses",
    kind: "COMFORT",
    version: "1.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    needTriggers: ["HERPES_LESION_CARE"],
    category: "HYGIENE",
    atcPrefixes: ["J05AB"],
    therapeuticClasses: ["Antiviral", "Antiherpétique"],
    sideEffectTriggers: [],
    basePriority: 44,
    matchingTags: ["hygiène des mains"],
    excludeTags: [],
    benefits: ["Après chaque contact avec la lésion", "Protège l'entourage et les yeux", "Format poche"],
    shortReasonTemplate:
      "Herpès ou zona sous {drug} : le virus se transmet par les mains tant que les lésions ne sont pas sèches.",
    rationaleTemplate:
      "Les lésions d'herpès et de zona traitées par {drug} sont contagieuses jusqu'à l'assèchement ; l'auto-inoculation oculaire est le risque principal. La friction des mains après chaque contact est le geste clé.",
    counterScriptTemplate:
      "« Tant que ce n'est pas sec, c'est contagieux : {product} après chaque fois que vous touchez les boutons, et jamais les yeux sans s'être lavé les mains. »",
    patientReasonTemplate:
      "Les lésions traitées par {drug} restent contagieuses : {product} après chaque contact protège vos yeux et votre entourage.",
    clinicalContext: "Prévention de l'auto-inoculation et de la transmission (Cespharm — herpès et zona).",
    safetyNotes: [],
  },
  // Antibiotique local (mupirocine, acide fusidique) : nettoyer la lésion au savon doux ou antiseptique, jamais un probiotique
  // ni un pansement d'office (fondateur, 26 oct. 2026).
  {
    key: "topical-antibiotic-gentle-wash",
    namesDrugClass: true,
    title: "Nettoyage de la lésion sous antibiotique local",
    kind: "TOLERANCE",
    version: "1.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    category: "DERMOCOSMETIQUE",
    atcPrefixes: ["D06A"],
    therapeuticClasses: ["Antibiotique local", "Antibiotique à usage topique"],
    sideEffectTriggers: [],
    basePriority: 70,
    matchingTags: ["nettoyant", "lavant", "surgras", "sans savon", "savon antiseptique"],
    excludeTags: ["parfum"],
    productPrefer: [String.raw`surgras`, String.raw`pain dermatologique`, String.raw`syndet`, String.raw`sans savon`, String.raw`antisept`],
    // Un savon doux ou un savon antiseptique (fondateur, 26 oct. 2026), rien d'autre : la catégorie seule couvrirait toute la dermocosmétique.
    productExclude: [String.raw`^(?!.*(surgras|pain derm|syndet|sans savon|gel lavant|creme lavante|crème lavante|huile lavante|savon|antisept.*(moussant|lavant|savon)|(moussant|lavant|savon).*antisept))`, String.raw`intime`, String.raw`shampo`, String.raw`gommage`, String.raw`exfoli`, String.raw`purifiant`, String.raw`anti.?imperfection`, String.raw`demaquill`],
    benefits: ["Nettoyer avant chaque application", "Savon doux ou antiseptique", "Sécher en tamponnant"],
    shortReasonTemplate:
      "Antibiotique local ({drug}) : la lésion se nettoie à l'eau et au savon, doux ou antiseptique, avant chaque application.",
    rationaleTemplate:
      "{drug} s'applique sur une peau propre et sèche. Pour une infection cutanée superficielle comme l'impétigo, la HAS recommande une toilette quotidienne à l'eau et au savon avant le soin local.",
    counterScriptTemplate:
      "« Avant de mettre {drug}, lavez la zone avec {product} et de l'eau, puis séchez en tamponnant : la crème s'applique sur une peau propre. »",
    patientReasonTemplate:
      "Avant chaque application de {drug}, lavez la zone avec {product} et de l'eau, puis séchez en tamponnant.",
    clinicalContext:
      "Infections cutanées bactériennes superficielles (impétigo) : soins de toilette à l'eau et au savon (HAS, infections cutanées bactériennes courantes, 2019 ; RCP mupirocine et acide fusidique, BDPM).",
    safetyNotes: [
      "Lésions étendues, fièvre ou aggravation après quelques jours : avis médical.",
      "Lavage des mains après chaque application ; linge et serviettes à ne pas partager.",
    ],
  },
  {
    key: "opioid-transit",
    namesDrugClass: true,
    title: "Transit sous antalgique opioïde",
    kind: "TOLERANCE",
    version: "1.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    needTriggers: ["CONSTIPATION"],
    category: "NUTRITION",
    atcPrefixes: ["N02A", "R05DA"],
    therapeuticClasses: ["Opioïde", "Antalgique opioïde", "Antalgique de palier 2", "Antalgique de palier 3"],
    sideEffectTriggers: [],
    basePriority: 70,
    matchingTags: ["transit", "fibres", "confort digestif"],
    excludeTags: [],
    productPrefer: [String.raw`macrogol`, String.raw`forlax`, String.raw`movicol`, String.raw`transipeg`, String.raw`lactulose`, String.raw`fibres`, String.raw`psyllium`],
    benefits: ["Prévient la constipation attendue", "Dès le début du traitement", "Boire suffisamment"],
    shortReasonTemplate:
      "Opioïde ({drug}) : la constipation est un effet quasi constant, dès les premiers jours.",
    rationaleTemplate:
      "Les antalgiques opioïdes ({drug}) ralentissent le transit chez la plupart des patients, sans accoutumance à cet effet. Un laxatif osmotique ou un apport en fibres, commencé avec le traitement, prévient la constipation plutôt que de la traiter.",
    counterScriptTemplate:
      "« {drug} constipe presque toujours. {product} dès aujourd'hui, avec un grand verre d'eau, évite d'en arriver là. »",
    patientReasonTemplate:
      "Votre antalgique ({drug}) ralentit le transit chez presque tout le monde. {product}, pris dès le début, prévient la constipation.",
    clinicalContext:
      "RCP tramadol, codéine, morphiniques : constipation très fréquente. HAS (douleur, opioïdes) : prévention systématique de la constipation par un laxatif, dès l'instauration.",
    safetyNotes: ["Douleur abdominale intense ou absence de selles prolongée : avis médical."],
  },
  {
    key: "hypertension-self-measurement",
    title: "Automesure de la tension",
    kind: "COMFORT",
    version: "1.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    question: "Le patient souhaite-t-il suivre sa tension à domicile ?",
    confirmedReasonTemplate: "Traitement antihypertenseur ({drug}) et patient volontaire pour l'automesure : la HAS la recommande pour ajuster le traitement.",
    category: "DISPOSITIFS_MEDICAUX",
    atcPrefixes: ["C02", "C03", "C07", "C08", "C09"],
    therapeuticClasses: ["Antihypertenseur", "Inhibiteur de l'enzyme de conversion", "Bêtabloquant", "Inhibiteur calcique", "Antagoniste de l'angiotensine II", "Diurétique"],
    sideEffectTriggers: [],
    basePriority: 50,
    matchingTags: ["tensiomètre"],
    excludeTags: [],
    productPrefer: [String.raw`bras`, String.raw`omron`, String.raw`valid`],
    benefits: ["Recommandée par la HAS", "Mesure au bras, automatique", "3 mesures matin et soir, 3 jours"],
    shortReasonTemplate:
      "Traitement antihypertenseur ({drug}) : l'automesure à domicile guide l'ajustement du traitement.",
    rationaleTemplate:
      "Sous {drug}, la mesure de la tension à domicile, selon la règle des 3 (trois mesures matin et soir pendant trois jours), est recommandée pour confirmer l'efficacité du traitement et éviter l'effet blouse blanche. Un tensiomètre validé, au bras, est l'outil de référence.",
    counterScriptTemplate:
      "« Avec {drug}, mesurer sa tension chez soi aide le médecin à régler le traitement. {product} se met au bras ; trois mesures matin et soir, trois jours avant la consultation. »",
    patientReasonTemplate:
      "Votre traitement ({drug}) se règle mieux avec vos mesures à domicile. {product} se place au bras : trois mesures matin et soir, pendant trois jours, à montrer à votre médecin.",
    clinicalContext: "HAS, prise en charge de l'hypertension artérielle de l'adulte (2016) : automesure tensionnelle recommandée, appareil validé, brassard huméral.",
    safetyNotes: [],
  },
  {
    key: "diabetes-foot-care",
    title: "Soin des pieds sous traitement antidiabétique",
    kind: "COMFORT",
    version: "1.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    category: "SOINS",
    atcPrefixes: ["A10"],
    therapeuticClasses: ["Antidiabétique", "Insuline", "Biguanide", "Sulfamide hypoglycémiant"],
    sideEffectTriggers: [],
    basePriority: 54,
    matchingTags: ["pieds", "hydratation"],
    excludeTags: [],
    productPrefer: [String.raw`uree`, String.raw`urée`, String.raw`urea`, String.raw`pied`],
    productExclude: [String.raw`detransp`, String.raw`deodor`, String.raw`sport`, String.raw`spray`],
    benefits: ["Prévient sécheresse et crevasses", "Hors espaces entre les orteils", "Avec l'inspection quotidienne des pieds"],
    shortReasonTemplate:
      "Diabète traité ({drug}) : une peau des pieds sèche se fissure, et une plaie du pied se soigne mal.",
    rationaleTemplate:
      "Chez un patient traité par {drug}, la peau des pieds est souvent sèche et les plaies cicatrisent lentement. Une crème hydratante quotidienne, en évitant les espaces entre les orteils, fait partie des soins du pied recommandés, avec l'inspection quotidienne.",
    counterScriptTemplate:
      "« Avec le diabète, les pieds demandent un soin chaque jour : {product} le soir, sans en mettre entre les orteils, et un coup d'œil pour vérifier qu'il n'y a pas de plaie. »",
    patientReasonTemplate:
      "Avec votre traitement ({drug}), la peau des pieds se dessèche et se blesse facilement. {product} chaque soir, sans en mettre entre les orteils, la protège.",
    clinicalContext: "HAS / SFD, prévention des plaies du pied chez le diabétique : hygiène et hydratation quotidiennes, inspection, chaussage adapté.",
    safetyNotes: ["Plaie, rougeur ou ongle incarné : consultation sans attendre ; jamais d'automédication sur une plaie du pied diabétique."],
  },
  {
    key: "cough-bronchial-essential-oils",
    title: "Confort respiratoire pendant la toux",
    kind: "COMFORT",
    // 1.1 — 13 oct. 2026 : un complexe d'huiles essentielles DIGESTIF (« … GASTRO GELU ») n'est pas un conseil de la toux.
    version: "1.1",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    needTriggers: ["COUGH_COMFORT"],
    category: "PHYTOTHERAPIE",
    atcPrefixes: ["R05D", "R05C", "R06AD08"],
    therapeuticClasses: ["Antitussif", "Expectorant", "Mucolytique"],
    sideEffectTriggers: [],
    basePriority: 48,
    matchingTags: ["huiles essentielles", "bronches"],
    excludeTags: [],
    productPrefer: [String.raw`bronch`, String.raw`respir`],
    productExclude: [String.raw`diffus`, String.raw`roll`, String.raw`piqure`, String.raw`tete`, String.raw`urin`, String.raw`gorge`, String.raw`nasal`, String.raw`\bnez\b`, String.raw`lotion`, String.raw`spray`, String.raw`assainiss`, String.raw`gastro`, String.raw`intestin`, String.raw`digest`],
    benefits: ["Complément du sirop, pas un remplaçant", "Cure courte, le temps de la toux", "Jamais chez l'asthmatique ni l'épileptique"],
    shortReasonTemplate:
      "Toux traitée ({drug}) : en aromathérapie, les huiles essentielles sont traditionnellement utilisées pour le confort respiratoire.",
    rationaleTemplate:
      "Le patient tousse ({drug}). Les capsules d'huiles essentielles à visée respiratoire sont un conseil classique de l'officine, en complément du traitement ; leur effet n'est pas démontré par des essais cliniques, et leurs contre-indications sont strictes : asthme, épilepsie, grossesse, allaitement, enfant.",
    counterScriptTemplate:
      "« En plus de {drug}, {product} est souvent conseillé le temps de la toux, pour le confort des bronches. Pas si vous êtes asthmatique ou épileptique, ni enceinte. »",
    patientReasonTemplate:
      "Pendant votre toux, {product} accompagne {drug} pour le confort respiratoire, en cure courte. Contre-indiqué en cas d'asthme, d'épilepsie ou de grossesse.",
    clinicalContext:
      "Aromathérapie à visée respiratoire : usage traditionnel, sans preuve clinique ; ANSM — huiles essentielles, précautions d'emploi (asthme, épilepsie, grossesse, enfant).",
    safetyNotes: ["Contre-indiqué en cas d'asthme, d'épilepsie, de grossesse, d'allaitement et avant 12 ans."],
    populations: ESSENTIAL_OIL_POPULATIONS,
    blockedFor: (patient) =>
      patient.chronicConditions.some((c) => /asthm|epilep|épilep|convuls/i.test(c))
        ? "Asthme ou épilepsie déclarés : les huiles essentielles sont contre-indiquées."
        : patient.isPregnant || patient.isBreastfeeding
          ? "Grossesse ou allaitement : les huiles essentielles sont contre-indiquées."
          : patient.ageYears !== null && patient.ageYears < 12
            ? "Avant 12 ans, les huiles essentielles sont contre-indiquées."
            : null,
  },
  {
    // Consigne du pharmacien fondateur, 13 octobre 2026, après une MÉTOPIMAZINE 7,5 mg conseil scannée au comptoir (avec un
    // MAALOX) : le conseil pertinent est un complexe d'huiles essentielles à visée digestive, en gélules — « le patient a
    // probablement une diarrhée, et il vomit ou a envie de vomir » — et une solution de réhydratation, que la règle
    // « rehydration-digestive » porte déjà (le besoin de réhydratation de la métopimazine : core/understanding/context.ts).
    // Le produit se reconnaît à son libellé (`DIGESTIVE_ESSENTIAL_OIL`) : une mention d'huiles essentielles, ou le nom d'une gamme
    // d'aromathérapie de la liste à maintenir `AROMATHERAPY_RANGES` ; la règle ne nomme aucune marque. L'effet des huiles essentielles n'est
    // pas démontré par des essais cliniques : la règle le dit, et elle s'efface devant leurs contre-indications.
    key: "nausea-digestive-essential-oils",
    title: "Huiles essentielles digestives pendant les nausées",
    kind: "COMFORT",
    version: "1.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    category: "PHYTOTHERAPIE",
    // La métopimazine (A04AD05), antiémétique vendu au comptoir pour des nausées et vomissements. Ni la scopolamine (A04AD01,
    // mal des transports), ni les antiémétiques de la chimiothérapie (A04AA, A04AD12) : la consigne ne les vise pas.
    atcPrefixes: ["A04AD05"],
    therapeuticClasses: [],
    sideEffectTriggers: [],
    // Même consigne : pour ce médicament, le substitut salivaire (souvent remboursé, marge très faible) n'est pas le conseil.
    silences: ["dry-mouth-hygiene"],
    basePriority: 56,
    matchingTags: ["huiles essentielles", "gastro-intestinal"],
    excludeTags: [],
    productExclude: [`^(?!${DIGESTIVE_ESSENTIAL_OIL})`, String.raw`diffus`, String.raw`inhal`, String.raw`assainiss`],
    benefits: ["En complément de la réhydratation", "Cure courte, le temps des troubles digestifs", "Jamais chez l'enfant, la femme enceinte ni l'épileptique"],
    shortReasonTemplate: "Nausées ou vomissements ({drug}) : une diarrhée les accompagne probablement.",
    rationaleTemplate:
      "Le patient prend {drug} pour des nausées ou des vomissements ; une diarrhée les accompagne probablement. Consigne du pharmacien fondateur : en plus de la réhydratation, proposer un complexe d'huiles essentielles à visée digestive, conseil classique de l'officine pour la sphère gastro-intestinale. Leur effet n'est pas démontré par des essais cliniques, et leurs contre-indications sont strictes : asthme, épilepsie, grossesse, allaitement, enfant.",
    counterScriptTemplate:
      "« En plus de {drug} et de bien vous réhydrater, {product} est souvent conseillé le temps des troubles digestifs, en cure courte. Pas si vous êtes enceinte ou si vous allaitez, ni en cas d'épilepsie ou d'asthme. »",
    patientReasonTemplate:
      "Pendant vos troubles digestifs, {product} accompagne {drug}, en cure courte. Contre-indiqué pendant la grossesse et l'allaitement, en cas d'épilepsie ou d'asthme, et chez l'enfant.",
    clinicalContext:
      "Consigne du pharmacien fondateur, 13 octobre 2026 (métopimazine : huiles essentielles digestives et réhydratation). Aromathérapie à visée digestive : usage traditionnel, sans preuve clinique ; ANSM — huiles essentielles, précautions d'emploi (asthme, épilepsie, grossesse, allaitement, enfant). L'âge minimal de la notice du produit s'applique s'il est plus élevé.",
    safetyNotes: [
      "Contre-indiqué en cas d'asthme, d'épilepsie ou d'antécédent de convulsions, de grossesse, d'allaitement et avant 12 ans.",
      "Vomissements ou diarrhée au-delà de 48 heures, fièvre ou sang : consulter.",
    ],
    populations: ESSENTIAL_OIL_POPULATIONS,
    blockedFor: (patient) =>
      patient.chronicConditions.some((c) => /asthm|epilep|épilep|convuls/i.test(c))
        ? "Asthme ou épilepsie déclarés : les huiles essentielles sont contre-indiquées."
        : patient.isPregnant || patient.isBreastfeeding
          ? "Grossesse ou allaitement : les huiles essentielles sont contre-indiquées."
          : patient.ageYears !== null && patient.ageYears < 12
            ? "Avant 12 ans, les huiles essentielles sont contre-indiquées."
            : null,
  },
  {
    key: "convalescence-immunity-vitamins",
    title: "Vitamines pendant la convalescence",
    kind: "COMFORT",
    version: "1.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    systemicOnly: true,
    question: "Le patient se sent-il fatigué par cette infection ?",
    confirmedReasonTemplate: "Infection traitée ({drug}) et fatigue confirmée : une cure de vitamines accompagne la convalescence.",
    category: "VITAMINES",
    atcPrefixes: ["J01", "J05AB"],
    therapeuticClasses: ["Antibiotique", "Antibactérien", "Antiviral"],
    sideEffectTriggers: [],
    basePriority: 46,
    matchingTags: ["vitamines", "immunité"],
    excludeTags: [],
    productPrefer: [String.raw`immun`, String.raw`vitamine 22`, String.raw`azinc`, String.raw`berocca`, String.raw`supradyn`, String.raw`multivit`],
    productExclude: [String.raw`enfant`, String.raw`\bkids\b`, String.raw`pediakid`, String.raw`junior`, String.raw`gom`, String.raw`ourson`, String.raw`bebe`, String.raw`bébé`, String.raw`cheveux`, String.raw`ongles`, String.raw`solaire`],
    benefits: ["Vitamines C, D et zinc : contribuent au fonctionnement normal du système immunitaire", "Cure de 3 à 4 semaines", "Vérifier l'absence de doublon avec une vitamine déjà prise"],
    shortReasonTemplate:
      "Infection traitée ({drug}) : la convalescence fatigue, surtout quand l'appétit a baissé.",
    rationaleTemplate:
      "Sous {drug}, le patient dit être fatigué par l'infection. Une cure de vitamines et minéraux couvre des apports souvent réduits pendant quelques jours ; les vitamines C, D et le zinc portent une allégation autorisée sur le fonctionnement normal du système immunitaire. Ce n'est ni un traitement ni une garantie de récupération plus rapide.",
    counterScriptTemplate:
      "« Le temps de récupérer de cette infection, {product} en cure de quelques semaines aide à couvrir vos apports, en complément de {drug}. »",
    patientReasonTemplate:
      "Pendant votre convalescence, {product} complète vos apports en vitamines et minéraux, le temps de retrouver la forme après {drug}.",
    clinicalContext:
      "Allégations de santé autorisées (règlement UE 432/2012) : vitamines C, D, B6, B12, zinc, sélénium et fer contribuent au fonctionnement normal du système immunitaire. Aucune preuve d'une convalescence plus rapide.",
    safetyNotes: ["Pas de cumul avec une autre supplémentation vitaminique ; grossesse : avis médical."],
    populations: [{ population: "PREGNANCY", level: "PHARMACIST_VALIDATION", text: "Grossesse : pas de complément multivitaminé sans avis médical.", sources: ["Règle de conseil PharmaBoost (convalescence)"] }],
    // Les références pédiatriques sont écartées par `productExclude` (enfant, kids, gom…) : un enfant
    // se retrouvait alors avec le multivitaminé ADULTE du rayon. Avant 12 ans, la formule relève du
    // pharmacien, pas d'un rapprochement par catégorie.
    blockedFor: (patient) =>
      patient.ageYears !== null && patient.ageYears < 12
        ? "Enfant : formule pédiatrique, avis du pharmacien."
        : patient.isPregnant
          ? "Grossesse déclarée : pas de complément multivitaminé sans avis médical."
          : null,
  },
  {
    key: "dry-eye-screen-lubricant",
    title: "Sécheresse oculaire et écrans",
    kind: "TOLERANCE",
    version: "1.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    category: "SOINS",
    // Substituts lacrymaux : larmes artificielles et gels (S01XA20, S01KA).
    atcPrefixes: ["S01XA20", "S01KA"],
    therapeuticClasses: ["Substitut lacrymal", "Larmes artificielles", "Lubrifiant oculaire", "Traitement de la sécheresse oculaire"],
    sideEffectTriggers: [],
    basePriority: 66,
    matchingTags: ["sécheresse oculaire", "larmes"],
    excludeTags: [],
    // Ordonnés : devant un écran, la formule « écran » d'abord, puis l'acide hyaluronique, puis les autres lubrifiants.
    productPrefer: [String.raw`ecran`, String.raw`écran`, String.raw`hyaluron`, String.raw`aqualarm`, String.raw`hylo`, String.raw`vismed`, String.raw`hyabak`, String.raw`thealoz`, String.raw`sans conservateur`],
    productExclude: [String.raw`antiseptique`, String.raw`desomedine`, String.raw`desosept`, String.raw`pommade`, String.raw`lavage`, String.raw`dacryoserum`, String.raw`allergi`, String.raw`antihistamin`, String.raw`vasoconstric`, String.raw`blanchi`, String.raw`biocanina`, String.raw`lotion`, String.raw`paupi`, String.raw`lingette`],
    benefits: ["Acide hyaluronique : lubrifie plus longtemps", "En complément du traitement prescrit, pas à sa place", "Sans conservateur à privilégier"],
    shortReasonTemplate:
      "Substitut lacrymal prescrit ({drug}) : l'œil est sec, et devant les écrans on cligne deux fois moins.",
    rationaleTemplate:
      "{drug} traite une sécheresse oculaire. Devant les écrans, le clignement se raréfie et le film lacrymal s'évapore plus vite : un lubrifiant à l'acide hyaluronique, sans conservateur, complète le traitement prescrit dans la journée, sans le remplacer. Les mentions « écran » ou « lumière bleue » de certains produits ne sont pas des preuves d'effet : c'est l'acide hyaluronique qui fait le travail.",
    counterScriptTemplate:
      "« {drug} réhydrate l'œil, continuez-le. Devant les écrans, {product} en complément dans la journée garde l'œil lubrifié plus longtemps : une goutte quand ça tire, et une pause toutes les 20 minutes. »",
    patientReasonTemplate:
      "Votre traitement ({drug}) hydrate l'œil. {product} le complète dans la journée, surtout devant les écrans, pour que l'œil reste lubrifié plus longtemps.",
    clinicalContext:
      "Sécheresse oculaire, dysfonction lacrymale liée aux écrans. Lubrifiants à l'acide hyaluronique en première intention (SFO / TFOS DEWS II) ; produits sans conservateur si usage fréquent. Aucune preuve d'un bénéfice propre des filtres « lumière bleue ».",
    safetyNotes: ["Œil rouge et douloureux, baisse de la vision : orientation médicale sans délai.", "Espacer les collyres d'au moins cinq minutes ; un gel toujours en dernier."],
  },
  {
    key: "dry-eye-eyelid-care",
    title: "Hygiène des paupières",
    kind: "COMFORT",
    version: "1.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    question: "Le patient a-t-il les paupières collées le matin, ou des croûtes à la base des cils ?",
    confirmedReasonTemplate: "Sécheresse oculaire ({drug}) avec paupières collées : les glandes des paupières sont en cause, et se soignent par l'hygiène.",
    category: "SOINS",
    atcPrefixes: ["S01XA20", "S01KA"],
    therapeuticClasses: ["Substitut lacrymal", "Larmes artificielles", "Lubrifiant oculaire"],
    sideEffectTriggers: [],
    basePriority: 54,
    matchingTags: ["paupières"],
    excludeTags: [],
    benefits: ["Traite la cause quand les glandes sont bouchées", "Matin et soir, en cure", "Compresses chaudes puis nettoyage"],
    shortReasonTemplate:
      "Sécheresse oculaire ({drug}) : quand les paupières collent, ce sont leurs glandes qui manquent, et l'hygiène des paupières les débouche.",
    rationaleTemplate:
      "Une sécheresse oculaire sous {drug} avec paupières collées ou croûtes évoque une dysfonction des glandes de Meibomius : la chaleur puis le nettoyage des paupières, matin et soir, sont le traitement de fond recommandé, avant tout collyre supplémentaire.",
    counterScriptTemplate:
      "« Si les paupières collent, c'est la base des cils qu'il faut nettoyer : {product} matin et soir, après une compresse chaude, et {drug} continue. »",
    patientReasonTemplate:
      "Avec {drug}, {product} nettoie la base des cils matin et soir : c'est là que se forme la sécheresse quand les paupières collent.",
    clinicalContext: "Dysfonction des glandes de Meibomius : hygiène palpébrale (chaleur, massage, nettoyage) en première intention — TFOS DEWS II, SFO.",
    safetyNotes: ["Paupière gonflée, douloureuse ou œil rouge : consultation."],
  },
  {
    key: "antibiotic-intimate-care",
    title: "Confort intime pendant l'antibiothérapie",
    kind: "COMFORT",
    version: "1.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    systemicOnly: true,
    question: "La patiente est-elle sujette aux mycoses ou aux irritations intimes après un antibiotique ?",
    confirmedReasonTemplate: "Antibiothérapie ({drug}) chez une patiente sujette aux mycoses : préserver la flore vaginale se prépare dès la cure.",
    category: "HYGIENE",
    atcPrefixes: ["J01"],
    therapeuticClasses: ["Antibiotique", "Antibactérien"],
    sideEffectTriggers: [],
    basePriority: 46,
    matchingTags: ["hygiène intime", "flore vaginale"],
    excludeTags: [],
    productPrefer: [String.raw`intima`, String.raw`cnd`, String.raw`physioflor`, String.raw`gynophilus`, String.raw`probiot`, String.raw`saforelle`],
    productExclude: [String.raw`lingette`, String.raw`homme`],
    benefits: ["Un antibiotique déséquilibre aussi la flore vaginale", "Hygiène douce, sans savon", "Probiotique intime en cure"],
    shortReasonTemplate:
      "Antibiothérapie ({drug}) : la flore vaginale est déséquilibrée comme la flore intestinale, et la mycose suit souvent.",
    rationaleTemplate:
      "Une antibiothérapie ({drug}) fragilise la flore vaginale et favorise la candidose chez les patientes qui y sont sujettes. Une hygiène intime douce et, le cas échéant, un probiotique à visée vaginale accompagnent la cure.",
    counterScriptTemplate:
      "« Avec {drug}, si vous faites facilement des mycoses, {product} pendant la cure aide à garder l'équilibre intime. »",
    patientReasonTemplate:
      "Votre antibiotique ({drug}) peut déséquilibrer la flore intime. {product} l'accompagne pendant la cure.",
    clinicalContext: "Candidose vulvo-vaginale post-antibiotique : facteur de risque documenté (RCP des antibiotiques à large spectre ; CNGOF). Probiotiques vaginaux : données limitées, usage courant.",
    safetyNotes: ["Pertes inhabituelles, fièvre ou douleurs : consultation."],
    blockedFor: (patient) => (patient.sex === "MALE" ? "Conseil réservé aux patientes." : null),
  },
  {
    key: "orlistat-fat-soluble-vitamins",
    sourceRules: [27],
    title: "Vitamines liposolubles sous orlistat",
    kind: "TOLERANCE",
    version: "1.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    category: "VITAMINES",
    atcPrefixes: ["A08AB01"],
    therapeuticClasses: ["Inhibiteur des lipases gastro-intestinales"],
    sideEffectTriggers: [],
    basePriority: 60,
    matchingTags: ["multivitamines"],
    excludeTags: [],
    // Les vitamines A, D, E, K sont absorbées avec les graisses : l'orlistat
    // en bloque une partie. La notice prévoit un multivitaminé, pris à
    // distance — au coucher, ou 2 heures avant ou après l'orlistat.
    benefits: ["Compense les vitamines A, D, E, K", "Prise à distance de l'orlistat", "Prévu par la notice"],
    shortReasonTemplate: "Orlistat ({drug}) : les vitamines liposolubles sont moins absorbées.",
    rationaleTemplate:
      "L'orlistat ({drug}) diminue l'absorption des vitamines liposolubles A, D, E et K. Un multivitaminé se conseille, pris au coucher ou à au moins 2 heures de l'orlistat. Sous AVK, la vitamine K du multivitaminé impose une coordination de l'INR.",
    counterScriptTemplate:
      "« {drug} empêche une partie des graisses, et des vitamines qui vont avec, d'être absorbées. {product} compense ; prenez-le au coucher, à distance de l'orlistat. »",
    patientReasonTemplate:
      "Votre traitement ({drug}) réduit l'absorption des vitamines A, D, E et K. {product} les apporte ; prenez-le au coucher, à distance du traitement.",
    clinicalContext: "Notice orlistat : multivitaminé au coucher ou à 2 heures de la prise. Vérifier la vitamine K en cas d'AVK.",
    safetyNotes: ["Sous AVK : la vitamine K d'un multivitaminé se coordonne avec le suivi de l'INR."],
  },
  {
    key: "mouth-rinse-inhaled-corticosteroid",
    benefits: ["Limite les mycoses buccales", "Après chaque inhalation", "Formule sans alcool"],
    title: "Rinçage de bouche après corticoïde inhalé",
    kind: "TOLERANCE",
    version: "1.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    category: "HYGIENE",
    atcPrefixes: ["R03BA", "R03AK"],
    therapeuticClasses: ["Corticoïde inhalé", "Corticostéroïde inhalé"],
    sideEffectTriggers: [],
    basePriority: 66,
    // « Bain de bouche » et « rinçage » avant tout : un spray pour bouche sèche
    // partage les mots « bouche » et « buccale » mais ne sert pas à rincer —
    // il est sorti au comptoir avant ce resserrement.
    matchingTags: ["bain de bouche", "rinçage", "bucco-dentaire"],
    // Un produit hydratant pour bouche sèche partage la catégorie et les mots,
    // mais il ne rince pas : il est écarté, pas départagé.
    excludeTags: ["hydratation"],
    // Après un corticoïde inhalé, un bain de bouche alcoolisé irrite et
    // déséquilibre la flore buccale : les formules connues pour contenir de
    // l'alcool sont écartées, sauf mention « sans alcool ». Liste à valider par
    // un pharmacien, comme la règle elle-même.
    productExclude: [String.raw`alcool`, String.raw`eludril(?! ?(pro|care|junior))`, String.raw`listerine`, String.raw`alodont`, String.raw`hextril`, String.raw`givalex`],
    productPrefer: [String.raw`sans alcool`, String.raw`0 ?% ?alcool`, String.raw`zero`, String.raw`zéro`],
    shortReasonTemplate:
      "Corticoïde inhalé ({drug}) : rincer la bouche après chaque prise limite les mycoses buccales.",
    rationaleTemplate:
      "{drug} est un corticoïde inhalé : sans rinçage de la bouche après chaque inhalation, la candidose buccale et l'enrouement sont fréquents. Le rappel du geste est un conseil d'observance, éventuellement accompagné.",
    counterScriptTemplate:
      "« Après chaque inhalation de {drug}, rincez-vous la bouche et recrachez. {product} peut compléter ce rinçage. »",
    patientReasonTemplate:
      "Après chaque inhalation de {drug}, rincez-vous la bouche et recrachez. {product} peut servir à ce rinçage.",
    clinicalContext:
      "Rappeler aussi la technique d'inhalation et l'usage de la chambre d'inhalation si elle est prescrite.",
    safetyNotes: [],
  },
  // ---------------------------------------------------------------------------
  // Conseil complet par ordonnance : cinq règles minces, chacune fondée sur un
  // document officiel cité dans docs/sources-conseil.md (§ 6). Ce ne sont pas
  // des argumentaires : le texte reste au conditionnel, et celles qui dépendent
  // d'une situation que l'ordonnance ne dit pas posent leur question avant de
  // proposer quoi que ce soit. Aucune n'est un conseil de sécurité.
  // ---------------------------------------------------------------------------
  {
    key: "inhaler-spacer-chamber",
    title: "Chambre d'inhalation avec un aérosol-doseur",
    kind: "TOLERANCE",
    version: "1.0.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    category: "DISPOSITIFS_MEDICAUX",
    // R03AC : bêta-2 mimétiques inhalés ; R03BA : corticoïdes inhalés. L'ATC ne
    // distingue pas l'aérosol-doseur de la poudre à inhaler : la question le fait.
    atcPrefixes: ["R03AC", "R03BA"],
    therapeuticClasses: ["Bêta-2 mimétique inhalé", "Corticoïde inhalé", "Corticostéroïde inhalé"],
    sideEffectTriggers: [],
    question: "Le traitement s'inhale-t-il avec un aérosol-doseur (flacon que l'on déclenche en appuyant), et non avec une poudre ?",
    confirmedReasonTemplate: "Aérosol-doseur confirmé ({drug}) : une chambre d'inhalation peut aider quand le déclenchement et l'inspiration se coordonnent mal, et chez le jeune enfant.",
    basePriority: 62,
    matchingTags: ["chambre d'inhalation"],
    excludeTags: [],
    // La chambre se choisit selon l'âge : avec masque pour un jeune enfant, avec
    // embout ensuite. Un adolescent ou un adulte ne reçoit pas une chambre de nourrisson.
    // Chaque motif d'âge est ANCRÉ sur la chambre : « masque » ou « bébé » tout seuls
    // reconnaissaient un masque FFP2, une pochette ou un kit de nébuliseur adulte, et la
    // préférence suffisait à les faire passer pour une chambre (scoring.ts : un bonus de
    // préférence ne s'ajoute plus sans étiquette commune, mais le motif doit rester exact).
    productPreferFor: (patient) => chamberPreferFor(patient.ageYears),
    productExcludeFor: (patient) => chamberExcludeFor(patient.ageYears),
    benefits: ["Aide si le geste est difficile à coordonner", "Avec masque pour un jeune enfant", "Inspirer après chaque déclenchement"],
    shortReasonTemplate: "Aérosol-doseur possible ({drug}) : une chambre d'inhalation aide à coordonner le geste.",
    rationaleTemplate:
      "Si {drug} se prend avec un aérosol-doseur, le geste demande de coordonner le déclenchement et l'inspiration. Le résumé des caractéristiques du produit indique une chambre d'inhalation en cas de mauvaise synchronisation main-poumon, et les nourrissons et jeunes enfants peuvent en bénéficier avec un masque facial. Une poudre à inhaler n'est pas concernée.",
    counterScriptTemplate:
      "« Avec {drug}, déclencher le spray et inspirer en même temps n'est pas toujours simple. {product} peut vous aider : le spray s'y déclenche, puis vous inspirez calmement, tout de suite après. Pour un jeune enfant, avec un masque. »",
    patientReasonTemplate:
      "Avec votre traitement en spray ({drug}), la chambre d'inhalation peut faciliter la prise : {product} reçoit le spray, puis vous inspirez calmement.",
    clinicalContext:
      "RCP des aérosols-doseurs (Ventoline, Flixotide) : chambre d'inhalation indiquée en cas de mauvaise synchronisation main/poumon ; nourrissons et jeunes enfants : chambre munie d'un masque facial (Ventoline). Poudre à inhaler : cette règle ne s'applique pas.",
    safetyNotes: ["Inhaler immédiatement après chaque déclenchement du spray.", "Poudre à inhaler : pas de chambre d'inhalation."],
  },
  {
    key: "head-lice-comb",
    title: "Peigne à poux avec un traitement antipoux",
    kind: "COMFORT",
    version: "1.0.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    category: "DISPOSITIFS_MEDICAUX",
    // P03A regroupe aussi les traitements de la gale : la question les écarte.
    atcPrefixes: ["P03A"],
    therapeuticClasses: ["Antiparasitaire externe", "Pédiculicide", "Antipoux"],
    sideEffectTriggers: [],
    question: "Le traitement est-il destiné à des poux de tête (et non à de la gale) ?",
    confirmedReasonTemplate: "Poux de tête confirmés sous {drug} : le peigne à poux complète le produit antipoux.",
    basePriority: 60,
    matchingTags: ["peigne anti-poux"],
    excludeTags: [],
    // Ni lotion ou coffret (le traitement est déjà prescrit), ni peigne électrique :
    // la source ne cite que le peigne à poux, fin et rigide.
    // Les fichiers de stock abrègent : « Sol », « Spr », « Hle », « LOT », « SH ». Un coffret
    // « lotion + peigne » (PARANIX Sol antipoux Hle ess Spr/100ml+peigne, POUXIT XF LOT 100ML+PEIGNE)
    // est un second antipoux, pas un peigne : un peigne n'a ni volume ni « + peigne » dans son nom.
    productExclude: [
      String.raw`lotion`, String.raw`shampo`, String.raw`spray`, String.raw`mousse`, String.raw`solution`, String.raw`creme`, String.raw`emulsion`, String.raw`huile`,
      String.raw`\bgel\b`, String.raw`coffret`, String.raw`\bkit\b`, String.raw`electri`, String.raw`electron`, String.raw`ultrason`,
      String.raw`\b(?:lot|sol|spr|hle|sh|shp|shamp|mse|cr)\b`,
      String.raw`\d+ ?(?:ml|g)\b`,
      String.raw`\+ ?peigne|peigne ?\+`,
    ],
    benefits: ["Sur cheveux mouillés et démêlés", "Après le produit antipoux", "Contrôle des cheveux ensuite"],
    shortReasonTemplate: "Antiparasitaire externe ({drug}) : en cas de poux, on peigne les cheveux après le produit.",
    rationaleTemplate:
      "{drug} est un antiparasitaire externe. En cas de poux de tête, l'Assurance Maladie indique d'appliquer le produit, de laver les cheveux au shampoing doux après le temps de pose, puis de les peigner avec un peigne à poux, fin et rigide. Pour la gale, ce conseil ne s'applique pas.",
    counterScriptTemplate:
      "« Après {drug}, lavez les cheveux au shampoing doux, puis peignez-les mouillés et démêlés avec {product}, soigneusement : cela peut aider à retirer poux et lentes. »",
    patientReasonTemplate:
      "Après votre traitement ({drug}), {product} sert à peigner soigneusement les cheveux mouillés et démêlés, pour retirer les poux et les lentes.",
    clinicalContext:
      "Assurance Maladie, « Poux : comment s'en débarrasser ? » : produit sur cheveux secs, lavage au shampoing doux après le temps de pose, peigne à poux sur cheveux mouillés et démêlés, seconde application 7 à 10 jours plus tard. Traiter seulement si des poux vivants ont été vus. La gale ne relève pas de ce conseil.",
    safetyNotes: ["Traiter seulement si des poux vivants ont été vus : le traitement préventif est inutile.", "Seconde application du produit 7 à 10 jours plus tard."],
  },
  {
    key: "self-injection-sharps-container",
    title: "Collecteur d'aiguilles pour les injections à domicile",
    // Une obligation de collecte des déchets perforants, pas un risque du traitement : jamais SAFETY.
    kind: "TOLERANCE",
    version: "1.0.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    category: "DISPOSITIFS_MEDICAUX",
    // Insulines (A10A), analogues du GLP-1 (A10BJ), héparines de bas poids moléculaire
    // (B01AB). Un GLP-1 existe aussi en comprimé, et une héparine peut être injectée
    // par un infirmier : seule la réponse du patient décide.
    atcPrefixes: ["A10A", "A10BJ", "B01AB"],
    therapeuticClasses: ["Analogue de l'insuline", "Insuline humaine", "Analogue du GLP-1", "Agoniste du récepteur du GLP-1", "Héparine de bas poids moléculaire"],
    sideEffectTriggers: [],
    question: "Le patient s'injecte-t-il lui-même le traitement (stylo ou seringue) ?",
    confirmedReasonTemplate: "Injections à domicile confirmées ({drug}) : les aiguilles usagées sont des déchets perforants, à mettre dans un collecteur dédié.",
    basePriority: 60,
    matchingTags: ["collecteur d'aiguilles"],
    excludeTags: [],
    // Un collecteur se reconnaît à ce qu'il collecte : « collecteur » tout seul ne suffit pas.
    // Le mot de l'étiquette (« collecteur d'aiguilles ») s'apparie mot à mot au nom du produit, et
    // une préférence sur « collecteur » faisait passer un sac à urine (MEDISET COLLECTEUR URINE)
    // à 0,65 de pertinence : il était proposé pour des aiguilles usagées.
    productPrefer: [
      String.raw`dast?ri`,
      String.raw`collecteurs?\s+(?:d['’]\s?|d\s+|de\s+)?(?:aiguille|piquant|coupant|perforant)`,
      String.raw`boites? a aiguilles?(?!.*(?:stylo|insuline))`,
    ],
    productExclude: [
      String.raw`aiguilles? .*stylo`,
      String.raw`\bstylos?\b`,
      // Les autres collecteurs du rayon : urine, stomie, selles, poches, bocaux.
      String.raw`urin`,
      String.raw`stomi`,
      String.raw`\bselles?\b`,
      String.raw`poche`,
      String.raw`bocal`,
      // Tout « collecteur » qui ne dit pas ce qu'il collecte est écarté : seul un nom qui cite les
      // aiguilles, les piquants ou le DASRI sauve le produit (productPrefer).
      String.raw`^(?!.*(?:aiguille|dast?ri|piquant|coupant|perforant)).*collecteur`,
    ],
    benefits: ["Aiguilles usagées : jamais à la poubelle", "À rapporter plein à la pharmacie", "Collecte gratuite en officine"],
    shortReasonTemplate: "{drug} : quand il s'injecte à domicile, les aiguilles usagées vont dans un collecteur dédié.",
    rationaleTemplate:
      "Quand {drug} est injecté par le patient lui-même, les aiguilles et les stylos usagés sont des déchets perforants. Le code de la santé publique (articles R. 1335-8-1 et suivants) organise leur collecte : un collecteur dédié, rapporté plein à la pharmacie, qui le reprend gratuitement.",
    counterScriptTemplate:
      "« Vos aiguilles usagées ne vont jamais à la poubelle. {product} peut les recevoir ; une fois plein, vous le rapportez à la pharmacie. »",
    patientReasonTemplate:
      "Vos aiguilles et stylos usagés ({drug}) sont des déchets piquants. {product} peut les recevoir ; une fois plein, rapportez-le à la pharmacie.",
    clinicalContext:
      "Patients en autotraitement : filière des déchets d'activités de soins à risques infectieux perforants (CSP R. 1335-8-1 à R. 1335-8-7) ; collecteurs mis à disposition sans frais en officine par l'éco-organisme DASTRI, collecte gratuite en pharmacie. Ne concerne que le patient qui s'injecte lui-même.",
    safetyNotes: ["Aiguilles et stylos usagés : jamais à la poubelle ni au tri sélectif.", "Collecteur plein : à rapporter à la pharmacie."],
  },
  {
    key: "corticosteroid-oral-calcium",
    title: "Calcium sous corticothérapie orale prolongée",
    kind: "TOLERANCE",
    version: "1.0.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    category: "MINERAUX",
    // H02AB : glucocorticoïdes. La durée n'est pas sur l'ordonnance de façon fiable :
    // la recommandation vise plus de 3 mois, d'où la question.
    atcPrefixes: ["H02AB"],
    therapeuticClasses: ["Corticoïde par voie orale", "Corticoïde systémique", "Corticothérapie au long cours"],
    sideEffectTriggers: [],
    question: "Le corticoïde oral est-il prévu pour plus de 3 mois, avec une alimentation pauvre en calcium (peu de produits laitiers) ?",
    confirmedReasonTemplate: "Corticothérapie orale de plus de 3 mois ({drug}) et apports en calcium faibles : un apport en calcium peut être discuté.",
    basePriority: 54,
    // La recommandation vise plus de 3 mois : une durée connue plus courte écarte la règle (Solupred
    // 5 jours : aucune question). Durée inconnue : la question reste, c'est elle qui tranche.
    durationGate: { atcPrefixes: ["H02"], minDays: 90 },
    oralOnlyAtcPrefixes: ["H02"],
    matchingTags: ["calcium"],
    excludeTags: [],
    // Le produit visé par la recommandation est un calcium, le plus souvent associé à la vitamine
    // D3 (Calcium 500 + Vitamine D3, CACIT D3, CALCIUM VITAMINE D3 ARROW, OROCAL D3). Le dictionnaire
    // le range en vitamines (0,15 + 0,4 = 0,55, sous le seuil) : la préférence sur « calcium … D3 »
    // le porte à 0,65, car il porte bien l'étiquette « calcium ». Une vitamine D seule (UVEDOSE) n'a
    // pas ce nom : elle reste à la règle « Statut vitaminique D », jamais reprise ici.
    productPrefer: [
      String.raw`(?:calcium|cacit|orocal|calcidose|calperos|calciforte).*(?:vitamine d|vit\.? ?d\b|\bd ?3\b)`,
      String.raw`(?:vitamine d|vit\.? ?d\b|\bd ?3\b).*calcium`,
    ],
    // Les sels et injectables que le mot « calcium » seul ramenait : le citrate de bétaïne est un
    // digestif (7 jours au plus), le fluorure un produit dentaire, le chlorure et le gluconate des
    // solutés ou des perfusions, le folinate de calcium un antidote de chimiothérapie.
    productExclude: [String.raw`betaine`, String.raw`fluorure`, String.raw`chlorure`, String.raw`gluconate`, String.raw`folinate`, String.raw`injectable`, String.raw`perfusion`, String.raw`solute`, String.raw`pediakid`, String.raw`enfant`, String.raw`\bkids?\b`, String.raw`junior`, String.raw`bebe`, String.raw`bébé`],
    benefits: ["Pour la solidité des os", "Avec la vitamine D", "Selon l'alimentation"],
    shortReasonTemplate: "Corticoïde oral ({drug}) : au-delà de 3 mois, l'os se fragilise et l'apport en calcium compte.",
    rationaleTemplate:
      "Une corticothérapie orale ({drug}) de plus de 3 mois expose à l'ostéoporose cortico-induite. Les recommandations de la Société française de rhumatologie et du GRIO (2014) préconisent des apports en calcium suffisants, par l'alimentation, et une supplémentation calcique si ces apports sont insuffisants. Un apport en calcium peut donc être discuté, avec la vitamine D.",
    counterScriptTemplate:
      "« Votre corticoïde ({drug}), pris longtemps, peut fragiliser les os. Si votre alimentation apporte peu de calcium, {product} peut compléter vos apports ; parlez-en à votre médecin, avec la vitamine D. »",
    patientReasonTemplate:
      "Pris longtemps, votre corticoïde ({drug}) peut fragiliser les os. {product} peut compléter vos apports en calcium si votre alimentation en apporte peu.",
    clinicalContext:
      "SFR / GRIO, actualisation 2014 des recommandations sur la prévention et le traitement de l'ostéoporose cortico-induite (méthode HAS) : corticothérapie orale prévue pour plus de 3 mois ou reçue depuis au moins 3 mois, apports calciques suffisants par l'alimentation, supplémentation calcique si apports insuffisants, vitamine D si taux bas. Cure de moins de 3 mois : pas de conseil. RCP des sels de calcium : contre-indiqués en cas d'hypercalcémie, d'hypercalciurie avec lithiase calcique ou de calcifications tissulaires.",
    safetyNotes: [
      "Ne pas cumuler avec un autre apport de calcium déjà en cours.",
      "Contre-indiqué en cas d'hypercalcémie, de lithiase calcique ou de calcifications tissulaires.",
      "En cas d'insuffisance rénale, l'apport en calcium relève d'un avis médical.",
    ],
    // Les recommandations sont écrites pour l'adulte.
    blockedFor: (patient) =>
      patient.ageYears !== null && patient.ageYears < 18
        ? "Enfant ou adolescent : l'apport en calcium sous corticoïde relève d'un avis médical."
        : patient.renalImpairment
          ? "Insuffisance rénale déclarée : l'apport en calcium relève d'un avis médical (calcémie et calciurie à surveiller)."
          : patient.chronicConditions.some((c) => /lithiase|calculs? r[ée]na|hypercalc|n[ée]phrocalcinose/i.test(c))
            ? "Lithiase calcique ou hypercalcémie déclarée : le calcium est contre-indiqué."
            : null,
  },
  {
    key: "hypoglycemia-fast-sugar",
    title: "Sucre rapide en cas d'hypoglycémie",
    kind: "TOLERANCE",
    version: "1.0.0",
    validation: { status: "PENDING" },
    triggerMode: "CLASS_ONLY",
    category: "NUTRITION",
    // Les traitements que la source cite : insuline (A10A), sulfamides
    // hypoglycémiants (A10BB), glinides (répaglinide A10BX02, natéglinide A10BX03),
    // et les associations qui CONTIENNENT un sulfamide : metformine + sulfamide
    // (A10BD02, GLUCOVANCE), glimépiride + rosiglitazone (A10BD04), glimépiride +
    // pioglitazone (A10BD06). Les autres antidiabétiques, dont la metformine
    // seule (A10BA) et ses associations sans sulfamide, ne déclenchent pas ce conseil.
    atcPrefixes: ["A10A", "A10BB", "A10BD02", "A10BD04", "A10BD06", "A10BX02", "A10BX03"],
    therapeuticClasses: ["Analogue de l'insuline", "Insuline humaine", "Sulfamide hypoglycémiant", "Glinide"],
    sideEffectTriggers: [],
    question: "Le patient souhaite-t-il garder une source de sucre rapide sur lui (hypoglycémie) ?",
    confirmedReasonTemplate: "Traitement exposant à l'hypoglycémie ({drug}) : une source de sucre rapide à garder sur soi est conseillée par l'Assurance Maladie.",
    basePriority: 58,
    matchingTags: ["resucrage"],
    excludeTags: [],
    productExclude: [String.raw`glucagon`, String.raw`glucagen`, String.raw`injectable`, String.raw`perfusion`, String.raw`sirop`, String.raw`solute`, String.raw`sans sucre`, String.raw`light`],
    benefits: ["15 g de sucre pour se resucrer", "À garder toujours sur soi", "Ne remplace pas l'avis du médecin"],
    shortReasonTemplate: "{drug} peut provoquer une hypoglycémie : garder sur soi 15 g de sucre rapide.",
    rationaleTemplate:
      "Le traitement ({drug}) expose au risque d'hypoglycémie. L'Assurance Maladie préconise de se resucrer rapidement avec l'équivalent de 15 g de sucre (3 morceaux) et de garder toujours sur soi une source de sucre rapide. Un produit de sucre rapide peut compléter les morceaux de sucre, le jus de fruits ou le soda (non light) que la source cite.",
    counterScriptTemplate:
      "« Avec {drug}, une hypoglycémie peut arriver. Gardez toujours sur vous de quoi vous resucrer vite, environ 15 g de sucre ; {product} peut faire partie de ce que vous emportez. »",
    patientReasonTemplate:
      "Votre traitement ({drug}) peut faire baisser la glycémie. En cas de malaise, 15 g de sucre aident à la remonter vite : {product} peut faire partie de ce que vous gardez sur vous.",
    clinicalContext:
      "Assurance Maladie, « Diabète : hypoglycémie, hyperglycémie et acidocétose » : risque surtout sous sulfamides, glinides et insuline ; resucrage avec l'équivalent de 15 g de sucre (3 morceaux) ; sources de sucre rapide à garder sur soi ; les fruits et le chocolat ne sont pas efficaces. Les antidiabétiques qui ne figurent pas dans cette liste ne déclenchent pas ce conseil.",
    safetyNotes: ["Les fruits et le chocolat ne sont pas efficaces pour corriger une hypoglycémie.", "Le sucre rapide ne remplace pas la conduite à tenir donnée par le médecin."],
  },
];

/** Toutes les règles de conseil : le cœur, puis celles des documents de conseil reçus (Série 2 peau). */
export const ADVICE_RULES: AdviceRule[] = [...CORE_ADVICE_RULES, ...PAIN_ZONE_RULES, ...SKIN_SERIES_1_ADVICE_RULES, ...SKIN_SERIES_2_ADVICE_RULES, ...SKIN_SERIES_3_ADVICE_RULES, ...SKIN_SERIES_4_ADVICE_RULES, ...SKIN_SERIES_5_ADVICE_RULES];

const FALLBACKS = new Map(ADVICE_RULES.filter((rule) => rule.fallbackFor?.length).map((rule) => [rule.key, rule.fallbackFor as string[]]));

/** Les règles dont celle-ci n'est que le repli (`fallbackFor`) ; vide pour une règle qui n'en est pas un. */
export function fallbackFor(ruleKey: string): readonly string[] {
  return FALLBACKS.get(ruleKey) ?? [];
}

const VERIFIED_MEDICINES_ONLY = new Set(ADVICE_RULES.filter((rule) => rule.verifiedMedicinesOnly).map((rule) => rule.key));

/**
 * Ce produit peut-il être proposé par cette règle ? Toujours, sauf pour une règle `verifiedMedicinesOnly` : un produit de
 * l'officine portant un code CIP (3400…) — un médicament dont les conditions de délivrance ne sont pas lues — en est écarté.
 */
export function acceptsProductForRule(ruleKey: string, product: Pick<CatalogProduct, "origin" | "ean">): boolean {
  if (!VERIFIED_MEDICINES_ONLY.has(ruleKey)) return true;
  return !(product.origin === "PHARMACY_CATALOG" && /^3400/.test(product.ean ?? ""));
}

const norm = (value: string) => value.toLowerCase().trim();

/** Les familles ATC d'usage local : peau, œil, oreille, voie vaginale, bouche, nez, gorge. */
// M02 : les topiques des douleurs articulaires et musculaires (Niflugel, Voltarène Emulgel, Flector patch).
const LOCAL_ATC_PREFIXES = ["D", "S01", "S02", "S03", "G01", "A01", "R01", "R02", "M02"];
/** Ce que porte le nom d'une forme locale quand le code ATC manque (classification sans code). */
const LOCAL_FORM = /\b(cr[eè]me|pommade|gel|collyre|auriculaire|ovule|nasal|lotion|cutan[ée]e?|topique|bain de bouche|gingival)\b/i;

/** Un médicament appliqué sur place : il n'agit pas sur la flore intestinale ou vaginale. */
function isLocalDrug(drug: { drugName: string; officialName?: string | null; knowledge?: { atcCode?: string | null; form?: string | null } | null }): boolean {
  const atc = drug.knowledge?.atcCode ?? "";
  if (atc) return LOCAL_ATC_PREFIXES.some((prefix) => atc.startsWith(prefix));
  return LOCAL_FORM.test(`${drug.drugName} ${drug.officialName ?? ""} ${drug.knowledge?.form ?? ""}`);
}

/**
 * La classe d'un médicament (écrite par le catalogue ou par le modèle) contient-elle ce terme — et non sa négation ?
 * « Antalgique antipyrétique non opioïde » nomme un opioïde dans le texte, mais dit le contraire : le Doliprane ne doit
 * pas déclencher la règle de la constipation sous opioïde. Un « non », « sans » ou « pas d' » juste avant le terme l'annule.
 */
export function classNames(therapeuticClass: string, term: string): boolean {
  const text = norm(therapeuticClass);
  const wanted = norm(term);
  if (!wanted) return false;
  for (let at = text.indexOf(wanted); at !== -1; at = text.indexOf(wanted, at + 1)) {
    const before = text.slice(Math.max(0, at - 12), at);
    if (!/\b(non|sans|pas|aucun)[\s'’-]+(d[eu']\s*|d’\s*)?$/.test(before)) return true;
  }
  return false;
}

/**
 * « BÉCLOMÉTASONE (DIPROPIONATE DE) » → « BÉCLOMÉTASONE ». Le sel n'apporte
 * rien à une raison lue en une seconde, et il double la longueur de la ligne.
 */
/**
 * La substance telle qu'on la lit au comptoir : sans le sel ni l'hydrate.
 * « CHLORHYDRATE DE VALACICLOVIR » se lit « VALACICLOVIR », « LÉVOTHYROXINE
 * SODIQUE » se lit « LÉVOTHYROXINE ».
 */
function shortSubstance(value: string | null | undefined): string | null {
  if (!value) return null;
  const SALT_PREFIX = /^(chlorhydrate|dichlorhydrate|sulfate|acetate|acétate|maleate|maléate|mesilate|mésilate|tartrate|citrate|bromhydrate|fumarate|hemifumarate|hémifumarate|succinate|besilate|bésilate|phosphate|nitrate|carbonate|gluconate|diglusonate|digluconate|lactate|oxalate|valerate|valérate|propionate|dipropionate|sodium|potassium|calcium|magnesium|magnésium)\s+(d[e']\s*|de\s+l'\s*)?/i;
  const SALT_SUFFIX = /\s+(sodique|potassique|calcique|magnesique|magnésique|monosodique|disodique|sodium|potassium|magnesium|magnésium|monohydrate|monohydraté|monohydratee|monohydratée|dihydrate|dihydraté|dihydratee|dihydratée|trihydrate|trihydraté|trihydratee|trihydratée|hemihydrate|hémihydraté|hemihydratee|hémihydratée|anhydre|micronise|micronisé|micronisee|micronisée)\b/gi;
  // Les accents sont retirés avant de reconnaître le sel : « DIHYDRATÉE » ne
  // se lit pas « dihydratee » pour une expression régulière, et on obtenait
  // « AZITHROMYCINEE ». Au comptoir, la DCI en capitales sans accent se lit.
  const cleaned = value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s*\([^)]*\)\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(SALT_PREFIX, "")
    .replace(SALT_SUFFIX, "")
    .trim();
  return cleaned || value.trim() || null;
}

/**
 * Vrai si la durée CONNUE du traitement est inférieure au seuil de la règle, pour un médicament
 * dont le code ATC porte l'un des préfixes de `durationGate`. Durée absente, nulle ou invalide :
 * faux, la règle reste. Autre préfixe ATC : faux, la durée de cette boîte n'est pas celle d'un
 * traitement osseux au long cours.
 */
function isTooShortForRule(rule: AdviceRule, atcCode: string, durationDays: number | null | undefined): boolean {
  const gate = rule.durationGate;
  if (!gate) return false;
  if (typeof durationDays !== "number" || !Number.isFinite(durationDays) || durationDays <= 0) return false;
  if (!gate.atcPrefixes.some((prefix) => atcCode.startsWith(prefix))) return false;
  return durationDays < gate.minDays;
}

/** Vrai si la ligne porte l'un des préfixes `oralOnlyAtcPrefixes` et que sa forme, connue, n'est pas à avaler. */
function isNonOralForRule(rule: AdviceRule, atcCode: string, drug: { drugName: string; officialName?: string | null; knowledge?: { form?: string | null } | null }): boolean {
  if (!rule.oralOnlyAtcPrefixes?.some((prefix) => atcCode.startsWith(prefix))) return false;
  const routes = drugRoutesOf({ form: drug.knowledge?.form ?? null, name: `${drug.drugName} ${drug.officialName ?? ""}` });
  return routes.size > 0 && !routes.has("ORAL");
}

/**
 * Détermine les opportunités pertinentes pour un traitement donné.
 * Aucun produit n'est consulté à ce stade — c'est volontaire.
 */
export function detectAdviceOpportunities(params: {
  drugs: {
    lineIndex: number;
    drugName: string;
    knowledge: DrugKnowledge | null;
    /**
     * Nom officiel de la spécialité, quand la ligne a été rattachée au
     * catalogue national. On le préfère au texte du prescripteur pour nommer
     * le déclencheur : « AMODEX 1 g » est vérifiable, « Amoxicilline 1 g » est
     * une transcription.
     */
    officialName?: string | null;
    /**
     * Substance active publiée. C'est elle qui nomme le déclencheur dans la
     * raison courte : « AMOXICILLINE » se lit d'un coup d'œil au comptoir, là
     * où « AMOXICILLINE ARROW 1 g, comprimé dispersible » fait une ligne à lui
     * seul.
     */
    officialSubstance?: string | null;
    /**
     * Durée du traitement écrite sur l'ordonnance, en jours, quand elle est connue. Elle ne sert
     * qu'aux règles qui portent une `durationGate` : une durée absente n'écarte jamais rien.
     */
    durationDays?: number | null;
  }[];
  patient: PatientContext;
  /**
   * Les besoins identifiés par la compréhension du traitement, déjà validés
   * par le domaine. Ils ne remplacent pas la couche éditoriale : ils
   * s'ajoutent à elle, et une règle ne s'en sert que si elle l'a déclaré.
   */
  needs?: IdentifiedNeed[];
  /**
   * Les règles que l'équipe PharmaBoost a supprimées depuis la console (voir `central-advice.ts`) : elles ne se déclenchent
   * jamais, dans aucune officine.
   */
  disabledRuleKeys?: ReadonlySet<string>;
  /**
   * Les conseils de la console de PharmaBoost (central-advice.ts) : un conseil AJOUTÉ s'ajoute aux règles du code ; une règle du
   * code MODIFIÉE (même clé) remplace la règle d'origine, garde-fous du code compris (central-advice-edit.ts).
   */
  extraRules?: AdviceRule[];
  /** L'ordre des conseils choisi par famille de médicaments dans la console (priority-ranking.ts). */
  priorityRankings?: PriorityRankings;
}): AdviceOpportunityResult[] {
  const { drugs, patient, needs = [], disabledRuleKeys, extraRules = [], priorityRankings = {} } = params;
  const byKey = new Map<string, AdviceOpportunityResult>();
  const edited = new Map(extraRules.map((rule) => [rule.key, rule]));
  const codeKeys = new Set(ADVICE_RULES.map((rule) => rule.key));
  const allRules = [...ADVICE_RULES.map((rule) => edited.get(rule.key) ?? rule), ...extraRules.filter((rule) => !codeKeys.has(rule.key))];

  // Les règles qu'un conseil écrit pour un médicament fait taire, médicament par médicament (`silences`).
  const silencedByLine = new Map<number, Set<string>>();
  for (const rule of allRules) {
    if (!rule.silences?.length || disabledRuleKeys?.has(rule.key)) continue;
    for (const drug of drugs) {
      const atc = drug.knowledge?.atcCode ?? "";
      if (!atc || !rule.atcPrefixes.some((prefix) => atc.startsWith(prefix))) continue;
      silencedByLine.set(drug.lineIndex, new Set([...(silencedByLine.get(drug.lineIndex) ?? []), ...rule.silences]));
    }
  }
  const silenced = (rule: AdviceRule, lineIndex: number) => silencedByLine.get(lineIndex)?.has(rule.key) === true;

  for (const rule of allRules) {
    if (disabledRuleKeys?.has(rule.key)) continue;
    const triggers: {
      lineIndex: number;
      drugName: string;
      officialName: string;
      shortLabel: string;
    }[] = [];
    let matchStrength = 0;

    for (const drug of drugs) {
      const knowledge = drug.knowledge;
      if (!knowledge || silenced(rule, drug.lineIndex)) continue;

      const atc = knowledge.atcCode ?? "";
      // Une règle plus précise s'en charge (voir `excludeAtcPrefixes`).
      if (rule.excludeAtcPrefixes?.some((prefix) => atc.startsWith(prefix))) continue;
      if (rule.systemicOnly && isLocalDrug(drug)) continue;
      const therapeuticClass = norm(knowledge.therapeuticClass ?? "");
      const sideEffects = knowledge.commonSideEffects.map(norm);

      const atcHit = rule.atcPrefixes.some((prefix) => atc.startsWith(prefix));
      // Une famille officielle (Open Medic) parle par son code. Son libellé est un intitulé de l'arbre ATC, pas une
      // classe écrite pour nos règles : « antibiotiques a usage topique » (Fucidine crème) ouvrirait la règle des
      // probiotiques sous antibiotique, « biguanides et amidines » (chlorhexidine) celle du pied diabétique.
      const classHit = knowledge.origin !== "OFFICIAL_ATC" && rule.therapeuticClasses.some((c) => classNames(therapeuticClass, c));
      const sideEffectHit = rule.sideEffectTriggers.some((trigger) =>
        sideEffects.some((effect) => effect.includes(norm(trigger))),
      );

      const classHitAny = atcHit || classHit;

      // Une cure plus courte que celle que la règle suppose n'ouvre pas la règle (corticoïde de
      // 5 jours et ostéoporose). Une durée inconnue ou un autre préfixe : la règle reste.
      if (classHitAny && isTooShortForRule(rule, atc, drug.durationDays)) continue;
      if (classHitAny && isNonOralForRule(rule, atc, drug)) continue;

      // Une règle qui affirme quelque chose sur la classe du médicament ne peut
      // pas se déclencher sur un simple effet indésirable partagé : cela
      // produirait une justification fausse (« Amoxicilline est une
      // supplémentation martiale »).
      const triggered =
        rule.triggerMode === "CLASS_ONLY"
          ? classHitAny
          : classHitAny || sideEffectHit;

      if (!triggered) continue;
      if (!passesNameGate(rule.nameGate, drug.drugName, drug.officialName)) continue;

      triggers.push({
        lineIndex: drug.lineIndex,
        // Ce qu'on DIT au patient est le nom écrit sur son ordonnance — celui
        // qu'il lira sur la boîte — pas la dénomination officielle complète.
        drugName: drug.drugName,
        officialName: drug.officialName || drug.drugName,
        shortLabel: shortSubstance(drug.officialSubstance) || drug.officialName || drug.drugName,
      });
      // Un code ATC est un signal plus fort qu'une correspondance textuelle.
      matchStrength = Math.max(
        matchStrength,
        atcHit ? 1 : classHit ? 0.8 : 0.6,
      );
    }

    // Le besoin compris par l'IA. Il nomme les lignes qui le motivent ; à
    // défaut, tout le traitement. Il ne pèse pas plus qu'une classe : sa
    // force suit la confiance validée, jamais au-delà d'un code ATC.
    const need =
      rule.needTriggers && rule.needTriggers.length > 0
        ? (needs.find((candidate) => rule.needTriggers!.includes(candidate.key)) ?? null)
        : null;

    if (need && triggers.length === 0) {
      const cited = drugs.filter((drug) => need.lineIndexes.includes(drug.lineIndex));
      // Une durée connue et trop courte écarte aussi le besoin compris par l'IA (`durationGate`).
      const pool = (cited.length > 0 ? cited : drugs).filter(
        (drug) =>
          !isTooShortForRule(rule, drug.knowledge?.atcCode ?? "", drug.durationDays) &&
          !isNonOralForRule(rule, drug.knowledge?.atcCode ?? "", drug) &&
          !rule.excludeAtcPrefixes?.some((prefix) => (drug.knowledge?.atcCode ?? "").startsWith(prefix)) &&
          !(rule.systemicOnly && isLocalDrug(drug)) &&
          // Le texte nomme la classe : un médicament dont la classe est connue et n'est pas la sienne n'y entre jamais.
          !(rule.namesDrugClass && drug.knowledge?.atcCode && !rule.atcPrefixes.some((prefix) => drug.knowledge!.atcCode!.startsWith(prefix))) &&
          !silenced(rule, drug.lineIndex),
      );
      for (const drug of pool) {
        triggers.push({
          lineIndex: drug.lineIndex,
          drugName: drug.drugName,
          officialName: drug.officialName || drug.drugName,
          shortLabel: shortSubstance(drug.officialSubstance) || drug.officialName || drug.drugName,
        });
      }
      matchStrength = Math.max(matchStrength, 0.6 + 0.4 * need.confidence);
    }

    if (triggers.length === 0) continue;

    // Le produit de la règle est déjà sur la vente (`blockedWhenSaleHas`) : lu sur TOUTES les lignes.
    const saleBlock = rule.blockedWhenSaleHas && drugs.some((drug) => rule.blockedWhenSaleHas!.atcPrefixes.some((prefix) => (drug.knowledge?.atcCode ?? "").startsWith(prefix)))
      ? rule.blockedWhenSaleHas.reason
      : null;
    const blockReason = rule.blockedFor?.(patient) ?? saleBlock;
    const adjustment = rule.adjustPriority?.(patient) ?? 0;

    // La nature du conseil borne sa priorité : un conseil de sécurité ne peut
    // jamais descendre sous un conseil de confort, quelles que soient la force
    // de correspondance et les ajustements liés au contexte patient.
    const raw = Math.round(rule.basePriority * matchStrength + adjustment);
    const priority = Math.max(
      PRIORITY_FLOOR[rule.kind],
      Math.min(PRIORITY_CEILING[rule.kind], raw),
    );

    // Les motifs qui dépendent du patient (un nourrisson reçoit un vrai
    // soluté de réhydratation) s'ajoutent aux motifs fixes de la règle.
    const patientPrefer = rule.productPreferFor?.(patient) ?? [];
    const patientExclude = rule.productExcludeFor?.(patient) ?? [];
    // Les formules que le CONTEXTE fait préférer (`contextPrefer`), lues sur les médicaments qui ont ouvert la règle : elles
    // passent devant celles de la règle.
    const triggerAtcs = drugs.filter((drug) => triggers.some((t) => t.lineIndex === drug.lineIndex)).map((drug) => drug.knowledge?.atcCode ?? "");
    const contextPrefer = (rule.contextPrefer ?? [])
      .filter((context) => triggerAtcs.some((atc) => context.atcPrefixes.some((prefix) => atc.startsWith(prefix))))
      .flatMap((context) => context.productPrefer);
    // Une formule de CONTEXTE ne lève jamais une exclusion fixe de la règle (un motif préféré en lève une, matching.ts) :
    // « COLLYRE … ALLERGIES » n'est pas une hygiène nasale « allergie ». Elle refuse d'abord ces exclusions.
    const contextGuarded = (patterns: string[], fixedExclude: string[]) =>
      fixedExclude.length === 0 ? patterns : patterns.map((pattern) => String.raw`^${fixedExclude.map((exclude) => String.raw`(?!.*?(?:${exclude}))`).join("")}(?=.*?(?:${pattern}))`);
    // Une exclusion due au PATIENT (un enfant, une grossesse) est absolue : aucune formule préférée ne la lève — un motif
    // préféré lève une exclusion fixe (matching.ts), et « AROMAFORCE », préféré quand le nez est bouché, reviendrait alors
    // chez un enfant de 2 ans malgré ses huiles essentielles.
    // Jamais une brosse à dents pour un conseil qui n'en parle pas (Donna, 5 déc. 2026) : exclusion absolue comme celles du
    // patient, aucun motif préféré ne la lève. Une routine garde ses étapes : le produit y est choisi étape par étape.
    const formExclusions = rule.routine ? [] : formExclusionsFor(rule.title, rule.shortReasonTemplate, rule.counterScriptTemplate, rule.patientReasonTemplate);
    const absoluteExclude = [...patientExclude, ...formExclusions];
    const guarded = (patterns: string[]) =>
      absoluteExclude.length === 0 ? patterns : patterns.map((pattern) => String.raw`^(?!.*(?:${absoluteExclude.join("|")}))(?=.*?(?:${pattern}))`);
    const variants: { suffix: string; tags: string[]; exclude: string[]; prefer: string[]; routine: AdviceOpportunityResult["routine"]; category?: ProductCategoryCode }[] = rule.routine
      ? rule.routine.steps.map((step, index) => ({
          suffix: `:${step.key}`,
          tags: step.matchingTags,
          exclude: [...(rule.productExclude ?? []), ...(step.productExclude ?? []), ...patientExclude],
          prefer: guarded([...contextGuarded(contextPrefer, [...(rule.productExclude ?? []), ...(step.productExclude ?? [])]), ...(step.productPrefer ?? rule.productPrefer ?? []), ...patientPrefer]),
          routine: {
            key: rule.key,
            title: rule.routine!.title,
            stepKey: step.key,
            stepLabel: step.label,
            stepIndex: index,
            stepCount: rule.routine!.steps.length,
            benefit: step.benefit,
            ...(rule.routine!.perStepBrands ? { perStepBrands: true, brand: step.brand ?? null, ean: step.ean ?? null, ...(rule.routine!.brandOnly && step.brand ? { brandOnly: true } : {}) } : {}),
            ...(rule.routine!.minSteps ? { minSteps: rule.routine!.minSteps } : {}),
          },
          category: step.category,
        }))
      : [{ suffix: "", tags: rule.matchingTags, exclude: [...(rule.productExclude ?? []), ...patientExclude, ...formExclusions], prefer: guarded([...contextGuarded(contextPrefer, rule.productExclude ?? []), ...(rule.productPrefer ?? []), ...patientPrefer]), routine: null }];

    for (const variant of variants) byKey.set(rule.key + variant.suffix, {
      key: rule.key + variant.suffix,
      kind: rule.kind,
      category: variant.category ?? rule.category,
      title: rule.title,
      benefits: rule.benefits ?? [],
      routine: variant.routine,
      // Le pharmacien lit la dénomination officielle : elle est vérifiable.
      rationale: rule.rationaleTemplate.replace(
        "{drug}",
        [...new Set(triggers.map((t) => t.officialName))].join(", "),
      ),
      shortReason: rule.shortReasonTemplate.replaceAll(
        "{drug}",
        [...new Set(triggers.map((t) => t.shortLabel))].join(", "),
      ),
      // `{product}` reste en attente : à ce stade le catalogue n'a pas encore
      // été consulté, et c'est précisément la garantie qu'on veut conserver.
      counterScriptTemplate: rule.counterScriptTemplate.replaceAll(
        "{drug}",
        [...new Set(triggers.map((t) => t.drugName))].join(", "),
      ),
      patientReasonTemplate: rule.patientReasonTemplate.replaceAll(
        "{drug}",
        [...new Set(triggers.map((t) => t.drugName))].join(", "),
      ),
      clinicalContext: rule.clinicalContext,
      safetyNotes: rule.safetyNotes,
      populations: rule.populations ?? [],
      priority,
      isBlocked: blockReason !== null,
      blockReason,
      matchingTags: variant.tags,
      excludeTags: rule.excludeTags,
      productExclude: variant.exclude,
      productPrefer: variant.prefer,
      companion: rule.companion ?? null,
      triggeredBy: triggers.map((t) => ({ lineIndex: t.lineIndex, drugName: t.drugName })),
      ruleKey: rule.key,
      ruleVersion: rule.version,
      // `{drug}` est remplacé ici comme dans les autres textes de la règle : la raison confirmée se lit sur la carte.
      confirmedReason: rule.confirmedReasonTemplate?.replaceAll("{drug}", [...new Set(triggers.map((t) => t.shortLabel))].join(", ")) ?? null,
      question: rule.question ?? null,
      requiresConfirmation: Boolean(rule.question),
      needKey: need?.key ?? null,
      aiJustification: need?.justification ?? null,
    });
  }

  const sorted = [...byKey.values()].sort((a, b) => b.priority - a.priority);
  return applyPriorityRankings(sorted, drugs.map((drug) => ({ lineIndex: drug.lineIndex, atcCode: drug.knowledge?.atcCode ?? null })), priorityRankings);
}
