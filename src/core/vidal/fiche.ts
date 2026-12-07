import type { VidalSheet } from "./sheet";

/**
 * La fiche VIDAL telle que la bannière la montre (fondateur, 6 déc. 2026) : ce que c'est, à quoi ça sert, comment le prendre,
 * ce qui l'interdit, ses effets indésirables. Tout vient de VIDAL ; une rubrique que VIDAL ne donne pas reste vide (jamais
 * inventée). Module PUR.
 */
export type BannerFiche = {
  name: string;
  laboratory: string | null;
  /** « Médicament sans ordonnance », « Parapharmacie »… */
  kindLabel: string;
  /** Ce que c'est : la classe VIDAL la plus précise, et la composition d'un médicament. */
  what: string | null;
  composition: string | null;
  indications: string[];
  /** Comment le prendre : le passage « posologie / mode d'emploi / conseils d'utilisation » de la fiche texte VIDAL. */
  howTo: string | null;
  /** Précautions d'emploi (fiche texte), et grossesse / allaitement quand VIDAL en parle. */
  precautions: string | null;
  pregnancy: string | null;
  contraindications: string[];
  sideEffects: string[];
  baseDate: string | null;
  /** VIDAL n'a pas trouvé le dosage du libellé : fiche de la même spécialité, à un autre dosage (la bannière le dit). */
  otherDose?: boolean;
};

const MAX_LINES = 12;

/** Le texte d'une fiche VIDAL (HTML), en clair. */
export function plainText(html: string): string {
  return html
    .replace(/<(?:br|\/p|\/li|\/h\d|\/div)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

/** Les rubriques de la fiche texte VIDAL : chaque titre est une ligne en MAJUSCULES (« CONSEILS D'UTILISATION »). */
export function sectionsOf(monograph: string | null): Map<string, string> {
  const sections = new Map<string, string>();
  if (!monograph) return sections;
  let current: string | null = null;
  for (const line of plainText(monograph).split("\n")) {
    const heading = line.trim();
    if (heading.length >= 4 && heading.length < 60 && heading === heading.toUpperCase() && /[A-ZÉÈ]/.test(heading)) {
      current = heading.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      continue;
    }
    if (current) sections.set(current, `${sections.get(current) ?? ""}${sections.has(current) ? "\n" : ""}${heading}`);
  }
  return sections;
}

function bounded(text: string | undefined | null, max = 360): string | null {
  const clean = (text ?? "").trim();
  if (clean.length < 4) return null;
  return clean.length > max ? `${clean.slice(0, max - 3).replace(/\s+\S*$/, "")}…` : clean;
}

function pick(sections: Map<string, string>, ...names: RegExp[]): string | undefined {
  for (const name of names) for (const [key, value] of sections) if (name.test(key)) return value;
  return undefined;
}

/** Le passage « comment le prendre » de la fiche texte, borné. */
export function howToOf(monograph: string | null): string | null {
  return bounded(pick(sectionsOf(monograph), /^POSOLOGIE/, /^CONSEILS D.UTILISATION/, /^MODE D.EMPLOI/, /^UTILISATION/), 420);
}

export function ficheOf(sheet: VidalSheet): BannerFiche {
  const kindLabel = sheet.kind === "MEDICAMENT" ? (sheet.withoutPrescription === false ? "Médicament sur ordonnance" : "Médicament") : sheet.kind === "PARAPHARMACIE" ? "Parapharmacie" : "Produit de santé";
  const sections = sectionsOf(sheet.monograph);
  const properties = pick(sections, /^PROPRIETES/);
  const firstSentence = properties ? properties.split(/(?<=\.)\s/)[0] : undefined;
  const textIndications = pick(sections, /^INDICATIONS?/);
  return {
    name: sheet.name,
    laboratory: sheet.laboratory,
    kindLabel,
    what: bounded(firstSentence, 400) ?? sheet.classes.at(-1) ?? sheet.atc?.label ?? null,
    composition: sheet.kind === "MEDICAMENT" ? sheet.composition : bounded(pick(sections, /^COMPOSITION/), 1200),
    indications: sheet.indications.length ? sheet.indications.slice(0, MAX_LINES) : textIndications ? [bounded(textIndications, 1500)!] : [],
    howTo: bounded(pick(sections, /^POSOLOGIE/, /^CONSEILS D.UTILISATION/, /^MODE D.EMPLOI/, /^UTILISATION/), 1500),
    precautions: bounded(pick(sections, /^PRECAUTIONS/, /^MISES? EN GARDE/), 1500),
    pregnancy: bounded(pick(sections, /GROSSESSE|ALLAITEMENT/), 800),
    contraindications: sheet.contraindications.map((item) => item.label).slice(0, MAX_LINES),
    sideEffects: sheet.sideEffects.slice(0, MAX_LINES),
    baseDate: sheet.baseDate,
  };
}
