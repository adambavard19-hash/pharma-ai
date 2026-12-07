import { NextResponse } from "next/server";
import { findVidalProducts, vidalConfigured, vidalSheet } from "@/server/vidal/facts";
import { ficheOf, plainText } from "@/core/vidal/fiche";

export const dynamic = "force-dynamic";

/**
 * La fiche VIDAL d'un produit de la bannière, dans l'aperçu (fondateur, 6 déc. 2026 : « toujours pouvoir cliquer sur le produit
 * et avoir sa fiche complète, qui vient de VIDAL »). 404 en production : au poste, la demande passera par le logiciel du poste.
 */
export async function GET(request: Request) {
  if (process.env.NODE_ENV === "production") return new NextResponse(null, { status: 404 });
  const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (query.length < 2) return NextResponse.json({ ok: false, error: "Produit manquant." }, { status: 400 });
  if (!vidalConfigured()) return NextResponse.json({ ok: false, error: "VIDAL n'est pas branché sur ce serveur." });
  try {
    const { hit, otherDose } = await findByName(query);
    if (!hit) return NextResponse.json({ ok: false, error: "Produit introuvable dans VIDAL." });
    const sheet = await vidalSheet(hit.vidalId, { withDocument: true });
    if (!sheet) return NextResponse.json({ ok: false, error: "Fiche VIDAL illisible." });
    if (new URL(request.url).searchParams.has("brut")) return NextResponse.json({ classes: sheet.classes, atc: sheet.atc, monograph: sheet.monograph ? plainText(sheet.monograph) : null });
    return NextResponse.json({ ok: true, fiche: { ...ficheOf(sheet), ...(otherDose ? { otherDose: true } : {}) } });
  } catch {
    return NextResponse.json({ ok: false, error: "VIDAL ne répond pas." });
  }
}

const fold = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/**
 * Un libellé de logiciel de caisse (« CERAVE CREME LAVANTE HYDRATANTE 236ML ») ne se trouve pas tel quel dans VIDAL : on retire
 * contenances et dosages, puis on raccourcit mot par mot (jamais sous deux mots) ; le produit trouvé doit porter le premier mot
 * (la marque), sinon rien — jamais la fiche d'un autre produit. Un code-barres, quand on l'a, est cherché tel quel.
 */
async function findByName(query: string) {
  if (/^\d{7,13}$/.test(query)) return { hit: (await findVidalProducts(query, 1))[0], otherDose: false };
  const words = query.split(/\s+/).filter((word) => !/^(\d+([.,]\d+)?)?(ml|g|mg|l|cl|cp|gel|gelules?|comprimes?|x\d+|\d+)$/i.test(word));
  const brand = fold(words[0] ?? "");
  const asked = fold(query);
  const doses = [...asked.matchAll(/\b(\d+(?:[.,]\d+)?)\s?(mg|g)\b/g)].map((match) => ({ value: match[1], unit: match[2] }));
  // Une forme enfant ou bébé n'est jamais prise pour la forme adulte (posologie différente), sauf si le libellé le dit.
  const otherPublic = (name: string) => /\b(enfants?|bebes?|nourrissons?|junior|kids?)\b/.test(fold(name)) && !/\b(enfants?|bebes?|nourrissons?|junior|kids?)\b/.test(asked);
  // Le libellé avec son dosage d'abord (« AMOXICILLINE BIOGARAN 1 g »), puis raccourci.
  const doseText = doses.map((dose) => `${dose.value} ${dose.unit}`).join(" ");
  const attempts = [...(doseText ? [`${words.slice(0, 3).join(" ")} ${doseText}`] : []), ...Array.from({ length: Math.max(0, Math.min(words.length, 6) - Math.min(2, words.length) + 1) }, (_, i) => words.slice(0, Math.min(words.length, 6) - i).join(" "))];
  for (const attempt of attempts) {
    const hits = await findVidalProducts(attempt, 10);
    // Une association (« AMOXICILLINE/ACIDE CLAVULANIQUE ») n'est jamais prise pour le produit seul.
    const combined = (name: string) => /[/+]/.test(name) && !/[/+]/.test(query);
    const fitting = hits.filter((candidate) => fold(candidate.name).includes(brand) && !otherPublic(candidate.name) && !combined(candidate.name));
    // Le dosage du libellé (« 200 MG ») départage : jamais 100 mg pour 200 mg quand VIDAL a le bon.
    const exact = fitting.find((candidate) => doses.length > 0 && doses.every((dose) => new RegExp(`\\b${dose.value}\\s?${dose.unit}\\b`).test(fold(candidate.name))));
    if (exact) return { hit: exact, otherDose: false };
    // Pas le même dosage dans VIDAL : la fiche de la même spécialité, et la bannière le DIT (jamais un dosage faux en silence).
    if (fitting[0]) return { hit: fitting[0], otherDose: doses.length > 0 };
  }
  return { hit: undefined, otherDose: false };
}
