import { NextResponse } from "next/server";
import { answerCounterQuestion } from "@/server/services/counter-question";

export const dynamic = "force-dynamic";

/** La question libre au repos, dans l'aperçu (`/poste/ile?essai=demande`), sans agent. N'existe jamais en production (404). */
export async function POST(request: Request) {
  if (process.env.NODE_ENV === "production") return new NextResponse(null, { status: 404 });
  const body = (await request.json().catch(() => ({}))) as { question?: unknown };
  return NextResponse.json(await answerCounterQuestion({ question: typeof body.question === "string" ? body.question : "" }));
}
