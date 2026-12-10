/**
 * Le score du jour sur la bannière (fondateur, 10 déc. 2026 : « une barre qui s'affiche sur leur comptoir, 1 sur 15, 2 sur 15…
 * et un petit chiffre s'ils sont numéro 1, numéro 2, numéro 3 ») : les ventes d'aujourd'hui de la personne de ce comptoir, celles
 * avec un conseil vendu face à l'objectif de 10 %, sa place dans l'équipe, ses bilans envoyés. Aucun montant, aucun patient.
 * Module pur : calculé par le serveur (signe de vie du poste), porté par l'agent, dessiné par la bannière.
 */
export type CounterScore = {
  /** Ventes terminées aujourd'hui. */
  sales: number;
  /** Ventes avec au moins un conseil vendu. */
  withAdvice: number;
  /** L'objectif du jour : 10 % des ventes, au moins 1 dès la première vente. */
  goal: number;
  /** Sa place dans l'équipe aujourd'hui (1 = premier) ; 0 : pas encore classé. */
  rank: number;
  /** Combien de personnes de l'équipe ont vendu aujourd'hui. */
  of: number;
  /** Bilans conseil envoyés au patient aujourd'hui. */
  reportsSent: number;
};

export function dailyGoalFor(sales: number, target: number): number {
  return sales > 0 ? Math.max(1, Math.ceil(sales * target - 1e-9)) : 0;
}

type PersonDay = { who: string; sales: number; withAdvice: number; sold: number; reportsSent: number };

/** Le score de `who` parmi l'équipe du jour ; le classement : ventes avec un conseil, puis conseils vendus, puis ventes. */
export function counterScore(people: readonly PersonDay[], who: string | null, target: number, teamNames?: ReadonlySet<string>): CounterScore {
  const team = people.filter((person) => !teamNames || teamNames.has(person.who) || person.who === who);
  const ranked = [...team].sort((a, b) => b.withAdvice - a.withAdvice || b.sold - a.sold || b.sales - a.sales);
  const index = who ? ranked.findIndex((person) => person.who === who) : -1;
  const mine = index >= 0 ? ranked[index] : null;
  const sales = mine?.sales ?? 0;
  return { sales, withAdvice: mine?.withAdvice ?? 0, goal: dailyGoalFor(sales, target), rank: index >= 0 ? index + 1 : 0, of: ranked.length, reportsSent: mine?.reportsSent ?? 0 };
}

const COUNT = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value >= 0 && value < 100_000 ? Math.floor(value) : null);

/** Un score reçu de l'agent, vérifié ; malformé : rien. */
export function parseCounterScore(raw: unknown): CounterScore | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const fields = ["sales", "withAdvice", "goal", "rank", "of", "reportsSent"] as const;
  const out: Partial<CounterScore> = {};
  for (const field of fields) {
    const n = COUNT(value[field]);
    if (n === null) return null;
    out[field] = n;
  }
  return out as CounterScore;
}

export const rankText = (rank: number) => (rank === 1 ? "1er" : `${rank}e`);
