import type { ProductCategoryCode } from "@/core/ai/types";
import { VIGILANCE_TAGS } from "../ai/engines/vigilance";
import { ADVICE_RULES } from "@/core/ai/engines/advice";

/**
 * Comprendre ce qu'un produit EST, dans les termes que le moteur de conseil
 * comprend.
 *
 * Le moteur rapproche un besoin (« tolérance digestive pendant
 * l'antibiothérapie ») d'un produit par sa catégorie et par un vocabulaire
 * fermé — celui des règles de conseil. Un fichier de stock, lui, dit « ULTRA-
 * LEVURE 200MG GELULE B/30 » ou « PHYSIOMER SPRAY 135ML » : sans traduction,
 * aucune de ces lignes ne rejoint jamais un besoin, et le comptoir affiche
 * « rien à proposer » devant un rayon plein.
 *
 * Ce module fait cette traduction sans modèle, par dictionnaire : c'est la
 * première passe, déterministe, testée, qui couvre l'essentiel d'un rayon de
 * conseil. Le modèle n'intervient qu'ensuite, sur ce que le dictionnaire n'a
 * pas su ranger, et ne peut choisir QUE dans ce même vocabulaire.
 */

/** Le vocabulaire fermé : toutes les étiquettes que les règles de conseil connaissent. */
export const ADVICE_VOCABULARY: readonly string[] = [
  ...new Set([
    ...ADVICE_RULES.flatMap((rule) => [
      ...rule.matchingTags,
      ...(rule.routine?.steps.flatMap((step) => step.matchingTags) ?? []),
    ]).map((tag) => tag.toLowerCase()),
    // Les vigilances reconnaissent les compléments à écarter ou à espacer.
    ...VIGILANCE_TAGS,
  ]),
].sort();

export const CLASSIFICATION_SOURCES = ["HEURISTIC", "AI", "PHARMACIST"] as const;
export type ClassificationSource = (typeof CLASSIFICATION_SOURCES)[number];

export type ProductClassificationResult = {
  category: ProductCategoryCode;
  /** Étiquettes prises dans `ADVICE_VOCABULARY`. Vide : le produit est rangé mais ne répond à aucune règle. */
  tags: string[];
  confidence: number;
  source: ClassificationSource;
  /** Règles de conseil que ce produit peut servir. Pour l'explication, jamais pour décider. */
  ruleKeys: string[];
};

export function normalizeProductText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

type Pattern = {
  test: RegExp;
  category: ProductCategoryCode;
  /** Étiquettes du vocabulaire des règles. */
  tags: string[];
  ruleKeys: string[];
  confidence: number;
};

/**
 * Le dictionnaire. Chaque motif est testé sur le texte normalisé (minuscules,
 * sans accents, ponctuation remplacée par des espaces). Les motifs des règles
 * de conseil viennent d'abord ; les catégories génériques ensuite.
 *
 * Les marques citées sont des exemples courants du rayon de conseil français ;
 * elles ne sont ni exhaustives ni recommandées : elles servent à reconnaître
 * ce que le titulaire a déjà en rayon.
 */
