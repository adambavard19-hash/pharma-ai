import "server-only";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/server/db/client";
import { recordAudit } from "@/server/audit/log";
import { MODULE_CATALOGUE_KEY, MODULES_SETTING_KEY, choicesOf, customModuleCode, moduleOfProduct, parseModuleDraft, readModuleCatalogue, storedCatalogue, type AdviceModuleChoice, type ModuleDefinition } from "@/core/ai/advice-modules";

/**
 * Les modules de conseil d'une pharmacie (fondateur, 29 oct. 2026), gardés dans SES paramètres (`Pharmacy.settings.modules`) :
 * pas de table de plus. Le titulaire les choisit dans « Mes modules » ; l'équipe PharmaBoost peut les régler depuis la console.
 */

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** Le catalogue des modules (les trois de PharmaBoost + ceux créés dans la console), avec leurs gammes et leur statut. */
export async function loadModuleCatalogue(): Promise<ModuleDefinition[]> {
  const row = await prisma.platformSetting.findUnique({ where: { key: MODULE_CATALOGUE_KEY } }).catch(() => null);
  return readModuleCatalogue(row?.value ?? null);
}

/** Les modules d'une pharmacie, prêts pour le moteur : seulement ceux VALIDÉS dans la console, avec leurs gammes. */
export async function loadAdviceModules(pharmacyId: string): Promise<AdviceModuleChoice[]> {
  const [pharmacy, catalogue] = await Promise.all([prisma.pharmacy.findUnique({ where: { id: pharmacyId }, select: { settings: true } }), loadModuleCatalogue()]);
  return choicesOf(asObject(pharmacy?.settings)[MODULES_SETTING_KEY], catalogue);
}

async function writeCatalogue(modules: ModuleDefinition[], adminId: string, metadata: Record<string, unknown>): Promise<void> {
  const value = storedCatalogue(modules) as Prisma.InputJsonValue;
  await prisma.platformSetting.upsert({ where: { key: MODULE_CATALOGUE_KEY }, update: { value, updatedBy: adminId }, create: { key: MODULE_CATALOGUE_KEY, value, updatedBy: adminId } });
  await recordAudit({ action: "platform.setting_updated", entityType: "PlatformSetting", entityId: MODULE_CATALOGUE_KEY, platformAdminId: adminId, metadata });
}

export type ModuleOperation =
  | { kind: "CREATE"; draft: unknown }
  | { kind: "UPDATE"; code: string; draft: unknown }
  | { kind: "VALIDATE"; code: string }
  | { kind: "UNVALIDATE"; code: string }
  | { kind: "DELETE"; code: string };

/**
 * Créer, modifier, valider, remettre en brouillon ou supprimer un module (fondateur, 4 déc. 2026). Un module créé naît en
 * BROUILLON : aucune pharmacie ne le voit tant qu'il n'est pas validé. Les trois modules PharmaBoost se complètent (gammes),
 * sans se supprimer ni se renommer.
 */
