import { NextResponse } from "next/server";
import { authenticateAgent } from "@/server/services/stock-sync";
import { answerCounterQuestion } from "@/server/services/counter-question";

export const dynamic = "force-dynamic";

/** La question libre du pharmacien, bannière au repos (fondateur, 7 déc. 2026) : la réponse lue dans VIDAL. */
export async function POST(request: Request) {
  const agent = await authenticateAgent(request.headers.get("authorization"));
  if (!agent) return NextResponse.json({ ok: false, error: "Clé d'agent inconnue ou révoquée." }, { status: 401 });
  if (!agent.postId) return NextResponse.json({ ok: false, error: "Réservé aux postes de caisse." }, { status: 403 });
  const body = (await request.json().catch(() => ({}))) as { question?: unknown };
  const result = await answerCounterQuestion({ question: typeof body.question === "string" ? body.question : "", pharmacyIsDemo: agent.pharmacyIsDemo });
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