const PATTERNS: Pattern[] = [
  {
    // Jamais un soin de la peau d'une marque de probiotiques : « LACTIBIANE TOPIC AD » (émollient de la peau atopique) était
    // rangé ici et proposé avec un laxatif (fondateur, 22 oct. 2026). Il va aux émollients.
    // Ni un probiotique de la BOUCHE (« LACTIBIANE BUCCODENTAIRE », flore buccale) proposé avec un laxatif (Macrogol, fondateur
    // 5 nov. 2026), ni un probiotique INTIME (« LACTIBIANE CND ») : la marque ne fait pas l'usage, la flore visée le fait.
    test: /^(?!.*\b(topic|creme|baume|emollient|lait corps|gel douche|huile lavante|stick levres|bucco\w*|buccal\w*|dentaires?|gingiv\w*|bouche|halitose|intima|intime|vaginal\w*|cnd|gyn\w*)\b).*\b(probioti|prebioti|levure(?! de riz)|ultra ?levure|lactobacil|bifidobact|saccharomyces|flore intestinale|ferments? lactiques?|lactibiane|ergyphilus|smebiocta|bion ?3|probiolog|lactéol|lacteol|enterogermina|alflorex|imgalt)/,
    category: "PROBIOTIQUES",
    tags: ["probiotique", "flore intestinale", "tolérance digestive"],
    ruleKeys: ["digestive-tolerance-antibiotics"],
    confidence: 0.9,
  },
  {
    // Les probiotiques de la BOUCHE (flore buccale) : de l'hygiène bucco-dentaire, jamais la flore intestinale (fondateur, 5 nov. 2026).
    test: /\b(lactibiane bucco\w*|bucco ?dentaire|probiotiques? buccal\w*|flore buccale|blis ?k12)\b/,
    category: "HYGIENE",
    // Plus d'étiquette d'usage (10 déc. 2026) : « hygiène bucco-dentaire » faisait proposer un dentifrice comme substitut salivaire.
    tags: [],
    ruleKeys: [],
    confidence: 0.92,
  },
  {
    // Les soins de la peau atopique d'une marque de probiotiques (Lactibiane Topic AD) : émollients, sûrs de leur rang
    // (assez confiants pour corriger une catégorie « probiotiques » posée à tort au rafraîchissement des étiquettes).
    test: /\b(lactibiane topic|topic ad)\b/,
    category: "DERMOCOSMETIQUE",
    tags: ["hydratation", "peau sensible", "émollient", "apaisant"],
    ruleKeys: ["hydration-dermato-topical"],
    confidence: 0.9,
  },
  {
    test: /\b(physiomer|sterimar|prorhinel|humer|rhinomer|marimer|eau de mer|serum physio|serum phy|physiologique|lavage nasal|spray nasal|solution nasale|hygiene nasale|dosettes? nasales?|nasal|rhino ?horn|respimer)/,
    category: "SOINS",
    tags: ["nez", "nasal", "lavage", "eau de mer", "orl", "spray nasal"],
    ruleKeys: ["nasal-hygiene-orl"],
    confidence: 0.88,
  },
  {
    test: /\b(pastilles?|gorge|strepsils|drill|lysopaine|lysopaïne|humex mal de gorge|maxilase|hexaspray|colludol|propolis|spray gorge|angispray|gommes? ?gorge)/,
    category: "SOINS",
    tags: ["gorge", "irritation", "orl", "pastilles", "miel"],
    ruleKeys: ["sore-throat-orl", "cough-throat-comfort"],
    confidence: 0.82,
  },
  {
    // Le miel seul : un adoucissant de la gorge, pas une pastille.
    test: /\b(miel de thym|miel de manuka|\bmiel\b)/,
    category: "SOINS",
    tags: ["gorge", "miel", "irritation", "orl"],
    ruleKeys: ["sore-throat-orl", "cough-throat-comfort"],
    confidence: 0.75,
  },
  {
    test: /\b(sirop (pour la |contre la )?toux|toux|antitussif|prospan|helicidine|bronchokod|thym|lierre|hedera|petit houx|drosera|toplexil|humex toux|clarix)/,
    category: "SOINS",
    tags: ["toux", "gorge", "miel", "irritation"],
    ruleKeys: ["cough-throat-comfort"],
    confidence: 0.8,
  },
  {
    test: /\b(thermometre|thermomètre|thermo ?flash|thermometer)/,
    category: "DISPOSITIFS_MEDICAUX",
    tags: ["thermomètre", "fièvre", "mesure"],
    ruleKeys: ["fever-thermometer"],
    confidence: 0.95,
  },
  {
    test: /\b(rehydratation|réhydratation|adiaril|viatol|fanolyte|hydranova|sels? de rehydratation|\bsro\b|\bors\b|solution de rehydratation|picolite|novalac hydranova)/,
    category: "NUTRITION",
    tags: ["réhydratation", "diarrhée", "sels minéraux"],
    ruleKeys: ["rehydration-digestive"],
    confidence: 0.9,
  },
  {
    test: /\b(collyre|larmes? artificielles?|lavage oculaire|dacryoserum|dacryo|hylo|optone|innoxa|vismed|thealoz|yeux|oculaire|ophtalmi|opticalm|unidoses? (ophtalmiques?|yeux))/,
    category: "SOINS",
    tags: ["yeux", "oculaire", "collyre", "lavage", "larmes"],
    ruleKeys: ["eye-irritation-allergy"],
    confidence: 0.86,
  },
  {
    // Un collyre contre l'allergie, par son libellé (« COLLYRE … ALLERGIES », « … ANTIHISTAMINIQUE OPHT ») : il sert le
    // collyre anti-allergique, dont le lavage n'est que le repli. Pas un soin du contour des yeux ni un démaquillant.
    test: /^(?!.*(creme|\bcr\b|contour|demaquill|maquill|mascara|lingette|baume|nasal|\bnez\b|rhin))(?=.*(collyre|\bopht|oculaire|unidoses? (ophtalmiques?|yeux)))(?=.*(allerg|antihistamin))/,
    category: "SOINS",
    tags: ["yeux", "oculaire", "collyre", "anti-allergique", "allergie"],
    ruleKeys: ["eye-allergy-antiallergic-drops"],
    confidence: 0.95,
  },
  {
    test: /\b(bouche seche|bouche sèche|artisial|aequasyal|xerostom|bioxtra|biotene|salive|substitut salivaire|hydratant buccal)/,
    category: "HYGIENE",
    tags: ["bouche sèche", "salive"],
    ruleKeys: ["dry-mouth-hygiene"],
    confidence: 0.88,
  },
  {
    test: /\b(bain de bouche|bains? de bouche|eludril|paroex|alodont|listerine|elgydium bain|meridol bain|rincage buccal|rinçage buccal|solution buccale|antiseptique buccal|chlorhexidine bain)/,
    category: "HYGIENE",
    tags: ["bain de bouche", "rinçage", "bucco-dentaire"],
    ruleKeys: ["mouth-rinse-inhaled-corticosteroid"],
    confidence: 0.9,
  },
  {
    test: /\b(magnesium|magnésium|mag ?2|magnevie|magnespasmyl|magne ?b6|magnesium marin)/,
    category: "MAGNESIUM",
    tags: ["magnésium", "fatigue", "crampes", "vitamine b6"],
    ruleKeys: ["magnesium-fatigue"],
    confidence: 0.9,
  },
  {
    test: /\b(vitamine? ?d ?3?\b|vit ?d3?\b|uvedose|zymad|zyma ?d\b|cholecalciferol|colecalciferol|adrigyl|sterogyl|dedrogyl)/,
    category: "VITAMINES",
    tags: ["vitamine d", "os", "calcium"],
    ruleKeys: ["vitamin-d-elderly"],
    confidence: 0.88,
  },
  {
    test: /\b(gaviscon|maalox|rennie|gelox|moxydar|antiacide|anti ?acide|brulures? d ?estomac|estomac|gastri|reflux|smecta|alginate|phosphalugel|xolaam)/,
    category: "SOINS",
    tags: ["confort gastrique", "estomac", "digestion"],
    ruleKeys: ["gastric-protection-nsaid"],
    confidence: 0.85,
  },
  {
    test: /\b(transit|fibres|psyllium|ispaghul|forlax|macrogol|movicol|transipeg|lactulose|duphalac|constipation|pruneau|son d ?avoine|laxatif)/,
    category: "NUTRITION",
    tags: ["transit", "fibres", "confort digestif"],
    ruleKeys: ["iron-absorption-support"],
    confidence: 0.85,
  },
  {
    test: /\b(emollient|émollient|hydratant|creme hydratante|lait hydratant|baume|dexeryl|atoderm|lipikar|xemose|xeracalm|topialyse|peau seche|peaux? seches?|peau sensible|peaux? sensibles?|cold cream|cicalfate|cicaplast|apaisant|relipidant|nutritive|hydra repair|dermallergo|toleriane (?:ultra|sensitive|riche|double))/,
    category: "DERMOCOSMETIQUE",
    tags: ["hydratation", "peau sensible", "émollient", "apaisant"],
    ruleKeys: ["hydration-dermato-topical"],
    confidence: 0.82,
  },
  {
    test: /\b(spf ?\d*\b|solaire|photoprotect|ecran total|anthelios|photoderm|sun ?screen|indice 50|ip ?50\b|\buv\b|apres ?soleil)/,
    category: "DERMOCOSMETIQUE",
    tags: ["protection solaire", "spf", "photoprotection"],
    ruleKeys: ["sun-photosensitivity"],
    confidence: 0.9,
  },
  // « Conseil peau — Série 2 » (docs/conseil-peau-serie-2.md). Un exfoliant prime sur « nettoyant » : un
  // « gommage purifiant » est un exfoliant, pas un lavant doux. Les vigilances écartent cette étiquette
  // sous peroxyde de benzoyle, rétinoïdes cutanés et dermocorticoïdes.
  {
    // Pas de \b devant « peeling » ni « exfoli » : « MICROPEELING » est un exfoliant (nom de stock réel).
    test: /(gommage|peeling|exfoli|\bscrub\b|\baha\b|\bbha\b|acides? (glycolique|salicylique|lactique|mandelique)|dermo ?acides?|\b3 acides\b|effaclar serum)/,
    category: "DERMOCOSMETIQUE",
    tags: ["exfoliant"],
    ruleKeys: [],
    confidence: 0.95,
  },
  // Un shampooing antipelliculaire ou traitant : pas d'ajout automatique sous shampooing au ciclopirox.
  {
    // « A/PELLICULAIRE », « A/PELLIC INTENSE », « ANTI PEL » : les abréviations du stock réel (LGPI).
    // Le sélénium d'un complément (« SELENIUM ACE ») n'est pas un antipelliculaire : seul le sulfure de sélénium l'est.
    test: /(pellic|anti ?pel\b|kelual|ketoconazole|ketoderm|selsun|selenium sulf|squanorm|dandruff)/,
    category: "DERMOCOSMETIQUE",
    tags: ["antipelliculaire"],
    ruleKeys: [],
    confidence: 0.95,
  },
  // Un shampooing doux, de lavage intermédiaire.
  {
    // « SHP », « SH », « SHAMP » : les abréviations du stock réel (LGPI). Ni antipelliculaire, ni shampooing d'animal ou anti-poux.
    test: /^(?!.*(pellic|anti ?pel\b|kelual|ketoconazole|ketoderm|selsun|selenium sulf|squanorm|traitant|\bds\b|canin|chien|\bchat\b|animal|veterin|poux|\bpou\b))(?=.*\b(shampo\w*|shamp|shp|sh)\b)/,
    category: "DERMOCOSMETIQUE",
    tags: ["shampooing", "cuir chevelu"],
    ruleKeys: ["skin-ciclopirox-shampoo"],
    confidence: 0.88,
  },
  {
    test: /^(?!.*(polident|dentier|dentition|intime|\bgyn\b|lingette|diffus|menager|ménager|appareil|lentille|steradent|biberon|tetine|tétine))(?=.*(\bnettoy\w*|gel moussant|mousse nettoyante|eau micellaire|pain dermatologique|syndet|demaquillant|démaquillant|purifiant|cleanser|gel purifiant|sans savon|creme lavante|crème lavante|gel lavant|lavant b5))/,
    category: "DERMOCOSMETIQUE",
    tags: ["nettoyant", "visage"],
    ruleKeys: ["isotretinoin-skin-routine"],
    confidence: 0.85,
  },
  {
    test: /^(?!.*(fievre|fièvre|herpes|herpès|bouton|rouge a levres|gloss|teint|levure|lev riz|riz rouge|riz r\b|q10|deod))(?=.*(levres|lèvres|\blevre\b|\blev\b|labial|ceralip|homeoplasmine|stick lev))/,
    category: "DERMOCOSMETIQUE",
    tags: ["lèvres", "baume"],
    ruleKeys: ["lip-care-isotretinoin"],
    confidence: 0.85,
  },
  // Herpès et zona : soin des lésions.
  {
    test: /^(?!.*(boiron|\b\d+ ?ch\b|gargarisme|bain de bouche|vaginal|ovule|scrub|tulle|\bgel\b|pansement medicamenteux))(?=.*(biseptine|betadine|bétadine|cyteal|diaseptyl|hexomedine|hexomédine|dakin|septivon|mercryl|antiseptique|antiseptic))/,
    category: "SOINS",
    tags: ["antiseptique", "cutané"],
    ruleKeys: ["herpes-zona-antiseptic"],
    confidence: 0.88,
  },
  {
    test: /^(?!.*(boiron|\b\d+ ?ch\b))(?=.*(bouton de fievre|bouton de fièvre|bout fievre|bout fi[eè]vre|herpes|herpès|activir|herpevir|labialis))/,
    category: "SOINS",
    tags: ["herpès", "bouton de fièvre"],
    ruleKeys: ["herpes-labial-patch"],
    confidence: 0.9,
  },
  {
    test: /^(?!.*(ophtalm|collyre|oculaire|nasal|\bnez\b|levres|lèvres))(?=.*(cicalfate|cicaplast|cicabio|cicavit|bepanthen|dexpanthenol|epitheliale|épithéliale|cicatris|cicaderma|sensicalm))/,
    category: "DERMOCOSMETIQUE",
    tags: ["cicatrisant", "apaisant", "peau sensible", "hydratation", "émollient"],
    ruleKeys: ["herpes-zona-skin-repair", "hydration-dermato-topical"],
    confidence: 0.88,
  },
  {
    test: /(hydroalcooli|hydro-alcooli|gel mains|desinfectant mains|désinfectant mains|baccide|aniosgel|sterillium)/,
    category: "HYGIENE",
    tags: ["hygiène des mains"],
    ruleKeys: ["hand-hygiene-contagious"],
    confidence: 0.88,
  },
  {
    // L'acétylsalicylate de lysine (Aspégic) n'est pas un complément de lysine.
    test: /^(?!.*(aspegic|aspégic|acetylsalicyl|acétylsalicyl|aspirine|kardegic|\b\d+ ?ch\b))(?=.*(l-?lysine|\blysine\b))/,
    category: "NUTRITION",
    tags: ["lysine", "herpès"],
    ruleKeys: ["herpes-lysine"],
    confidence: 0.9,
  },
  {
    // Capsules ou gélules d'huiles essentielles à visée respiratoire ; ni diffuseur, ni roll-on, ni spray, ni gamme digestive.
    test: /^(?!.*(diffus|roll|piqure|piqûre|tete|tête|urin|intest|digest|gastro|lotion|spray|assainiss|\bnez\b|nasal|past|pastille|gorge|\bsol\b|solution|\bhle\b|huile de))(?=.*(olioseptil|aromaforce|puressentiel|phytosun|pranarom|arkoessentiel|huiles? essentielles?|gouttes aux essences))(?=.*(bronch|respir|toux|inhal|caps|gelu|gélu|defense|défense|coups? de froid))/,
    category: "PHYTOTHERAPIE",
    tags: ["huiles essentielles", "bronches"],
    ruleKeys: ["cough-bronchial-essential-oils"],
    confidence: 0.85,
  },
  {
    // Un complexe d'huiles essentielles à visée DIGESTIVE (gélules, capsules) : le conseil du pharmacien fondateur après une
    // métopimazine (13 oct. 2026, « nausea-digestive-essential-oils »). « OLISEPTIL GASTRO GELU 15 » : la faute d'un export
    // réel, restée sans classement. Ni tisane, ni boisson digestive, ni diffuseur. Les noms de gamme sont une liste À MAINTENIR,
    // la même que `AROMATHERAPY_RANGES` (core/ai/engines/advice.ts) : ce libellé ne dit rien d'autre de sa composition.
    test: /^(?!.*(diffus|inhal|assainiss|\bnez\b|nasal|gorge|bronch|respir|urin|tisane|infusion))(?=.*(olio?septil|aromaforce|aromatherap|puressentiel|phytosun|pranarom|arkoessentiel|huiles? essentielles?|\bhle ess|\bhe\b))(?=.*(gastro|intestin|digest|ventre|transit|ballonn))/,
    category: "PHYTOTHERAPIE",
    tags: ["huiles essentielles", "gastro-intestinal"],
    ruleKeys: ["nausea-digestive-essential-oils"],
    confidence: 0.9,
  },
  {
    test: /^(?!.*(\b\d+ ?ch\b|cheveux|ongles|solaire|bronzage|minceur))(?=.*(multivit|berocca|supradyn|azinc|vitamine 22|immun|bion ?3|alvityl|endomune|vitascorbol|vitamine c\b|vit c\b|endurol|defenses? naturelles|défenses? naturelles))/,
    category: "VITAMINES",
    tags: ["vitamines", "immunité"],
    ruleKeys: ["convalescence-immunity-vitamins"],
    confidence: 0.85,
  },
  // Sécheresse oculaire : lubrifiants à l'acide hyaluronique et soins des paupières.
  {
    test: /^(?!.*(eucerin|creme|crème|serum|sérum|gelul|gélul|caps|\bpp\b|visage|contour|nuit|spf|elast|comprime|comprimé|lentille))(?=.*(aqualarm|hyabak|hylo|hylovis|vismed|thealo|optive|systane|artelac|cationorm|\brefresh\b|\bblink\b|xailin|hyaluvis|dulcilarme|larmabak|nutrivisc|fluidabak|hydrabak|ocutear|dropstar|aquarest|celluvisc|lacrifluid|lacryvisc|liposic|lipimix|hyaluron|hyaluroniq|larmes? artificielles?|lubrifiant oculaire|gtt lubr|gouttes? lubrif|secheresse oculaire|sécheresse oculaire|yeux secs|oeil sec|œil sec))/,
    category: "SOINS",
    tags: ["yeux", "oculaire", "larmes", "sécheresse oculaire"],
    ruleKeys: ["dry-eye-screen-lubricant", "eye-irritation-allergy"],
    confidence: 0.9,
  },
  {
    test: /(blephaclean|blephasteam|blephagel|blephasol|ophtaxia|hygiene des paupieres|hygiène des paupières|hyg paup|lingettes? (oculaires?|paupi)|compresses? (chauffantes?|oculaires?)|masque chauffant)/,
    category: "SOINS",
    tags: ["yeux", "paupières"],
    ruleKeys: ["dry-eye-eyelid-care"],
    confidence: 0.9,
  },
  // La gamme chaud/froid existe par zone (THERAPEARL DOS, GENOU, HANCHE, CHEVILLE…) : le nom dit la zone, et c'est la zone
  // qui commande le conseil (`pain-zones.ts`). Un masque pour les yeux ou un produit enfant n'est jamais une poche de zone.
  {
    test: /^(?!.*(masq(?:ue)? ocul|oculaire|\bkids?\b|enfant|bouillotte))(?=.*(thermcool|thera ?pearl|biofreeze|poche de gel|cold ?hot|actipoche|nexcare cold|coussin thermique|patchs? chauff|thermacare|pack froid|poche froid|poche chaud|compresse froide|chaud froid))(?=.*(\bdos\b|lombaire|lombalg))/,
    category: "DISPOSITIFS_MEDICAUX",
    tags: ["chaud froid", "douleur musculaire", "zone dos"],
    ruleKeys: ["pain-pack-back"],
    confidence: 0.9,
  },
  {
    test: /^(?!.*(masq(?:ue)? ocul|oculaire|\bkids?\b|enfant|bouillotte))(?=.*(thermcool|thera ?pearl|biofreeze|poche de gel|cold ?hot|actipoche|nexcare cold|coussin thermique|patchs? chauff|thermacare|pack froid|poche froid|poche chaud|compresse froide|chaud froid))(?=.*(nuque|cervical|\bcou\b))/,
    category: "DISPOSITIFS_MEDICAUX",
    tags: ["chaud froid", "douleur musculaire", "zone nuque"],
    ruleKeys: ["pain-pack-neck"],
    confidence: 0.9,
  },
  {
    test: /^(?!.*(masq(?:ue)? ocul|oculaire|\bkids?\b|enfant|bouillotte))(?=.*(thermcool|thera ?pearl|biofreeze|poche de gel|cold ?hot|actipoche|nexcare cold|coussin thermique|patchs? chauff|thermacare|pack froid|poche froid|poche chaud|compresse froide|chaud froid))(?=.*(epaule))/,
    category: "DISPOSITIFS_MEDICAUX",
    tags: ["chaud froid", "douleur musculaire", "zone épaule"],
    ruleKeys: ["pain-pack-shoulder"],
    confidence: 0.9,
  },
  {
    test: /^(?!.*(masq(?:ue)? ocul|oculaire|\bkids?\b|enfant|bouillotte))(?=.*(thermcool|thera ?pearl|biofreeze|poche de gel|cold ?hot|actipoche|nexcare cold|coussin thermique|patchs? chauff|thermacare|pack froid|poche froid|poche chaud|compresse froide|chaud froid))(?=.*(genou))/,
    category: "DISPOSITIFS_MEDICAUX",
    tags: ["chaud froid", "douleur musculaire", "zone genou"],
    ruleKeys: ["pain-pack-knee"],
    confidence: 0.9,
  },
  {
    test: /^(?!.*(masq(?:ue)? ocul|oculaire|\bkids?\b|enfant|bouillotte))(?=.*(thermcool|thera ?pearl|biofreeze|poche de gel|cold ?hot|actipoche|nexcare cold|coussin thermique|patchs? chauff|thermacare|pack froid|poche froid|poche chaud|compresse froide|chaud froid))(?=.*(hanche))/,
    category: "DISPOSITIFS_MEDICAUX",
    tags: ["chaud froid", "douleur musculaire", "zone hanche"],
    ruleKeys: ["pain-pack-hip"],
    confidence: 0.9,
  },
  {
    test: /^(?!.*(masq(?:ue)? ocul|oculaire|\bkids?\b|enfant|bouillotte))(?=.*(thermcool|thera ?pearl|biofreeze|poche de gel|cold ?hot|actipoche|nexcare cold|coussin thermique|patchs? chauff|thermacare|pack froid|poche froid|poche chaud|compresse froide|chaud froid))(?=.*(cheville))/,
    category: "DISPOSITIFS_MEDICAUX",
    tags: ["chaud froid", "douleur musculaire", "zone cheville"],
    ruleKeys: ["pain-pack-ankle"],
    confidence: 0.9,
  },
  // Douleur musculaire ou articulaire : poches chaud/froid, patchs chauffants (« Patch chauff », abréviation d'un export réel).
  // Un masque pour les yeux de la même gamme (THERAPEARL MASQ OCUL) n'est pas une poche pour le dos.
  {
    test: /^(?!.*(masq(?:ue)? ocul|oculaire))(?=.*(thermcool|thera ?pearl|biofreeze|poche de gel|cold ?hot|actipoche|nexcare cold|coussin thermique|patchs? chauff|thermacare|bouillotte|pack froid|poche froid|poche chaud|compresse froide|chaud froid))/,
    category: "DISPOSITIFS_MEDICAUX",
    tags: ["chaud froid", "douleur musculaire"],
    ruleKeys: ["pain-pack-other"],
    confidence: 0.88,
  },
  // Hygiène intime et flore vaginale, en accompagnement d'une antibiothérapie.
  {
    test: /^(?!.*(mycohydralin|econazole|gynopevaryl|ovule|creme vaginale|crème vaginale|lubrifiant|preserv|préserv))(?=.*(saforelle|hydralin|gyn ?hydralin|feminabiane intima|lactibiane cnd|physioflor|gynophilus|florgynal|probiotique intime|flore vaginale|hygiene intime|hygiène intime|intime))/,
    category: "HYGIENE",
    tags: ["hygiène intime", "flore vaginale"],
    ruleKeys: ["antibiotic-intimate-care"],
    confidence: 0.85,
  },
  // Tisanes à visée respiratoire ou gorge : confort de la toux.
  {
    test: /^(?=.*(tisane|infusion))(?=.*(respir|toux|gorge|bronch|thym|eucalyptus|hiver))/,
    category: "PHYTOTHERAPIE",
    tags: ["toux", "gorge", "tisane"],
    ruleKeys: ["cough-throat-comfort"],
    confidence: 0.8,
  },
  {
    test: /(hydratis|hydrafizz|hydranova|viatol|fanolyte|sels? de rehydratation|sels? de réhydratation|\bsro\b|\bors\b|electrolytes?|électrolytes?)/,
    category: "NUTRITION",
    tags: ["réhydratation", "sels minéraux"],
    ruleKeys: ["rehydration-digestive"],
    confidence: 0.85,
  },
  // Suivi des traitements chroniques.
  {
    test: /(tensiom|autotensio|omron|microlife|brassard)/,
    category: "DISPOSITIFS_MEDICAUX",
    tags: ["tensiomètre"],
    ruleKeys: ["hypertension-self-measurement"],
    confidence: 0.9,
  },
  {
    test: /^(?!.*(detransp|deodor|déodor|sport nok|spray|chauss|semelle|ampoule|durillon|cors\b|verrue|mycose|ongle))(?=.*(\bpieds?\b|akileine|akiléine|talons?|crevasse))(?=.*(creme|crème|\bcr\b|baume|uree|urée|urea|\blait\b|repar|hydrat))/,
    category: "SOINS",
    tags: ["pieds", "hydratation"],
    ruleKeys: ["diabetes-foot-care"],
    confidence: 0.85,
  },
  // Conseil complet par ordonnance : les produits que cinq règles minces et sourcées
  // appellent. Chaque motif reconnaît le produit par son nom ; la règle, elle, dit
  // pourquoi (docs/sources-conseil.md, § 6).
  {
    // Chambre d'inhalation, avec ou sans masque. Pas un nébuliseur. Les fichiers de stock abrègent :
    // « BIOSYNEX CH/INHAL NOURISS 0- », « CHAMB INHAL ENFANT MASQUE », « INHAL'AIR CH/INHAL +6ANS/ADULTE ».
    test: /^(?!.*(nebuli))(?=.*(chambres? (d )?inhalation|\bch(?:amb(?:re)?)? ?inhal(?:ation)?\b|aero ?chamber|aerochambre|babyhaler|opti ?chamber|volumatic|nebuhaler|\bspacer\b))/,
    category: "DISPOSITIFS_MEDICAUX",
    tags: ["chambre d'inhalation"],
    ruleKeys: ["inhaler-spacer-chamber"],
    confidence: 0.95,
  },
  {
    // Peigne à poux, fin et rigide. Ni une lotion ou un coffret, ni un peigne électrique. Les fichiers
    // de stock abrègent (« PARANIX Sol antipoux Hle ess Spr/100ml+peigne », « POUXIT XF LOT 100ML+PEIGNE ») :
    // un peigne n'a ni volume ni forme galénique dans son nom.
    test: /^(?!.*(lotion|shampo|spray|mousse|solution|creme|emulsion|huile|\bgel\b|coffret|\bkit\b|electri|electron|ultrason|\b(?:lot|sol|spr|hle|sh|shp|shamp|mse|cr)\b|\d+ ?(?:ml|g)\b))(?=.*(peignes?))(?=.*(poux|lentes|pediculos|pediculi))/,
    category: "DISPOSITIFS_MEDICAUX",
    tags: ["peigne anti-poux"],
    ruleKeys: ["head-lice-comb"],
    confidence: 0.92,
  },
  {
    // Collecteur de déchets perforants (DASRI). La boîte d'aiguilles à stylo n'est pas un collecteur.
    test: /(collecteurs? (d )?(aiguilles?|dasri|piquants?|coupants?|perforants?|dechets|seringues?)|mini ?collecteur|boites? a aiguilles?|\bdasri\b|\bdastri\b)/,
    category: "DISPOSITIFS_MEDICAUX",
    tags: ["collecteur d'aiguilles"],
    ruleKeys: ["self-injection-sharps-container"],
    confidence: 0.95,
  },
  {
    // Sucre rapide à garder sur soi : glucose en comprimés, sachets ou gel. Ni glucagon, ni soluté, ni sirop.
    test: /^(?!.*(glucagon|glucagen|baqsimi|gvoke|injectable|perfusion|sirop|solute|sans sucre|\blight\b|\b\d+ ?ch\b))(?=.*(dextro ?energy|dextrosol|dextrose|glucodex|gluco ?boost|glucosport|resucrage|sucre rapide|(comprimes?|sachets?|gel|tablettes?|sticks?|bonbons?) (de |au |a )?glucose|glucose (a croquer|en |comprimes?|sachets?|sticks?|gel|tablettes?)))/,
    category: "NUTRITION",
    tags: ["resucrage"],
    ruleKeys: ["hypoglycemia-fast-sugar"],
    confidence: 0.9,
  },
  // Compléments que les vigilances doivent reconnaître, pour les écarter ou les espacer.
  // Une dilution homéopathique (Kalium 7CH, Hypericum 15CH) n'est pas un apport : elle n'est pas étiquetée.
  { test: /^(?!.*(\b\d+ ?ch\b|\bdh\b|\btg\b|\btu gr))(?=.*(\bfer\b|ferrostrane|tardyferon|fumafer|timoferol|bisglycinate de fer|fer bisglycinate|ferreux|ferrique))/, category: "MINERAUX", tags: ["fer"], ruleKeys: [], confidence: 0.8 },
  // Le mot « calcium » seul ramenait des produits sans rapport (citrate de bétaïne, un digestif) ou des
  // injectables (chlorure, gluconate, folinate) : ils ne sont pas un apport calcique de comptoir.
  { test: /^(?!.*(\b\d+ ?ch\b|\bdh\b|\btg\b|\btu gr|betaine|fluorure|chlorure|gluconate|folinate|ascorbate|dialyse|perfusion|injectable|solute))(?=.*(\bcalcium\b|calciforte|\bcacit\b|orocal|calcidose|calperos))/, category: "MINERAUX", tags: ["calcium"], ruleKeys: ["corticosteroid-oral-calcium"], confidence: 0.8 },
  { test: /^(?!.*(\b\d+ ?ch\b|\bdh\b|\btg\b|\btu gr))(?=.*(\bzinc\b|rubozinc|effizinc))/, category: "MINERAUX", tags: ["zinc"], ruleKeys: [], confidence: 0.8 },
  { test: /^(?!.*(\b\d+ ?ch\b|\bdh\b|\btg\b|\btu gr))(?=.*(potassium|diffu ?k\b|kaleorid|kalium))/, category: "MINERAUX", tags: ["potassium"], ruleKeys: [], confidence: 0.8 },
  { test: /^(?!.*(\b\d+ ?ch\b|\bdh\b))(?=.*(vitamine a\b|vit a\b|retinol|rétinol|beta ?carotene|bêta ?carotène|arovit))/, category: "VITAMINES", tags: ["vitamine a"], ruleKeys: [], confidence: 0.75 },
  { test: /^(?!.*(\b\d+ ?ch\b|\bdh\b|\btg\b|\btu gr))(?=.*(millepertuis|hypericum|mildac|procalmil))/, category: "PHYTOTHERAPIE", tags: ["millepertuis"], ruleKeys: [], confidence: 0.85 },
  // ---- Base maître V1 : les compléments que les vigilances écartent ou espacent.
  // Chaque motif reconnaît le complément par son nom, sa DCI ou ses marques
  // courantes ; l'homéopathie (CH, DH, TG) est exclue en tête comme ailleurs.
  { test: /^(?!.*(\b\d+ ?ch\b|\bdh\b|\btg\b|\btu gr))(?=.*(vitamine k\b|vit k\b|vitamine k[12]\b|menaquinone|phylloquinone|phytomenadione))/, category: "VITAMINES", tags: ["vitamine k"], ruleKeys: [], confidence: 0.8 },
  { test: /^(?!.*(\b\d+ ?ch\b|\bdh\b|\btg\b|\btu gr))(?=.*(vitamine b ?12|vit b ?12|cobalamine|cyanocobalamine|methylcobalamine|méthylcobalamine))/, category: "VITAMINES", tags: ["vitamine b12"], ruleKeys: [], confidence: 0.8 },
  { test: /^(?!.*(\b\d+ ?ch\b|\bdh\b|\btg\b|\btu gr))(?=.*(acide folique|folates?\b|vitamine b ?9|vit b ?9|methylfolate|méthylfolate|speciafoldine|tardyferon b9))/, category: "VITAMINES", tags: ["acide folique"], ruleKeys: [], confidence: 0.8 },
  { test: /^(?!.*(\b\d+ ?ch\b|\bdh\b|\btg\b|\btu gr))(?=.*(vitamine e\b|vit e\b|tocopherol|tocophérol|toco ?500))/, category: "VITAMINES", tags: ["vitamine e", "antioxydant"], ruleKeys: [], confidence: 0.8 },
  { test: /^(?!.*(\b\d+ ?ch\b|\bdh\b|\btg\b|\btu gr))(?=.*(vitamine c\b|vit c\b|acide ascorbique|ascorbate|acerola|acérola|vitascorbol|laroscorbine|upsa c\b|vitamin c\b))/, category: "VITAMINES", tags: ["vitamine c", "antioxydant", "vitamines", "immunité"], ruleKeys: ["convalescence-immunity-vitamins"], confidence: 0.9 },
  { test: /^(?!.*(\b\d+ ?ch\b|\bdh\b|\btg\b|\btu gr))(?=.*(vitamine b ?6|vit b ?6|pyridoxine))/, category: "VITAMINES", tags: ["vitamine b6"], ruleKeys: [], confidence: 0.75 },
  { test: /^(?!.*(\b\d+ ?ch\b|\bdh\b|\btg\b|\btu gr))(?=.*(biotine|biotin\b|vitamine b ?8|vit b ?8))/, category: "VITAMINES", tags: ["biotine"], ruleKeys: [], confidence: 0.8 },
  { test: /^(?!.*(\b\d+ ?ch\b|\bdh\b|\btg\b|\btu gr))(?=.*(\biode\b|iodure|\bkelp\b|\bfucus\b|varech|laminaria|algue marine))/, category: "MINERAUX", tags: ["iode"], ruleKeys: [], confidence: 0.8 },
  { test: /^(?!.*(\b\d+ ?ch\b|\bdh\b|\btg\b|\btu gr))(?=.*(\bchrome\b|chromium|picolinate de chrome))/, category: "MINERAUX", tags: ["chrome"], ruleKeys: [], confidence: 0.8 },
  { test: /^(?!.*(\b\d+ ?ch\b|\bdh\b|\btg\b|\btu gr))(?=.*(niacine|vitamine b ?3\b|vit b ?3\b|nicotinamide|acide nicotinique|niacinamide))/, category: "VITAMINES", tags: ["niacine"], ruleKeys: [], confidence: 0.8 },
  { test: /^(?!.*(\b\d+ ?ch\b|\bdh\b|\btg\b|\btu gr))(?=.*(coenzyme q ?10|co ?q ?10|ubiquinol|ubiquinone))/, category: "NUTRITION", tags: ["coenzyme q10", "antioxydant"], ruleKeys: [], confidence: 0.8 },
  { test: /^(?!.*(\b\d+ ?ch\b|\bdh\b|\btg\b|\btu gr))(?=.*(levure de riz rouge|riz rouge|monacoline))/, category: "NUTRITION", tags: ["levure de riz rouge"], ruleKeys: [], confidence: 0.9 },
  { test: /^(?!.*(\b\d+ ?ch\b|\bdh\b|\btg\b|\btu gr))(?=.*(\bail\b|allium sativum|\balliu?m\b))/, category: "PHYTOTHERAPIE", tags: ["ail"], ruleKeys: [], confidence: 0.8 },
  { test: /^(?!.*(\b\d+ ?ch\b|\bdh\b|\btg\b|\btu gr))(?=.*(ginkgo|gingko|ginko))/, category: "PHYTOTHERAPIE", tags: ["ginkgo"], ruleKeys: [], confidence: 0.8 },
  { test: /^(?!.*(\b\d+ ?ch\b|\bdh\b|\btg\b|\btu gr))(?=.*(omega ?3|oméga ?3|\bepa\b.*\bdha\b|\bdha\b|huile de poisson|huile de krill|huile de foie de morue))/, category: "NUTRITION", tags: ["oméga-3"], ruleKeys: [], confidence: 0.8 },
  { test: /^(?!.*(\b\d+ ?ch\b|\bdh\b|\btg\b|\btu gr))(?=.*(ginseng|panax))/, category: "PHYTOTHERAPIE", tags: ["ginseng"], ruleKeys: [], confidence: 0.8 },
  { test: /^(?!.*(\b\d+ ?ch\b|\bdh\b|\btg\b|\btu gr))(?=.*(echinacea|échinacée|echinacée|echinacee))/, category: "PHYTOTHERAPIE", tags: ["échinacée"], ruleKeys: [], confidence: 0.8 },
  { test: /^(?!.*(\b\d+ ?ch\b|\bdh\b|\btg\b|\btu gr))(?=.*(\bkava\b|kawa kawa|piper methysticum))/, category: "PHYTOTHERAPIE", tags: ["kava"], ruleKeys: [], confidence: 0.9 },
  { test: /^(?!.*(\b\d+ ?ch\b|\bdh\b|\btg\b|\btu gr))(?=.*(th[eé] vert|green tea|camellia sinensis|\begcg\b))/, category: "PHYTOTHERAPIE", tags: ["thé vert"], ruleKeys: [], confidence: 0.8 },
  { test: /^(?!.*(\b\d+ ?ch\b|\bdh\b|\btg\b|\btu gr))(?=.*(curcuma|curcumine|turmeric|curcumin))/, category: "PHYTOTHERAPIE", tags: ["curcuma"], ruleKeys: [], confidence: 0.8 },
  { test: /^(?!.*(\b\d+ ?ch\b|\bdh\b|\btg\b|\btu gr))(?=.*(r[eé]glisse|glycyrrhiz))/, category: "PHYTOTHERAPIE", tags: ["réglisse"], ruleKeys: [], confidence: 0.8 },
  { test: /^(?!.*(\b\d+ ?ch\b|\bdh\b|\btg\b|\btu gr))(?=.*(hydraste|goldenseal|hydrastis))/, category: "PHYTOTHERAPIE", tags: ["hydraste"], ruleKeys: [], confidence: 0.9 },
  { test: /^(?!.*(\b\d+ ?ch\b|\bdh\b|\btg\b|\btu gr))(?=.*(antiacide|anti-acide|maalox|gaviscon|rennie|xolaam|phosphalugel|gelox|moxydar|rocgel|hydroxyde d.aluminium|hydroxyde de magnesium|hydroxyde de magnésium|marga\b))/, category: "SOINS", tags: ["antiacide", "confort gastrique", "estomac", "digestion"], ruleKeys: ["gastric-protection-nsaid"], confidence: 0.9 },
  { test: /^(?!.*(\b\d+ ?ch\b|\bdh\b|\btg\b|\btu gr))(?=.*(multivitamin|multi-vitamin|vitamines et mineraux|vitamines et minéraux|supradyn|berocca|azinc\b|alvityl|isoxan|bion ?3|vitalfan|vitamine 22|vitaminé|pharmaton|complexe vitaminique))/, category: "VITAMINES", tags: ["multivitamines", "vitamines", "immunité"], ruleKeys: ["convalescence-immunity-vitamins"], confidence: 0.9 },
  // Catégories génériques : le produit est rangé, mais ne sert aucune règle.
  { test: /\b(vitamine|vit ?c|vit ?b|multivitamin|berocca|supradyn|acide folique|complexe vitamin)/, category: "VITAMINES", tags: [], ruleKeys: [], confidence: 0.7 },
  { test: /(\bfer\b|\bzinc\b|selenium|\bcalcium\b|\biode\b|potassium|oligo ?element|mineraux)/, category: "MINERAUX", tags: [], ruleKeys: [], confidence: 0.6 },
  { test: /\b(dentifrice|brosse a dents|fil dentaire|shampo|savon|gel douche|deodorant|déodorant|hygiene intime|coton|lingettes?|mouchoirs?|gel hydroalcoolique|solution hydroalcoolique)/, category: "HYGIENE", tags: [], ruleKeys: [], confidence: 0.7 },
  { test: /\b(pansements?|compresses?|sparadrap|bande|seringues?|poires? (nasale|de lavage|auriculaire)|tensiometre|tensiomètre|glucometre|bandelettes?|lancettes?|masques?|gants?|orthese|orthèse|attelle|bas de contention|chaussettes? de contention|test antigenique|autotest|inhalateur|aerosol|pilulier)/, category: "DISPOSITIFS_MEDICAUX", tags: [], ruleKeys: [], confidence: 0.75 },
  { test: /\b(tisane|infusion|huile essentielle|huiles essentielles|plante|phyto|arkogelules|arkopharma|elusanes|valeriane|passiflore|millepertuis|harpagophytum|gelules? de plantes?)/, category: "PHYTOTHERAPIE", tags: [], ruleKeys: [], confidence: 0.7 },
  { test: /\b(complement alimentaire|proteine|lait infantile|lait \d|nutrition|dietetique|diététique|\bbarre\b|boisson|substitut de repas)/, category: "NUTRITION", tags: [], ruleKeys: [], confidence: 0.6 },
  { test: /\b(creme|crème|serum|sérum|visage|corps|lotion|demaquillant|démaquillant|anti ?age|anti ?rides|eau micellaire|contour des yeux|fluide|masque visage|gommage)/, category: "DERMOCOSMETIQUE", tags: [], ruleKeys: [], confidence: 0.55 },
  { test: /\b(anti ?moustiques?|repulsif|répulsif|poux|anti ?poux|apres ?piqure|piqures?|coup de froid|hivernal)/, category: "SAISONNIER", tags: [], ruleKeys: [], confidence: 0.6 },
];

