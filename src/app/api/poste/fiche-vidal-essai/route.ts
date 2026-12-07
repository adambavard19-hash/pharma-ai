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
    const hit = await findByName(query);
    if (!hit) return NextResponse.json({ ok: false, error: "Produit introuvable dans VIDAL." });
    const sheet = await vidalSheet(hit.vidalId, { withDocument: true });
    if (!sheet) return NextResponse.json({ ok: false, error: "Fiche VIDAL illisible." });
    if (new URL(request.url).searchParams.has("brut")) return NextResponse.json({ monograph: sheet.monograph ? plainText(sheet.monograph) : null });
    return NextResponse.json({ ok: true, fiche: ficheOf(sheet) });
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
  if (/^\d{7,13}$/.test(query)) return (await findVidalProducts(query, 1))[0];
  const words = query.split(/\s+/).filter((word) => !/^(\d+([.,]\d+)?)?(ml|g|mg|l|cl|cp|gel|gelules?|comprimes?|x\d+|\d+)$/i.test(word));
  const brand = fold(words[0] ?? "");
  const asked = fold(query);
  const doses = [...asked.matchAll(/\b(\d+(?:[.,]\d+)?)\s?mg\b/g)].map((match) => match[1]);
  // Une forme enfant ou bébé n'est jamais prise pour la forme adulte (posologie différente), sauf si le libellé le dit.
  const otherPublic = (name: string) => /\b(enfants?|bebes?|nourrissons?|junior|kids?)\b/.test(fold(name)) && !/\b(enfants?|bebes?|nourrissons?|junior|kids?)\b/.test(asked);
  for (let size = Math.min(words.length, 6); size >= Math.min(2, words.length); size--) {
    const hits = await findVidalProducts(words.slice(0, size).join(" "), 5);
    const fitting = hits.filter((candidate) => fold(candidate.name).includes(brand) && !otherPublic(candidate.name));
    // Le dosage du libellé (« 200 MG ») départage : jamais 100 mg pour 200 mg quand VIDAL a le bon.
    const hit = fitting.find((candidate) => doses.length > 0 && doses.every((dose) => new RegExp(`\\b${dose}\\s?mg\\b`).test(fold(candidate.name)))) ?? fitting[0];
    if (hit) return hit;
  }
  return undefined;
}
