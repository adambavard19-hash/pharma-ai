import { NextResponse } from "next/server";
import { getPlatformSession } from "@/server/auth/platform-session";
import { searchVidalMarket } from "@/server/services/central-advice";

/** Un produit VIDAL à choisir pendant la frappe (étape d'une routine) : les 100 premiers résultats, sans ordonnance. Administrateur plateforme. */
export async function GET(request: Request) {
  const session = await getPlatformSession();
  if (!session) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });
  const query = new URL(request.url).searchParams.get("q") ?? "";
  const result = await searchVidalMarket(query, { withoutPrescription: true, firstPageOnly: true });
  return NextResponse.json({ configured: result.configured, results: result.results.slice(0, 40) }, { headers: { "Cache-Control": "no-store" } });
}
