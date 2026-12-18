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
export async function recordAppOpen(deviceId: string, now = new Date()): Promise<{ isNew: boolean }> {
  const deviceHash = createHash("sha256").update(`pharmaboost-appli:${deviceId}`).digest("hex");
  // Créé une seule fois : deux ouvertures simultanées du même téléphone ne comptent (et ne préviennent) qu'une fois.
  const created = await prisma.appInstall.createMany({ data: [{ deviceHash, firstSeenAt: now, lastSeenAt: now }], skipDuplicates: true });
  if (created.count === 1) return { isNew: true };
  await prisma.appInstall.update({ where: { deviceHash }, data: { opens: { increment: 1 }, lastSeenAt: now } });
  return { isNew: false };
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

export type AppSpaceRow = { id: string; email: string; firstName: string | null; postalCode: string | null; ageRange: string | null; createdAt: Date; lastSeenAt: Date | null; pharmacy: string | null; pharmacyCity: string | null; declaredPharmacy: string | null; plan: string; offers: boolean };

/**
 * Les espaces créés dans l'appli, du plus récent au plus ancien, pour la console du super admin (fondateur, 2 déc. 2026) : l'adresse
 * e-mail (déchiffrée ici seulement), la pharmacie choisie (ou celle déclarée hors PharmaBoost), la date. Aucune donnée de santé.
 */
export async function listAppSpaces(limit = 500): Promise<AppSpaceRow[]> {
  const { decryptField } = await import("@/server/security/encryption");
  const rows = await prisma.appMember.findMany({
    orderBy: { createdAt: "desc" },
    take: limit,
    select: { id: true, firstName: true, postalCode: true, ageRange: true, emailCipher: true, emailMasked: true, createdAt: true, lastSeenAt: true, plan: true, offersConsentAt: true, homePharmacy: { select: { name: true, city: true } }, joinRequest: { select: { pharmacyName: true, city: true } } },
  });
  return rows.map((row) => {
    let email = row.emailMasked;
    try {
      email = decryptField(row.emailCipher) ?? row.emailMasked;
    } catch {
      // Adresse illisible (clé changée) : la version masquée suffit.
    }
    return {
      id: row.id,
      email,
      firstName: row.firstName,
      postalCode: row.postalCode,
      ageRange: row.ageRange,
      createdAt: row.createdAt,
      lastSeenAt: row.lastSeenAt,
      pharmacy: row.homePharmacy?.name ?? null,
      pharmacyCity: row.homePharmacy?.city ?? null,
      declaredPharmacy: row.joinRequest ? `${row.joinRequest.pharmacyName} (${row.joinRequest.city})` : null,
      plan: row.plan,
      offers: Boolean(row.offersConsentAt),
    };
  });
}
