import { NextResponse } from "next/server";
import { loadBannerFiche } from "@/server/vidal/banner-fiche";

export const dynamic = "force-dynamic";

/** La fiche VIDAL d'un produit de la bannière, dans l'aperçu seulement (404 en production : au poste, elle passe par l'agent). */
export async function GET(request: Request) {
  if (process.env.NODE_ENV === "production") return new NextResponse(null, { status: 404 });
  const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  return NextResponse.json(await loadBannerFiche(query));
}
