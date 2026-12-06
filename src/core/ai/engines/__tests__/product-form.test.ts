import { describe, expect, it } from "vitest";
import { adviceNamesToothbrush, formExclusionsFor } from "@/core/ai/engines/product-form";
import { matchesAny } from "@/core/ai/engines/product-name";

describe("jamais une brosse à dents pour un conseil qui n'en parle pas (Donna, 5 déc. 2026)", () => {
  it("le conseil Zolpidem « spray buccal » exclut la recharge INAVA", () => {
    const exclude = formExclusionsFor("Sécheresse buccale sous zolpidem", "Sécheresse buccale fréquemment rapportée sous zolpidem ; spray buccal d'hydratation, sans interaction.");
    expect(matchesAny(exclude, "BDEN INAVA POWER RECH ROSE GOLD")).toBe(true);
    expect(matchesAny(exclude, "INAVA BROSSETTES 3MM")).toBe(true);
    expect(matchesAny(exclude, "ELGYDIUM BROSSE A DENTS SOUPLE")).toBe(true);
    expect(matchesAny(exclude, "GUM HYDRAL SPRAY HUMECTANT 50ML")).toBe(false);
    expect(matchesAny(exclude, "AEQUASYAL SPRAY BUCCAL 20ML")).toBe(false);
  });
  it("« en complément du brossage » ne vaut pas une brosse", () => {
    expect(adviceNamesToothbrush("« Vous avez la bouche sèche ? {product} aide au confort, en complément du brossage. »")).toBe(false);
  });
  it("un conseil qui parle de brosse la garde", () => {
    expect(formExclusionsFor("Sous antiagrégant, saignements gingivaux fréquents : brosse ultrasouple.")).toEqual([]);
    expect(formExclusionsFor("Brossage très souple adapté quand la muqueuse buccale est fragile.")).toEqual([]);
    expect(formExclusionsFor("Sous anticoagulant oral, brossage avec brins ultra-souples.")).toEqual([]);
  });
});
