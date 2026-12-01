"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePlatformSession } from "@/server/auth/platform-session";
import { modifyRobotProposal, refuseRobotProposal, validateRobotProposal } from "@/server/services/robot-proposals";
import { prepareVidalProposals } from "@/server/services/vidal-proposals";
import { fail, ok, type ActionResult } from "./types";

/** « Suggestions du robot » : la pharmacienne de PharmaBoost valide une proposition pour toutes les pharmacies, ou la refuse pour toujours. */

const idSchema = z.object({ id: z.string().min(1).max(64) });

export async function validateRobotProposalAction(payload: z.input<typeof idSchema>): Promise<ActionResult<null>> {
  const session = await requirePlatformSession();
  const parsed = idSchema.safeParse(payload);
  if (!parsed.success) return fail("Proposition invalide.");
  const result = await validateRobotProposal({ id: session.admin.id, fullName: session.admin.fullName }, parsed.data.id);
  if (!result.ok) return fail(result.error);
  revalidatePath("/admin/conseils");
  revalidatePath("/admin/conseils");
  return ok(null, `« ${result.label} » est validé pour toutes les pharmacies. ${result.summary}`);
}

export async function refuseRobotProposalAction(payload: z.input<typeof idSchema>): Promise<ActionResult<null>> {
  const session = await requirePlatformSession();
  const parsed = idSchema.safeParse(payload);
  if (!parsed.success) return fail("Proposition invalide.");
  const result = await refuseRobotProposal({ id: session.admin.id, fullName: session.admin.fullName }, parsed.data.id);
  if (!result.ok) return fail(result.error);
  revalidatePath("/admin/conseils");
  return ok(null, `« ${result.label} » est refusé : le robot ne le proposera plus pour ce médicament.`);
}

const modifySchema = z.object({
  id: z.string().min(1).max(64),
  product: z.object({ ean: z.string().min(7).max(20), name: z.string().min(1).max(200) }),
  sentence: z.string().max(280).nullable(),
});

/** « Modifier » : la base du robot, avec un autre produit conseil, validée pour toutes les pharmacies. */
export async function modifyRobotProposalAction(payload: z.input<typeof modifySchema>): Promise<ActionResult<null>> {
  const session = await requirePlatformSession();
  const parsed = modifySchema.safeParse(payload);
  if (!parsed.success) return fail("Choisissez le produit à proposer.");
  const result = await modifyRobotProposal({ id: session.admin.id, fullName: session.admin.fullName }, parsed.data.id, { product: parsed.data.product, sentence: parsed.data.sentence });
  if (!result.ok) return fail(result.error);
  revalidatePath("/admin/conseils");
  return ok(null, `« ${result.label} » est validé pour toutes les pharmacies. Le produit du robot ne sera plus proposé pour ce médicament.`);
}

const bulkSchema = z.object({ ids: z.array(z.string().min(1).max(64)).min(1).max(300) });

/**
 * « Valider les suggestions affichées » (fondateur, 1er déc. 2026 : « Donna valide en masse ») : la pharmacienne filtre un groupe
 * (une famille, un mot) puis valide toutes ses suggestions d'un clic. Chacune passe par la même validation qu'à l'unité.
 */
export async function validateRobotProposalsAction(payload: z.input<typeof bulkSchema>): Promise<ActionResult<{ validated: number; failed: number }>> {
  const session = await requirePlatformSession();
  const parsed = bulkSchema.safeParse(payload);
  if (!parsed.success) return fail("Aucune suggestion à valider.");
  const admin = { id: session.admin.id, fullName: session.admin.fullName };
  let validated = 0;
  let failed = 0;
  for (const id of [...new Set(parsed.data.ids)]) {
    const result = await validateRobotProposal(admin, id);
    if (result.ok) validated += 1;
    else failed += 1;
  }
  revalidatePath("/admin/conseils");
  return ok({ validated, failed }, `${validated} suggestion${validated > 1 ? "s" : ""} validée${validated > 1 ? "s" : ""} pour toutes les pharmacies.${failed > 0 ? ` ${failed} n'ont pas pu l'être (déjà tranchées ou produit introuvable).` : ""}`);
}

/** « Préparer des suggestions avec VIDAL » : quelques familles de médicaments par clic, le temps d'une requête. */
export async function prepareVidalProposalsAction(): Promise<ActionResult<null>> {
  await requirePlatformSession();
  const report = await prepareVidalProposals({ maxDrugs: 6 });
  if ("error" in report) return fail(report.error);
  revalidatePath("/admin/conseils");
  const parts = [
    `${report.created} nouvelle${report.created > 1 ? "s" : ""} suggestion${report.created > 1 ? "s" : ""} pour ${report.drugsConsidered} famille${report.drugsConsidered > 1 ? "s" : ""} de médicaments.`,
    report.droppedBySafety.length > 0 ? `${report.droppedBySafety.length} écartée(s) par VIDAL (interaction).` : null,
    report.remaining > 0 ? `Encore ${report.remaining} famille${report.remaining > 1 ? "s" : ""} à préparer : recliquez.` : "Toutes les familles des stocks sont préparées.",
  ];
  return ok(null, parts.filter(Boolean).join(" "));
}