/**
 * Substances actives du catalogue national qui désignent sans ambiguïté un
 * médicament de conseil servant une règle. La forme ou la voie affine : un
 * chlorure de sodium n'est « nasal » que s'il est en spray ou en dosette
 * nasale.
 */
const SUBSTANCE_PATTERNS: (Pattern & { requires?: RegExp })[] = [
  { test: /saccharomyces|lactobacillus|bifidobacterium|bacillus clausii|levure(?! de riz)/, category: "PROBIOTIQUES", tags: ["probiotique", "flore intestinale", "tolérance digestive"], ruleKeys: ["digestive-tolerance-antibiotics"], confidence: 0.95 },
  { test: /chlorure de sodium|sodium chlorure|eau de mer/, requires: /nasal|nez|spray|pulverisation|dosette|unidose|rhin/, category: "SOINS", tags: ["nez", "nasal", "lavage", "eau de mer", "orl", "spray nasal"], ruleKeys: ["nasal-hygiene-orl"], confidence: 0.85 },
  // Un antiseptique pour la peau : la voie fait la différence avec le bain de bouche ou l'usage gynécologique.
  { test: /chlorhexidine|benzalkonium|povidone|hexamidine|hypochlorite|eosine|chlorocresol|triclocarban/, requires: /application (cutanee|locale)|cutane|solution moussante|dermique/, category: "SOINS", tags: ["antiseptique", "cutané"], ruleKeys: ["herpes-zona-antiseptic"], confidence: 0.92 },
  { test: /aciclovir/, requires: /creme|cutane/, category: "SOINS", tags: ["herpès", "bouton de fièvre"], ruleKeys: ["herpes-labial-patch"], confidence: 0.95 },
  { test: /chlorhexidine|hexetidine|cetylpyridinium/, requires: /bain de bouche|buccal|bouche|gargarisme/, category: "HYGIENE", tags: ["bain de bouche", "rinçage", "bucco-dentaire"], ruleKeys: ["mouth-rinse-inhaled-corticosteroid"], confidence: 0.9 },
  { test: /lidocaine|tetracaine|amylmetacresol|alcool dichlorobenzylique|benzalkonium|hexamidine/, requires: /pastille|gorge|collutoire|spray|comprime a sucer|comprimé à sucer|tablette/, category: "SOINS", tags: ["gorge", "irritation", "orl", "pastilles"], ruleKeys: ["sore-throat-orl"], confidence: 0.85 },
  { test: /dextromethorphane|oxomemazine|pholcodine|helicidine|hedera helix|lierre|thym|carbocisteine|acetylcysteine|ambroxol/, requires: /sirop|toux|buvable/, category: "SOINS", tags: ["toux", "gorge", "irritation"], ruleKeys: ["cough-throat-comfort"], confidence: 0.8 },
  { test: /glucose.*chlorure de sodium|citrate.*glucose|rehydratation|réhydratation/, category: "NUTRITION", tags: ["réhydratation", "diarrhée", "sels minéraux"], ruleKeys: ["rehydration-digestive"], confidence: 0.9 },
  { test: /hyaluronate|hyaluronique|carmellose|trehalose|tréhalose/, requires: /collyre|ophtalm|oculaire|yeux|unidose/, category: "SOINS", tags: ["yeux", "oculaire", "larmes", "sécheresse oculaire"], ruleKeys: ["dry-eye-screen-lubricant"], confidence: 0.92 },
  { test: /hyaluronate|hypromellose|carbomere|carbomère|povidone|acide borique|borate/, requires: /collyre|ophtalm|oculaire|yeux|unidose/, category: "SOINS", tags: ["yeux", "oculaire", "collyre", "lavage", "larmes"], ruleKeys: ["eye-irritation-allergy"], confidence: 0.85 },
  // Les deux substances anti-allergiques d'un collyre dont les RCP ont été lus et sont cités par la règle (lévocabastine,
  // cromoglicate) : le collyre de l'allergie, pas un lavage. Les autres (acide N-acétyl-aspartyl-glutamique, lodoxamide,
  // nédocromil, kétotifène — certaines boîtes sans ordonnance —, épinastine, émédastine…) ne sont pas reconnues tant que leurs
  // RCP n'ont pas été lus, avec leurs propres faits et vigilances, et validés par la pharmacienne.
  { test: /levocabastin|cromoglic/, requires: /^(?!.*(nasal|\bnez\b|rhin))(?=.*(collyre|ophtalm|oculaire|\byeux\b))/, category: "SOINS", tags: ["yeux", "oculaire", "collyre", "anti-allergique", "allergie"], ruleKeys: ["eye-allergy-antiallergic-drops"], confidence: 0.95 },
  // Un médicament ACTIF du nez (corticoïde, antihistaminique, cromoglicate, vasoconstricteur) : un traitement, pas un
  // lavage. Rangé sans étiquette — il ne sert aucune règle de conseil, et surtout pas « l'hygiène nasale » (lave le nez).
  { test: /beclomet|mometason|fluticason|budesonid|triamcinolon|dexamethason|tixocortol|azelastin|olopatadin|levocabastin|cromoglic|oxymetazolin|xylometazolin|naphazolin|tuaminoheptan|phenylephrin|pseudoephedrin|ipratropium/, requires: /^(?!.*(collyre|ophtalm|oculaire))(?=.*(nasal|\bnez\b|rhin))/, category: "AUTRE", tags: [], ruleKeys: [], confidence: 0.96 },
  { test: /magnesium|magnésium/, category: "MAGNESIUM", tags: ["magnésium", "fatigue", "crampes", "vitamine b6"], ruleKeys: ["magnesium-fatigue"], confidence: 0.9 },
  { test: /colecalciferol|cholecalciferol|ergocalciferol|calcifediol/, category: "VITAMINES", tags: ["vitamine d", "os", "calcium"], ruleKeys: ["vitamin-d-elderly"], confidence: 0.9 },
  { test: /alginate|hydroxyde d aluminium|hydroxyde de magnesium|carbonate de calcium|magaldrate|diosmectite|hydrotalcite/, category: "SOINS", tags: ["confort gastrique", "estomac", "digestion"], ruleKeys: ["gastric-protection-nsaid"], confidence: 0.85 },
  { test: /macrogol|lactulose|ispaghul|psyllium|sorbitol|lactitol|son de ble/, category: "NUTRITION", tags: ["transit", "fibres", "confort digestif"], ruleKeys: ["iron-absorption-support"], confidence: 0.85 },
];

