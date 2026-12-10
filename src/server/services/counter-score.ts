import "server-only";
import { loadClosedSales } from "@/server/services/counter-history";
import { listMembers } from "@/server/services/comptoirs";
import { ATTACH_TARGET, buildSalesReport, resolveReportRange } from "@/core/counter/sales-report";
import { counterScore, type CounterScore } from "@/core/poste/counter-score";
import { TIME_ZONE } from "@/config/constants";

/**
 * Le score du jour d'un comptoir pour sa bannière : la personne attribuée à ce poste (sinon le poste lui-même), ses ventes
 * d'aujourd'hui face à l'objectif de 10 %, sa place dans l'équipe. Toujours borné à UNE officine. Aucun montant.
 */
export async function loadCounterScore(input: { pharmacyId: string; assignedUserId: string | null; postLabel: string | null; now?: Date }): Promise<CounterScore | null> {
  const now = input.now ?? new Date();
  const range = resolveReportRange("jour", now, TIME_ZONE);
  const [sales, members] = await Promise.all([loadClosedSales({ pharmacyId: input.pharmacyId, from: range.from, to: range.to }), listMembers(input.pharmacyId)]);
  const who = (input.assignedUserId ? members.find((member) => member.id === input.assignedUserId)?.name : null) ?? input.postLabel ?? null;
  if (!who) return null;
  const report = buildSalesReport({ range, sales, now, timeZone: TIME_ZONE });
  return counterScore(report.byPerson, who, ATTACH_TARGET, new Set(members.map((member) => member.name)));
}
