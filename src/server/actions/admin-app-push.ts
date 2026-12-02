"use server";

import { revalidatePath } from "next/cache";
import { requirePlatformSession } from "@/server/auth/platform-session";
import { parsePushCampaign } from "@/core/patient-app/push-campaign";
import { countAudience, sendAppPushCampaign } from "@/server/services/app-push";
import { fail, ok, type ActionResult } from "./types";

type Payload = { title?: string; body?: string; screen?: string; pharmacyId?: string; ageRange?: string; department?: string };

/** Combien de téléphones recevraient cette notification (avant d'envoyer). */
export async function countAppPushAudienceAction(payload: Payload): Promise<ActionResult<{ count: number }>> {
  await requirePlatformSession();
  const parsed = parsePushCampaign({ ...payload, title: payload.title || "xxx", body: payload.body || "xxxxx" });
  if (!parsed.ok) return fail(parsed.error);
  return ok({ count: await countAudience(parsed.input.audience) });
}

/** Envoie une notification aux téléphones de l'appli patients (fondateur, 2 déc. 2026). */
export async function sendAppPushAction(payload: Payload): Promise<ActionResult<{ targeted: number; sent: number }>> {
  const session = await requirePlatformSession();
  const parsed = parsePushCampaign(payload ?? {});
  if (!parsed.ok) return fail(parsed.error);
  const result = await sendAppPushCampaign(parsed.input, session.admin.fullName);
  if (!result.configured) return fail("Les notifications ne sont pas encore branchées : la clé Apple (APNs) manque. Rien n'est parti.");
  revalidatePath("/admin/appli");
  return ok({ targeted: result.targeted, sent: result.sent }, `Envoyée à ${result.sent} téléphone${result.sent > 1 ? "s" : ""} sur ${result.targeted}.`);
}