export async function applyModuleOperation(operation: ModuleOperation, adminId: string): Promise<{ ok: true; module: ModuleDefinition | null } | { ok: false; error: string }> {
  const catalogue = await loadModuleCatalogue();
  if (operation.kind === "CREATE") {
    const parsed = parseModuleDraft(operation.draft);
    if (!parsed.ok) return parsed;
    let code = customModuleCode(parsed.value.label);
    for (let n = 2; catalogue.some((item) => item.code === code); n += 1) code = `${customModuleCode(parsed.value.label).slice(0, 34)}_${n}`;
    const created: ModuleDefinition = { code, ...parsed.value, builtIn: false, status: "DRAFT" };
    await writeCatalogue([...catalogue, created], adminId, { operation: "CREATE", code });
    return { ok: true, module: created };
  }
  const current = catalogue.find((item) => item.code === operation.code);
  if (!current) return { ok: false, error: "Module introuvable." };
  if (operation.kind === "UPDATE") {
    const parsed = parseModuleDraft(operation.draft);
    if (!parsed.ok) return parsed;
    const next: ModuleDefinition = current.builtIn ? { ...current, gammes: parsed.value.gammes } : { ...current, ...parsed.value };
    await writeCatalogue(catalogue.map((item) => (item.code === current.code ? next : item)), adminId, { operation: "UPDATE", code: current.code, gammes: next.gammes });
    return { ok: true, module: next };
  }
  if (current.builtIn) return { ok: false, error: "Les modules PharmaBoost restent en ligne : complétez leurs gammes." };
  if (operation.kind === "DELETE") {
    await writeCatalogue(catalogue.filter((item) => item.code !== current.code), adminId, { operation: "DELETE", code: current.code });
    return { ok: true, module: null };
  }
  const next: ModuleDefinition = { ...current, status: operation.kind === "VALIDATE" ? "VALIDATED" : "DRAFT" };
  await writeCatalogue(catalogue.map((item) => (item.code === current.code ? next : item)), adminId, { operation: operation.kind, code: current.code });
  return { ok: true, module: next };
}

export type ModulesActor = { userId: string } | { platformAdminId: string };

export async function saveAdviceModules(pharmacyId: string, codes: unknown, actor: ModulesActor): Promise<{ ok: true; modules: string[] } | { ok: false; error: string }> {
  // Seuls les modules VALIDÉS du catalogue s'enregistrent : un brouillon ne se choisit pas.
  const modules = choicesOf(codes, await loadModuleCatalogue()).map((choice) => choice.code);
  const current = await prisma.pharmacy.findUnique({ where: { id: pharmacyId }, select: { settings: true } });
  if (!current) return { ok: false, error: "Pharmacie introuvable." };
  const settings = { ...asObject(current.settings), [MODULES_SETTING_KEY]: modules };
  await prisma.pharmacy.update({ where: { id: pharmacyId }, data: { settings: settings as Prisma.InputJsonValue } });
  await recordAudit({
    action: "advice.modules_saved",
    entityType: "Pharmacy",
    entityId: pharmacyId,
    pharmacyId,
    userId: "userId" in actor ? actor.userId : null,
    ...("platformAdminId" in actor ? { platformAdminId: actor.platformAdminId } : {}),
    metadata: { modules },
  });
  return { ok: true, modules };
}

/** Pour la console : chaque pharmacie et ses modules. */
export async function listPharmacyModules(): Promise<{ id: string; name: string; city: string | null; modules: string[]; isDemo: boolean }[]> {
  const [rows, catalogue] = await Promise.all([prisma.pharmacy.findMany({ select: { id: true, name: true, city: true, isDemo: true, settings: true }, orderBy: { name: "asc" } }), loadModuleCatalogue()]);
  return rows.map((row) => ({ id: row.id, name: row.name, city: row.city, isDemo: row.isDemo, modules: choicesOf(asObject(row.settings)[MODULES_SETTING_KEY], catalogue).map((choice) => choice.code) }));
}

/** Combien de produits du stock de la pharmacie tombent dans chaque module : ce que le choix change vraiment. */
export async function stockModuleCounts(pharmacyId: string): Promise<Record<string, number>> {
  const [products, catalogue] = await Promise.all([prisma.product.findMany({ where: { pharmacyId, isActive: true, deletedAt: null }, select: { name: true, brand: true, category: true, ean: true } }), loadModuleCatalogue()]);
  const counts: Record<string, number> = {};
  // Chaque module compté seul : un produit Pranarôm compte pour l'aromathérapie même si la pharmacie n'a rien coché.
  const validated = catalogue.filter((item) => item.status === "VALIDATED").map((item) => ({ code: item.code, gammes: item.gammes }));
  for (const product of products) {
    for (const choice of validated) if (moduleOfProduct(product, [choice])) counts[choice.code] = (counts[choice.code] ?? 0) + 1;
  }
  return counts;
}
