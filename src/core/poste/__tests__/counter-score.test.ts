import { describe, expect, it } from "vitest";
import { counterScore, dailyGoalFor, parseCounterScore } from "../counter-score";
import { INITIAL_POSTE, parseCommand, posteReducer } from "../island-bridge";

const people = [
  { who: "Pascal", sales: 40, withAdvice: 2, sold: 3, reportsSent: 1 },
  { who: "Julie", sales: 30, withAdvice: 4, sold: 4, reportsSent: 0 },
  { who: "Comptoir 9", sales: 5, withAdvice: 5, sold: 5, reportsSent: 0 },
];

describe("le score du jour sur la bannière", () => {
  it("l'objectif : 10 % des ventes, au moins une dès la première", () => {
    expect([dailyGoalFor(0, 0.1), dailyGoalFor(1, 0.1), dailyGoalFor(30, 0.1), dailyGoalFor(31, 0.1)]).toEqual([0, 1, 3, 4]);
  });

  it("sa place dans l'équipe (ventes avec un conseil d'abord), sans les postes qui ne sont pas des personnes", () => {
    expect(counterScore(people, "Pascal", 0.1, new Set(["Pascal", "Julie"]))).toEqual({ sales: 40, withAdvice: 2, goal: 4, rank: 2, of: 2, reportsSent: 1 });
    expect(counterScore(people, "Julie", 0.1, new Set(["Pascal", "Julie"])).rank).toBe(1);
    expect(counterScore(people, "Léa", 0.1, new Set(["Pascal", "Julie", "Léa"]))).toMatchObject({ sales: 0, goal: 0, rank: 0, of: 2 });
  });

  it("reçu de l'agent : vérifié, gardé d'une vente à l'autre", () => {
    expect(parseCounterScore({ sales: 3, withAdvice: 1, goal: 1, rank: 1, of: 2, reportsSent: 0 })).not.toBeNull();
    expect(parseCounterScore({ sales: -1, withAdvice: 1, goal: 1, rank: 1, of: 2, reportsSent: 0 })).toBeNull();
    const command = parseCommand(JSON.stringify({ op: "score", score: { sales: 3, withAdvice: 1, goal: 1, rank: 1, of: 2, reportsSent: 0 } }));
    expect(command).toMatchObject({ op: "score" });
    const view = posteReducer(INITIAL_POSTE, { type: "host", command: command!, now: 0 });
    expect(view.score?.withAdvice).toBe(1);
    const afterScan = posteReducer(view, { type: "host", command: { op: "scan" }, now: 1 });
    expect(afterScan.score?.withAdvice).toBe(1);
  });
});
