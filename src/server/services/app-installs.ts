import "server-only";
import { createHash } from "node:crypto";
import { prisma } from "@/server/db/client";
import { startOfParisDay } from "@/server/services/counter-dashboard";

/** L'identifiant tiré au hasard par l'appli à sa première ouverture (un UUID) : rien d'autre n'est accepté. */
export function isDeviceId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

/** L'appli de l'App Store ajoute « PharmaBoostPatients » à son agent : un navigateur ordinaire n'est jamais compté. */
export function isPatientApp(userAgent: string | null): boolean {
  return Boolean(userAgent && /PharmaBoostPatients/.test(userAgent));
}

/** Une ouverture de l'appli : un téléphone nouveau compte un téléchargement, un téléphone connu une ouverture de plus. */
export async function recordAppOpen(deviceId: string, now = new Date()): Promise<void> {
  const deviceHash = createHash("sha256").update(`pharmaboost-appli:${deviceId}`).digest("hex");
  await prisma.appInstall.upsert({ where: { deviceHash }, create: { deviceHash, firstSeenAt: now, lastSeenAt: now }, update: { opens: { increment: 1 }, lastSeenAt: now } });
}

export type AppStats = { downloads: number; downloadsToday: number; activeWeek: number; spaces: number; spacesToday: number };

/** Les chiffres de l'appli pour la console : téléchargements (téléphones qui l'ont ouverte), espaces créés, actifs sur 7 jours. */
export async function countAppStats(now = new Date()): Promise<AppStats> {
  const today = startOfParisDay(now);
  const week = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const [downloads, downloadsToday, activeWeek, spaces, spacesToday] = await Promise.all([
    prisma.appInstall.count(),
    prisma.appInstall.count({ where: { firstSeenAt: { gte: today } } }),
    prisma.appInstall.count({ where: { lastSeenAt: { gte: week } } }),
    prisma.appMember.count(),
    prisma.appMember.count({ where: { createdAt: { gte: today } } }),
  ]);
  return { downloads, downloadsToday, activeWeek, spaces, spacesToday };
}
