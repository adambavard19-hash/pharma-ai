import { cookies } from "next/headers";
import { isPatientApp } from "@/server/services/app-installs";
import { registerAppPushDevice } from "@/server/services/app-push";
import { APP_SESSION_COOKIE, memberFromSession } from "@/server/services/app-members";

/** L'appli patients donne le jeton de notifications du téléphone (après l'accord de la personne). Seule l'appli est écoutée. */
export async function POST(request: Request) {
  if (!isPatientApp(request.headers.get("user-agent"))) return new Response(null, { status: 204 });
  const body = (await request.json().catch(() => null)) as { token?: unknown; environment?: unknown } | null;
  const member = await memberFromSession((await cookies()).get(APP_SESSION_COOKIE)?.value).catch(() => null);
  const ok = typeof body?.token === "string" && (await registerAppPushDevice(body.token, body.environment === "development" ? "development" : "production", member?.id ?? null).catch(() => false));
  return new Response(null, { status: ok ? 204 : 400 });
}
