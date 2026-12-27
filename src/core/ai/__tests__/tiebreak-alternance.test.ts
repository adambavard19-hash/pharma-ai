import { describe, expect, it } from "vitest";
import { chooseAmongEquivalents, type TiebreakContext } from "../engines/tiebreak";
import type { ScoredRecommendation } from "../types";

/** Trois références cliniquement identiques, qui ne diffèrent que par leur marge. */
const ref = (productId: string, marginCents: number): ScoredRecommendation =>
  ({
    opportunityKey: "magnesium",
    productId,
    totalScore: 0.8,
    marginCents,
    breakdown: { relevance: 0.8, safety: 1, availability: 1, patientFit: 1, pharmacistPreference: 0, validationHistory: 0.5, commercial: 0.5 },
    vigilances: [],
    precautions: [],
  }) as unknown as ScoredRecommendation;

const pool = [ref("a", 500), ref("b", 400), ref("c", 300), ref("d", 100)];
const context = (proposed: Record<string, number>, challenge?: string): TiebreakContext => ({
  formulaRank: () => 0,
  rangeRank: () => null,
  shortDate: () => null,
  hasChallenge: (item) => item.productId === challenge,
  timesProposed: (item) => proposed[item.productId] ?? 0,
});

describe("alternance entre références équivalentes (fondateur, 27 déc. 2026)", () => {
  it("sans historique, la meilleure marge l'emporte, comme avant", () => {
    expect(chooseAmongEquivalents(pool, context({})).chosen.productId).toBe("a");
  });

  it("la moins proposée parmi les 3 qui rapportent le plus passe devant, jamais une 4e moins rentable", () => {
    expect(chooseAmongEquivalents(pool, context({ a: 1 })).chosen.productId).toBe("b");
    expect(chooseAmongEquivalents(pool, context({ a: 1, b: 1 })).chosen.productId).toBe("c");
    expect(chooseAmongEquivalents(pool, context({ a: 1, b: 1, c: 1 })).chosen.productId).toBe("a");
  });

  it("un challenge reste devant, quelle que soit l'alternance", () => {
    expect(chooseAmongEquivalents(pool, context({ c: 40 }, "c")).chosen.productId).toBe("c");
  });
});