/** Les étiquettes que le dictionnaire pose pour une catégorie : un produit qui en sort (rangé à tort) les perd. */
export function dictionaryTagsOfCategory(category: ProductCategoryCode): string[] {
  return [...new Set(PATTERNS.filter((pattern) => pattern.category === category).flatMap((pattern) => pattern.tags))];
}

/** Le meilleur motif du dictionnaire pour un nom de produit, ou `null`. */
export function classifyProductByName(
  name: string,
  extra: { brand?: string | null; description?: string | null } = {},
): ProductClassificationResult | null {
  const text = normalizeProductText([name, extra.brand ?? "", extra.description ?? ""].join(" "));
  if (!text) return null;

  let best: Pattern | null = null;
  for (const pattern of PATTERNS) {
    if (!pattern.test.test(text)) continue;
    // Un motif qui sert une règle prime sur une catégorie générique ; à
    // égalité, la confiance départage.
    const better =
      !best ||
      (pattern.tags.length > 0 && best.tags.length === 0) ||
      (pattern.tags.length > 0 === best.tags.length > 0 && pattern.confidence > best.confidence);
    if (better) best = pattern;
  }
  if (!best) return null;
  return { category: best.category, tags: [...best.tags], confidence: best.confidence, source: "HEURISTIC", ruleKeys: [...best.ruleKeys] };
}

