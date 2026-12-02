import "server-only";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/server/db/client";
import { isDeviceToken } from "@/core/push/apns";
import { ageRangeLabel } from "@/core/patient-app/profile";
import { campaignPayload, type PushAudience, type PushCampaignInput } from "@/core/patient-app/push-campaign";
import { deliverApns } from "@/server/services/push";

/** Un téléphone de l'appli patients accepte les notifications : son jeton, et son espace s'il est connecté. */
export async function registerAppPushDevice(token: string, environment: "production" | "development", memberId: string | null): Promise<boolean> {
  if (!isDeviceToken(token)) return false;
  await prisma.appPushDevice.upsert({
    where: { token },
    create: { token, environment, memberId },
    update: { environment, disabledAt: null, ...(memberId ? { memberId } : {}) },
  });
  return true;
}

/** Les téléphones visés : tous, ou ceux d'une pharmacie, d'une tranche d'âge, d'un département (d'après le profil de l'espace). */
function audienceWhere(audience: PushAudience): Prisma.AppPushDeviceWhereInput {
  const member: Prisma.AppMemberWhereInput = {};
  if (audience.pharmacyId) member.homePharmacyId = audience.pharmacyId;
  if (audience.ageRange) member.ageRange = audience.ageRange;
  if (audience.department) member.postalCode = { startsWith: audience.department };
  return { disabledAt: null, ...(Object.keys(member).length ? { member } : {}) };
}

export async function countAudience(audience: PushAudience): Promise<number> {
  return prisma.appPushDevice.count({ where: audienceWhere(audience) });
}

async function audienceLabel(audience: PushAudience): Promise<string> {
  const parts: string[] = [];
  if (audience.pharmacyId) parts.push((await prisma.pharmacy.findUnique({ where: { id: audience.pharmacyId }, select: { name: true } }))?.name ?? "une pharmacie");
  if (audience.ageRange) parts.push(ageRangeLabel(audience.ageRange) ?? audience.ageRange);
  if (audience.department) parts.push(`département ${audience.department}`);
  return parts.length ? parts.join(" · ") : "Tous les téléphones";
}

/** Envoie une notification écrite dans la console, et la garde dans l'historique. */
export async function sendAppPushCampaign(input: PushCampaignInput, createdByName: string): Promise<{ targeted: number; sent: number; configured: boolean }> {
  const devices = await prisma.appPushDevice.findMany({ where: audienceWhere(input.audience), select: { id: true, token: true, environment: true } });
  const now = new Date();
  const result = await deliverApns(devices, campaignPayload(input), (id) => prisma.appPushDevice.update({ where: { id }, data: { disabledAt: now } }));
  if (result.configured) {
    await prisma.appPushCampaign.create({
      data: { title: input.title, body: input.body, screen: input.screen, audience: input.audience as Prisma.InputJsonValue, audienceLabel: await audienceLabel(input.audience), targeted: devices.length, sent: result.sent, createdByName },
    });
  }
  return { targeted: devices.length, sent: result.sent, configured: result.configured };
}

export async function listAppPushCampaigns(limit = 30) {
  return prisma.appPushCampaign.findMany({ orderBy: { createdAt: "desc" }, take: limit });
}

export async function countAppPushDevices(): Promise<number> {
  return prisma.appPushDevice.count({ where: { disabledAt: null } });
}
