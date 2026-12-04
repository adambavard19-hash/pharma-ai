"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/server/auth/session";
import { requirePlatformSession } from "@/server/auth/platform-session";
import { PERMISSIONS } from "@/server/rbac/permissions";
import { applyModuleOperation, saveAdviceModules } from "@/server/services/advice-modules";
import { fail, ok, type ActionResult } from "./types";

/**
 * Les modules de conseil (fondateur, 29 oct. 2026) : le titulaire choisit les siens pour SA pharmacie (celle de la session,
 * jamais un identifiant reçu) ; l'équipe PharmaBoost peut régler ceux de n'importe quelle pharmacie depuis la console.
 */

// Les codes sont revérifiés contre le catalogue VALIDÉ par le service : un brouillon ou un code inconnu ne s'enregistre pas.
const codesSchema = z.array(z.string().regex(/^[A-Z0-9_]{2,48}$/)).max(40);

const message = (count: number) => (count === 0 ? "Aucun module : PharmaBoost choisit le meilleur produit, sans orientation." : "Vos modules sont enregistrés : ils passent devant dès la prochaine vente.");

export async function saveMyAdviceModulesAction(payload: { modules: string[] }): Promise<ActionResult<null>> {
  const session = await requirePermission(PERMISSIONS.LAB_PROGRAMS_MANAGE);
  const parsed = codesSchema.safeParse(payload?.modules);
  if (!parsed.success) return fail("Choix de modules invalide.");
  const result = await saveAdviceModules(session.scope.pharmacyId, parsed.data, { userId: session.scope.userId });
  if (!result.ok) return fail(result.error);
  revalidatePath("/parametres/laboratoires/modules");
  return ok(null, message(result.modules.length));
}

export async function savePharmacyModulesAction(payload: { pharmacyId: string; modules: string[] }): Promise<ActionResult<null>> {
  const session = await requirePlatformSession();
  const parsed = z.object({ pharmacyId: z.string().min(1).max(64), modules: codesSchema }).safeParse(payload);
  if (!parsed.success) return fail("Choix de modules invalide.");
  const result = await saveAdviceModules(parsed.data.pharmacyId, parsed.data.modules, { platformAdminId: session.admin.id });
  if (!result.ok) return fail(result.error);
  revalidatePath("/admin/conseils/modules");
  return ok(null, "Modules enregistrés pour cette pharmacie, dès la prochaine vente.");
}

const draftSchema = z.object({ label: z.string().max(120), short: z.string().max(60).optional(), description: z.string().max(400).optional(), gammes: z.array(z.string().max(80)).max(80).optional() });
const operationSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("CREATE"), draft: draftSchema }),
  z.object({ kind: z.literal("UPDATE"), code: z.string().max(48), draft: draftSchema }),
  z.object({ kind: z.literal("VALIDATE"), code: z.string().max(48) }),
  z.object({ kind: z.literal("UNVALIDATE"), code: z.string().max(48) }),
  z.object({ kind: z.literal("DELETE"), code: z.string().max(48) }),
]);

const OPERATION_MESSAGES = { CREATE: "Module créé en brouillon : aucune pharmacie ne le voit avant sa validation.", UPDATE: "Module enregistré.", VALIDATE: "Module validé : les pharmacies peuvent le choisir.", UNVALIDATE: "Module remis en brouillon : les pharmacies ne le voient plus.", DELETE: "Module supprimé." } as const;

/** Le catalogue des modules (fondateur, 4 déc. 2026) : créer, compléter les gammes, valider un par un. Équipe PharmaBoost. */
export async function moduleOperationAction(payload: z.input<typeof operationSchema>): Promise<ActionResult<null>> {
  const session = await requirePlatformSession();
  const parsed = operationSchema.safeParse(payload);
  if (!parsed.success) return fail("Module invalide.");
  const result = await applyModuleOperation(parsed.data, session.admin.id);
  if (!result.ok) return fail(result.error);
  revalidatePath("/admin/conseils/modules");
  revalidatePath("/parametres/laboratoires/modules");
  return ok(null, OPERATION_MESSAGES[parsed.data.kind]);
}
