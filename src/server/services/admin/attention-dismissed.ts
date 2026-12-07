import { prisma } from "@/server/db/client";
import type { AttentionDismissed } from "@/core/admin/metrics";

/** Les sujets « À traiter » mis à la corbeille, communs à toute l'équipe de la console : clé du sujet → nombre au moment du clic. */
const KEY = "cockpit.attention.dismissed";

export async function loadAttentionDismissed(): Promise<AttentionDismissed> {
  const row = await prisma.platformSetting.findUnique({ where: { key: KEY }, select: { value: true } });
  const value = row?.value;
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).filter(([, n]) => typeof n === "number" && Number.isFinite(n))) as AttentionDismissed;
}

/** `count` null : le sujet revient sur l'accueil. */
export async function setAttentionDismissed(key: string, count: number | null, adminId: string): Promise<void> {
  const current = await loadAttentionDismissed();
  if (count === null) delete current[key];
  else current[key] = count;
  await prisma.platformSetting.upsert({ where: { key: KEY }, update: { value: current, updatedBy: adminId }, create: { key: KEY, value: current, updatedBy: adminId } });
}
