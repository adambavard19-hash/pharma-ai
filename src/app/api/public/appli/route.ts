import { after } from "next/server";
import { isDeviceId, isPatientApp, recordAppOpen } from "@/server/services/app-installs";
import { alertNewDownload } from "@/server/services/app-member-emails";

/**
 * L'appli PharmaBoost de l'App Store signale qu'elle a été ouverte (fondateur, 2 déc. 2026) : un téléchargement par téléphone.
 * Seule l'appli est comptée (son agent « PharmaBoostPatients »), jamais un navigateur. Répond toujours 204 : l'appli n'attend rien.
 */
export async function POST(request: Request) {
  if (isPatientApp(request.headers.get("user-agent"))) {
    const body = (await request.json().catch(() => null)) as { id?: unknown } | null;
    if (isDeviceId(body?.id)) {
      const opened = await recordAppOpen(body.id).catch((error) => {
        console.error("[appli] ouverture non comptée :", error instanceof Error ? error.message : error);
        return null;
      });
      // Un téléphone nouveau : le fondateur reçoit un e-mail (17 déc. 2026), envoyé après la réponse.
      if (opened?.isNew) after(() => alertNewDownload());
    }
  }
  return new Response(null, { status: 204 });
}
