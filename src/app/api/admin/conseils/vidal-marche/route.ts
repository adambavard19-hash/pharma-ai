import { NextResponse } from "next/server";
import { getPlatformSession } from "@/server/auth/platform-session";
import { searchVidalMarket } from "@/server/services/central-advice";

/** Tout le marché VIDAL pour un mot (« magnésium »), à cocher dans la console (fondateur, 4 déc. 2026). Administrateur plateforme. */
export const maxDuration = 60;

export async function GET(request: Request) {
  const session = await getPlatformSession();
  if (!session) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });
  const params = new URL(request.url).searchParams;
  const result = await searchVidalMarket(params.get("q") ?? "", { withoutPrescription: params.get("sansOrdonnance") === "1" });
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
