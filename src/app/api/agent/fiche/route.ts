import { NextResponse } from "next/server";
import { authenticateAgent } from "@/server/services/stock-sync";
import { loadBannerFiche } from "@/server/vidal/banner-fiche";

export const dynamic = "force-dynamic";

/** La fiche VIDAL d'un produit cliqué sur la bannière du poste (fondateur, 7 déc. 2026). Seul le nom du produit est reçu. */
export async function POST(request: Request) {
  const agent = await authenticateAgent(request.headers.get("authorization"));
  if (!agent) return NextResponse.json({ ok: false, error: "Clé d'agent inconnue ou révoquée." }, { status: 401 });
  if (!agent.postId) return NextResponse.json({ ok: false, error: "Réservé aux postes de caisse." }, { status: 403 });
  const body = (await request.json().catch(() => ({}))) as { nom?: unknown };
  const name = typeof body.nom === "string" ? body.nom : "";
  return NextResponse.json(await loadBannerFiche(name), { headers: { "Cache-Control": "no-store" } });
}
