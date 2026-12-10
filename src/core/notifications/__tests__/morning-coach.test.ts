import { describe, expect, it } from "vitest";
import { buildMorningCoach, dailyGoal, type MorningCoachInput } from "../morning-coach";

const ctx = { baseUrl: "https://pharmaboost.app", company: { legalName: "PharmaBoost", contactEmail: "contact@pharmaboost.app" } };
const base = (over: Partial<MorningCoachInput> = {}): MorningCoachInput => ({
  pharmacyName: "Pharmacie du Docteur Nicolas",
  firstName: "Pascal",
  dayLabel: "mercredi 9 décembre",
  sales: 42,
  withAdvice: 2,
  sold: 3,
  reportsSent: 0,
  rank: 2,
  of: 4,
  teamTop: "Lactibiane ATB",
  target: 0.1,
  links: { sales: "https://pharmaboost.app/historique?periode=jour", unsubscribe: "https://pharmaboost.app/resume-hebdo/x" },
  ...over,
});

describe("le mot du matin au pharmacien", () => {
  it("l'objectif du jour : 10 % des ventes, au moins une dès la première vente", () => {
    expect(dailyGoal(42, 0.1)).toBe(5);
    expect(dailyGoal(30, 0.1)).toBe(3);
    expect(dailyGoal(3, 0.1)).toBe(1);
    expect(dailyGoal(0, 0.1)).toBe(0);
  });

  it("sous l'objectif : ce qui manquait, sa place, le conseil de l'équipe, le bilan à proposer ; aucun montant", () => {
    const mail = buildMorningCoach(base(), ctx)!;
    expect(mail.subject).toBe("Hier : 2 / 5 ventes avec un conseil — objectif 10 %");
    expect(mail.text).toContain("Il manquait 3 ventes avec un conseil");
    expect(mail.text).toContain("2e");
    expect(mail.text).toContain("Lactibiane ATB");
    expect(mail.text).toContain("Aucun bilan envoyé hier");
    expect(mail.text).not.toMatch(/€/);
  });

  it("objectif atteint : bravo ; sans vente : rien", () => {
    const mail = buildMorningCoach(base({ withAdvice: 6, rank: 1, reportsSent: 2 }), ctx)!;
    expect(mail.subject).toContain("Objectif atteint");
    expect(mail.text).toContain("bravo");
    expect(mail.text).toContain("2 bilans envoyés");
    expect(buildMorningCoach(base({ sales: 0 }), ctx)).toBeNull();
  });
});
