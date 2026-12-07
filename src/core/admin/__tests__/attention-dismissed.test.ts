import { describe, expect, it } from "vitest";
import { isAttentionDismissed } from "../metrics";

describe("corbeille « À traiter »", () => {
  it("retire le sujet tant qu'aucune nouvelle demande n'arrive", () => {
    expect(isAttentionDismissed({ key: "sans-reponse", count: 2 }, { "sans-reponse": 2 })).toBe(true);
    expect(isAttentionDismissed({ key: "sans-reponse", count: 1 }, { "sans-reponse": 2 })).toBe(true);
  });
  it("le fait revenir dès qu'une nouvelle demande arrive", () => {
    expect(isAttentionDismissed({ key: "sans-reponse", count: 3 }, { "sans-reponse": 2 })).toBe(false);
  });
  it("ne touche pas les autres sujets", () => {
    expect(isAttentionDismissed({ key: "relances", count: 1 }, { "sans-reponse": 2 })).toBe(false);
  });
});
