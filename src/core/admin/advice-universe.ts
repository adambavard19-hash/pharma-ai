/**
 * Les « univers » des conseils (fondateur, 4 déc. 2026) : « les 976 associations sont les unes à la suite des autres, crée-moi
 * des univers peau, probiotiques, enfants, produits vétérinaires… pour que je puisse travailler dessus par catégorie ».
 *
 * Un conseil est rangé dans UN univers, d'après ce qu'il PROPOSE (le produit conseillé, son type) d'abord, puis la famille du
 * médicament qui le déclenche. Le premier univers qui reconnaît le conseil l'emporte : l'ordre de la liste compte (un
 * antiparasitaire pour chien est « Vétérinaire » avant d'être « Peau »). Rien n'est décidé ici : c'est un rangement d'écran.
 */

export type Universe = { key: string; label: string; atc: string[]; words: string[] };

export const UNIVERSES: Universe[] = [
  { key: "veterinaire", label: "Vétérinaire", atc: ["Q"], words: ["veterinaire", "chien", "chiens", "chat", "chats", "chiot", "chaton", "animal", "animaux", "frontline", "milbemax", "advantix", "seresto", "bravecto", "nexgard", "veto"] },
  { key: "enfants", label: "Enfants et bébés", atc: [], words: ["bebe", "bebes", "nourrisson", "nourrissons", "pediatrique", "pediatriques", "enfant", "enfants", "junior", "kids", "biberon", "change", "erytheme fessier", "dents de bebe", "poussee dentaire"] },
  { key: "probiotiques", label: "Probiotiques et digestion", atc: ["A02", "A03", "A04", "A06", "A07", "A09"], words: ["probiotique", "probiotiques", "flore", "ferments", "lactique", "lactibiane", "ultra-levure", "ultra levure", "levure", "bion transit", "transit", "digestion", "digestif", "ballonnement", "ballonnements", "constipation", "diarrhee", "rehydratation", "estomac", "brulures d'estomac", "reflux", "nausee", "charbon"] },
  { key: "peau", label: "Peau et soins", atc: ["D"], words: ["peau", "dermo", "creme", "baume", "hydratant", "hydratation", "emollient", "cicatrisant", "cicatrisation", "acne", "solaire", "spf", "levres", "atopique", "eczema", "seche", "lavant", "nettoyant", "deodorant", "pied", "pieds", "mycose", "verrue", "piqure", "piqures", "brulure", "pansement", "antiseptique"] },
  { key: "allergie-orl", label: "Allergie, nez et gorge", atc: ["R01", "R02", "R05", "R06", "R07"], words: ["allergie", "allergique", "anti-allergique", "nez", "nasal", "nasale", "sinus", "gorge", "toux", "rhume", "pastille", "pastilles", "spray nasal", "serum physiologique", "eau de mer", "mouchage"] },
  { key: "yeux-oreilles", label: "Yeux et oreilles", atc: ["S01", "S02", "S03"], words: ["oculaire", "yeux", "oeil", "paupieres", "larmes", "collyre", "lentilles", "oreille", "oreilles", "auriculaire", "bouchon"] },
  { key: "bouche", label: "Bouche et dents", atc: ["A01"], words: ["bouche", "dent", "dents", "dentaire", "dentifrice", "gencive", "gencives", "gingival", "bain de bouche", "aphte", "aphtes", "haleine", "secheresse buccale"] },
  { key: "douleur", label: "Douleur et articulations", atc: ["M01", "M02", "M03", "M09", "N02"], words: ["douleur", "douleurs", "articulation", "articulations", "articulaire", "muscle", "musculaire", "crampe", "crampes", "chauffant", "froid", "thermotherapie", "poche", "genouillere", "chevillere", "migraine", "arnica"] },
  { key: "sommeil-stress", label: "Sommeil, stress et énergie", atc: ["N05", "N06"], words: ["sommeil", "melatonine", "stress", "anxiete", "relaxation", "detente", "fatigue", "energie", "vitalite", "concentration", "memoire"] },
  { key: "vitamines", label: "Vitamines, minéraux et immunité", atc: ["A11", "A12", "B03"], words: ["vitamine", "vitamines", "magnesium", "fer", "zinc", "calcium", "omega", "omega 3", "immunite", "defenses", "multivitamines", "complement alimentaire", "gelee royale", "propolis"] },
  { key: "femme", label: "Femme et intime", atc: ["G01", "G02", "G03"], words: ["intime", "vaginal", "vaginale", "gynecologique", "menopause", "regles", "cystite", "urinaire", "canneberge", "cranberry", "allaitement", "preservatif", "lubrifiant"] },
  { key: "circulation", label: "Cœur et circulation", atc: ["B01", "C"], words: ["circulation", "jambes lourdes", "veineux", "veine", "varices", "hemorroides", "contention", "cholesterol", "tension"] },
  { key: "cheveux", label: "Cheveux et ongles", atc: [], words: ["cheveux", "capillaire", "shampooing", "shampoing", "chute de cheveux", "anti-chute", "ongle", "ongles", "poux", "anti-poux", "lente", "lentes"] },
  { key: "phyto-aroma", label: "Plantes et huiles essentielles", atc: [], words: ["huile essentielle", "huiles essentielles", "aromatherapie", "phytotherapie", "plante", "plantes", "tisane", "homeopathie", "bourgeon", "gemmotherapie"] },
];

export const OTHER_UNIVERSE = { key: "autres", label: "Autres" } as const;

/** Sans accents, en minuscules, la ponctuation remplacée par des espaces : « Ultra-Levure® » → « ultra-levure ». */
function plain(text: string): string {
  return ` ${text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9'\- ]+/g, " ")
    .replace(/\s+/g, " ")} `;
}

const hasWord = (text: string, word: string) => text.includes(` ${word} `) || text.includes(` ${word}s `);

/**
 * L'univers d'un conseil. `proposes` : ce qu'il propose (nom du produit, sa gamme, son type, le besoin) — c'est ce qui range
 * en premier. `trigger` : le médicament ou le produit qui le déclenche. `atc` : les familles officielles du déclencheur.
 */
export function adviceUniverse(input: { proposes: string; trigger?: string; atc?: readonly string[] }): string {
  const proposes = plain(input.proposes);
  const trigger = plain(input.trigger ?? "");
  const atc = (input.atc ?? []).map((code) => code.toUpperCase());
  // 1. Vétérinaire et enfants d'abord, sur tout le conseil : un produit pour chat reste vétérinaire, quel que soit son type.
  for (const key of ["veterinaire", "enfants"]) {
    const universe = UNIVERSES.find((item) => item.key === key)!;
    if (universe.words.some((word) => hasWord(proposes, word) || hasWord(trigger, word)) || (universe.atc.length > 0 && atc.some((code) => universe.atc.some((prefix) => code.startsWith(prefix))))) return universe.key;
  }
  // 2. Ce qui est proposé.
  for (const universe of UNIVERSES) if (universe.words.some((word) => hasWord(proposes, word))) return universe.key;
  // 3. La famille du médicament déclencheur, puis ses mots.
  for (const universe of UNIVERSES) if (universe.atc.length > 0 && atc.some((code) => universe.atc.some((prefix) => code.startsWith(prefix)))) return universe.key;
  for (const universe of UNIVERSES) if (universe.words.some((word) => hasWord(trigger, word))) return universe.key;
  return OTHER_UNIVERSE.key;
}

export const UNIVERSE_LABELS: Record<string, string> = Object.fromEntries([...UNIVERSES.map((item) => [item.key, item.label]), [OTHER_UNIVERSE.key, OTHER_UNIVERSE.label]]);
