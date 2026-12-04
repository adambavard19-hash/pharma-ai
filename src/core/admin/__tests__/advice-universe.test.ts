import { describe, expect, it } from "vitest";
import { adviceUniverse } from "../advice-universe";
import { moduleOfProduct, readModuleCatalogue } from "@/core/ai/advice-modules";

describe("univers des conseils", () => {
  it("range d'après le produit proposé", () => {
    expect(adviceUniverse({ proposes: "LACTIBIANE ATB gélules probiotique", trigger: "AMOXICILLINE", atc: ["J01CA04"] })).toBe("probiotiques");
    expect(adviceUniverse({ proposes: "CERAVE Crème hydratante", trigger: "CURACNE", atc: ["D10BA01"] })).toBe("peau");
  });
  it("vétérinaire et enfants passent devant", () => {
    expect(adviceUniverse({ proposes: "Shampooing chien peau sensible", trigger: "FRONTLINE" })).toBe("veterinaire");
    expect(adviceUniverse({ proposes: "Sérum physiologique bébé", trigger: "DOLIPRANE 2,4% enfant" })).toBe("enfants");
  });
  it("à défaut, la famille du médicament, puis « Autres »", () => {
    expect(adviceUniverse({ proposes: "ZZZ", atc: ["R06AE07"] })).toBe("allergie-orl");
    expect(adviceUniverse({ proposes: "ZZZ" })).toBe("autres");
  });
});

describe("modules créés dans la console", () => {
  const catalogue = readModuleCatalogue({ modules: [{ code: "AROMATHERAPIE", gammes: ["Pranarôm"] }, { code: "PERSO_HOMEO", label: "Homéopathie", status: "DRAFT", gammes: ["Boiron"] }] });
  it("un brouillon reste un brouillon, les modules PharmaBoost sont en ligne", () => {
    expect(catalogue.find((item) => item.code === "PERSO_HOMEO")?.status).toBe("DRAFT");
    expect(catalogue.find((item) => item.code === "AROMATHERAPIE")?.status).toBe("VALIDATED");
  });
  it("une gamme du module range le produit", () => {
    const product = { name: "PRANAROM SPRAY ASSAINISSANT", brand: null, category: "AUTRE" as const, ean: "5420008500001" };
    expect(moduleOfProduct(product, [{ code: "AROMATHERAPIE", gammes: ["Pranarôm"] }])).toBe("AROMATHERAPIE");
    expect(moduleOfProduct(product, [{ code: "PHYTOTHERAPIE", gammes: [] }])).toBeNull();
  });
});
