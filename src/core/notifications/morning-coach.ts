import { renderEmail, type EmailBlock, type EmailContext, type RenderedEmail } from "@/core/platform/email-layout";

/**
 * Le petit mot du matin à chaque pharmacien (fondateur, 10 déc. 2026 : « les encourager à utiliser les ventes des bannières ») :
 * SA journée d'hier au comptoir, face à l'objectif de 10 % des ventes avec un conseil vendu, sa place dans l'équipe et le conseil
 * qui a le mieux marché. Aucun montant (un membre n'en voit jamais), aucune donnée de patient. Rien sans vente hier.
 * Module pur : les chiffres arrivent calculés.
 */
export type MorningCoachInput = {
  pharmacyName: string;
  firstName?: string | null;
  /** « mercredi 9 décembre » */
  dayLabel: string;
  sales: number;
  withAdvice: number;
  sold: number;
  reportsSent: number;
  /** Sa place dans l'équipe hier (1 = premier), et combien ont vendu au comptoir. */
  rank: number;
  of: number;
  /** Le conseil le plus vendu par l'équipe hier. */
  teamTop?: string | null;
  target: number;
  links: { sales: string; unsubscribe: string };
};

const plural = (count: number, one: string, many: string) => (count > 1 ? many : one);

/** Combien de ventes avec un conseil vendu font l'objectif (au moins 1 dès la première vente). */
export function dailyGoal(sales: number, target: number): number {
  return sales > 0 ? Math.max(1, Math.ceil(sales * target - 1e-9)) : 0;
}

export function rankLabel(rank: number): string {
  return rank === 1 ? "1er" : `${rank}e`;
}

export function buildMorningCoach(input: MorningCoachInput, ctx: EmailContext): RenderedEmail | null {
  if (input.sales <= 0) return null;
  const goal = dailyGoal(input.sales, input.target);
  const reached = input.withAdvice >= goal;
  const pct = `${Math.round(input.target * 100)} %`;
  const blocks: EmailBlock[] = [
    {
      kind: "stats",
      items: [
        { value: `${input.withAdvice} / ${goal}`, label: `ventes avec un conseil vendu (objectif ${pct})`, trend: `sur ${input.sales} ${plural(input.sales, "vente", "ventes")}` },
        { value: String(input.sold), label: plural(input.sold, "conseil vendu", "conseils vendus"), trend: null },
        ...(input.of > 1 ? [{ value: rankLabel(input.rank), label: `de l'équipe sur ${input.of}`, trend: null }] : []),
      ],
    },
    {
      kind: "paragraph",
      text: reached
        ? `Objectif atteint, bravo ! ${input.withAdvice} ${plural(input.withAdvice, "client est reparti", "clients sont repartis")} avec un conseil. On continue aujourd'hui : 1 client sur 10.`
        : `Il manquait ${goal - input.withAdvice} ${plural(goal - input.withAdvice, "vente", "ventes")} avec un conseil pour atteindre l'objectif. Aujourd'hui, c'est le même : 1 client sur 10. Regardez la bannière à chaque ordonnance, et bipez le conseil quand le patient le prend.`,
    },
  ];
  if (input.teamTop) blocks.push({ kind: "note", text: `Le conseil qui a le mieux marché dans l'équipe hier : ${input.teamTop}.` });
  if (input.sold > 0) {
    blocks.push({
      kind: "note",
      text: input.reportsSent > 0 ? `${input.reportsSent} ${plural(input.reportsSent, "bilan envoyé", "bilans envoyés")} au patient par e-mail : merci !` : "Aucun bilan envoyé hier : après un conseil vendu, proposez au patient de recevoir son bilan par e-mail, la bannière le propose.",
    });
  }
  blocks.push({ kind: "button", url: input.links.sales, label: "Voir mes ventes" });
  const pharmacy = input.pharmacyName.trim() || "votre officine";
  return renderEmail(ctx, {
    website: true,
    subject: reached ? `Objectif atteint hier : ${input.withAdvice} / ${goal} — bravo` : `Hier : ${input.withAdvice} / ${goal} ventes avec un conseil — objectif ${pct}`,
    preheader: `${input.withAdvice} ${plural(input.withAdvice, "vente", "ventes")} avec un conseil sur ${input.sales}${input.of > 1 ? ` · ${rankLabel(input.rank)} de l'équipe` : ""}.`,
    eyebrow: `Votre journée d'hier · ${input.dayLabel}`,
    title: reached ? "Objectif atteint !" : "Votre journée au comptoir",
    greeting: input.firstName ? `Bonjour ${input.firstName},` : "Bonjour,",
    blocks,
    reason: `Vous recevez ce mot chaque matin après une journée de ventes à ${pharmacy}. Il ne contient que vos propres ventes.`,
    unsubscribeUrl: input.links.unsubscribe,
    unsubscribeLabel: "Ne plus recevoir ces bilans",
  });
}