/**
 * Un médicament du catalogue national, vu par ses substances et sa forme. Le
 * nom commercial est aussi passé au dictionnaire des produits : « ULTRA-
 * LEVURE » se reconnaît au nom comme à la substance.
 */
export function classifyNationalDrug(input: {
  name: string;
  substances: string[];
  form?: string | null;
  routes?: string[];
  label?: string | null;
}): ProductClassificationResult | null {
  const substances = normalizeProductText(input.substances.join(" ; "));
  const context = normalizeProductText([input.name, input.form ?? "", input.label ?? "", ...(input.routes ?? [])].join(" "));

  let best: (Pattern & { requires?: RegExp }) | null = null;
  for (const pattern of SUBSTANCE_PATTERNS) {
    if (!pattern.test.test(substances) && !pattern.test.test(context)) continue;
    if (pattern.requires && !pattern.requires.test(context)) continue;
    if (!best || pattern.confidence > best.confidence) best = pattern;
  }
  if (best) return { category: best.category, tags: [...best.tags], confidence: best.confidence, source: "HEURISTIC", ruleKeys: [...best.ruleKeys] };

  // Une boîte du catalogue national n'est « anti-allergique » que par sa SUBSTANCE (ci-dessus) : son libellé
  // (« ALLERGO… collyre ») ne suffit pas, il pourrait nommer une substance dont le RCP n'a pas été lu.
  const byName = classifyProductByName(input.name, { description: input.label ?? null });
  if (!byName?.tags.includes("anti-allergique")) return byName;
  return { ...byName, tags: byName.tags.filter((tag) => tag !== "anti-allergique" && tag !== "allergie"), ruleKeys: byName.ruleKeys.filter((key) => key !== "eye-allergy-antiallergic-drops") };
}

/** Les étiquettes d'un produit ne sont retenues que si elles appartiennent au vocabulaire fermé. */
export function restrictToVocabulary(tags: string[]): string[] {
  const allowed = new Set(ADVICE_VOCABULARY);
  return [...new Set(tags.map((tag) => tag.toLowerCase().trim()).filter((tag) => allowed.has(tag)))];
}

/** Les règles que ce jeu d'étiquettes et cette catégorie peuvent servir. */
export function rulesServedBy(category: ProductCategoryCode, tags: string[]): string[] {
  const set = new Set(tags.map((t) => t.toLowerCase()));
  return ADVICE_RULES.filter((rule) => rule.category === category || rule.matchingTags.some((tag) => set.has(tag.toLowerCase()))).map((rule) => rule.key);
}
