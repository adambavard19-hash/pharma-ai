/**
 * Lecture des réponses de l'API VIDAL (flux Atom XML). Module PUR : aucune requête, aucune base.
 *
 * Une réponse est un `<feed>` d'`<entry>`. Chaque entrée porte un titre, un identifiant `vidal://type/n…`, parfois un
 * contenu HTML (échappé), et des champs `<vidal:xxx>` (texte + attributs). On ne garde que ce qui sert : on ne prétend pas
 * lire tout le schéma VIDAL.
 */

export type VidalField = { text: string; attrs: Record<string, string> };

export type VidalEntry = {
  title: string;
  /** « vidal://product/5397 », « vidal://drug_interaction/969/19846/76005 »… */
  id: string;
  summary: string | null;
  /** Le contenu, HTML décodé puis réduit en texte. */
  content: string | null;
  /** Les contributeurs (source citée : « Thesaurus … (Ansm) du 15/09/2023 »). */
  contributors: string[];
  /** Les champs `vidal:*`, par nom (plusieurs valeurs possibles : `triggeredBy`). */
  fields: Record<string, VidalField[]>;
  /** Les liens de l'entrée : titre → href. */
  links: Record<string, string>;
};

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  eacute: "é",
  egrave: "è",
  ecirc: "ê",
  euml: "ë",
  agrave: "à",
  acirc: "â",
  auml: "ä",
  ccedil: "ç",
  icirc: "î",
  iuml: "ï",
  ocirc: "ô",
  ouml: "ö",
  ugrave: "ù",
  ucirc: "û",
  uuml: "ü",
  oelig: "œ",
  OElig: "Œ",
  Eacute: "É",
  Egrave: "È",
  Agrave: "À",
  Ccedil: "Ç",
  laquo: "«",
  raquo: "»",
  rsquo: "’",
  lsquo: "‘",
  ldquo: "“",
  rdquo: "”",
  hellip: "…",
  ndash: "–",
  mdash: "—",
  deg: "°",
  micro: "µ",
  reg: "®",
  trade: "™",
  copy: "©",
  middot: "·",
  times: "×",
  ge: "≥",
  le: "≤",
};

/** Décode les entités XML/HTML, y compris numériques. Appliqué deux fois pour le contenu doublement échappé de VIDAL. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : match;
    }
    return ENTITIES[code] ?? match;
  });
}

/** Du HTML au texte lisible : paragraphes et listes en lignes, balises retirées, espaces resserrés. */
export function htmlToText(html: string): string {
  const decoded = decodeEntities(decodeEntities(html));
  return decodeEntities(
    decoded
      .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|tr|h\d|table)>/gi, "\n")
      .replace(/<li[^>]*>/gi, "• ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function attrsOf(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const match of raw.matchAll(/([\w:-]+)="([^"]*)"/g)) out[match[1]] = decodeEntities(match[2]);
  return out;
}

function firstText(block: string, tag: string): string | null {
  const match = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`));
  return match ? decodeEntities(match[1]).trim() : null;
}

export function parseEntry(block: string): VidalEntry {
  const fields: Record<string, VidalField[]> = {};
  // Les champs simples `<vidal:x a="b">texte</vidal:x>` et vides `<vidal:x a="b"/>`.
  for (const match of block.matchAll(/<vidal:([\w-]+)((?:\s[^>]*?)?)(?:\/>|>([\s\S]*?)<\/vidal:\1>)/g)) {
    const [, name, rawAttrs, inner] = match;
    (fields[name] ??= []).push({ text: inner ? htmlToText(inner) : "", attrs: attrsOf(rawAttrs ?? "") });
  }
  const links: Record<string, string> = {};
  for (const match of block.matchAll(/<link\s([^>]*)\/>/g)) {
    const attrs = attrsOf(match[1]);
    if (attrs.href && attrs.title && !(attrs.title in links)) links[attrs.title] = attrs.href;
  }
  const rawContent = block.match(/<content(?:\s[^>]*)?>([\s\S]*?)<\/content>/);
  return {
    title: firstText(block, "title") ?? "",
    id: firstText(block, "id") ?? "",
    summary: firstText(block, "summary"),
    content: rawContent ? htmlToText(rawContent[1]) || null : null,
    contributors: [...block.matchAll(/<contributor>\s*<name>([\s\S]*?)<\/name>/g)].map((m) => decodeEntities(m[1]).trim()),
    fields,
    links,
  };
}

/** Les entrées d'un flux, et le nombre total annoncé (pagination). */
export function parseFeed(xml: string): { entries: VidalEntry[]; total: number | null } {
  const total = xml.match(/totalResults[^>]*>(\d+)</);
  const entries = [...xml.matchAll(/<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/g)].map((m) => parseEntry(m[1]));
  return { entries, total: total ? Number(total[1]) : null };
}

/** Le premier texte d'un champ `vidal:*`, ou null. */
export function field(entry: VidalEntry, name: string): string | null {
  const value = entry.fields[name]?.[0];
  return value ? value.text || value.attrs.name || null : null;
}

/** Le numéro VIDAL au bout d'un identifiant « vidal://product/5397 » (ou d'un lien « /rest/api/product/5397 »). */
export function vidalNumber(id: string, kind: string): string | null {
  const match = id.match(new RegExp(`${kind}/(\\d+)`));
  return match ? match[1] : null;
}
