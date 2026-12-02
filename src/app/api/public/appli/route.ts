import { isDeviceId, isPatientApp, recordAppOpen } from "@/server/services/app-installs";

/**
 * L'appli PharmaBoost de l'App Store signale qu'elle a été ouverte (fondateur, 2 déc. 2026) : un téléchargement par téléphone.
 * Seule l'appli est comptée (son agent « PharmaBoostPatients »), jamais un navigateur. Répond toujours 204 : l'appli n'attend rien.
 */
export async function POST(request: Request) {
  if (isPatientApp(request.headers.get("user-agent"))) {
    const body = (await request.json().catch(() => null)) as { id?: unknown } | null;
    if (isDeviceId(body?.id)) await recordAppOpen(body.id).catch((error) => console.error("[appli] ouverture non comptée :", error instanceof Error ? error.message : error));
  }
  return new Response(null, { status: 204 });
}
