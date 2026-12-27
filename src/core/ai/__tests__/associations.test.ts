import { describe, expect, it } from "vitest";
import { ASSOCIATION_SKIP_LABELS, buildAssociationAdvice, drugKey, pickAssociationTrio, MAX_ASSOCIATION_ADVICE, MAX_ASSOCIATION_PER_LINE, productKey, type AssociationInput, type ProductAssociationRule } from "../engines/associations";
import { runAnalysisPipeline, type PipelineInput } from "../pipeline";
import { patient, product } from "./fixtures";
import type { CatalogProduct } from "../types";

/**
 * Le second axe du conseil : un produit conseil en appelle un autre, sans médicament. Ces tests fixent ce que
 * l'association peut faire — proposer, dans l'ordre du pharmacien, ses mots à lui — et surtout ce qu'elle ne peut
 * jamais contourner : le stock, la sécurité du patient, l'ordonnance, la vente déjà en cours.
 */

const spray = product({ id: "spray", name: "Spray nasal eau de mer", category: "AUTRE", stockQuantity: 12, precautions: [] });
const olioseptil = product({ id: "olio", name: "OLIOSEPTIL BRONCHE", category: "AUTRE", stockQuantity: 5, precautions: ["Ne pas utiliser chez l'enfant de moins de 6 ans."] });
const miel = product({ id: "miel", name: "Sirop au miel", category: "AUTRE", stockQuantity: 8 });
const pastilles = product({ id: "pastilles", name: "Pastilles gorge", category: "AUTRE", stockQuantity: 20 });
const miel2 = product({ id: "miel2", name: "Shampooing anti-poux", category: "AUTRE", stockQuantity: 4 });
const mouchoirs = product({ id: "mouchoirs", name: "Peigne anti-lentes", category: "AUTRE", stockQuantity: 6 });

/** Un déclencheur : un identifiant de produit du stock (« spray »), ou « drug:NOM » pour un médicament. */
const keyOf = (trigger: string) => (trigger.startsWith("drug:") ? trigger : productKey(trigger));
const rule = (id: string, trigger: string, advice: string, over: Partial<ProductAssociationRule> = {}): ProductAssociationRule => ({ id, triggerKey: keyOf(trigger), adviceProductId: advice, sentence: null, sortOrder: 0, ...over });
/** Une ligne de la vente qui EST un produit du stock. */
const inSale = (lineIndex: number, productId: string): AssociationInput["lines"][number] => ({ lineIndex, keys: [productKey(productId)], productId });

function build(over: { rules?: ProductAssociationRule[]; catalog?: CatalogProduct[]; lines?: AssociationInput["lines"]; blocked?: string[]; proposed?: string[]; max?: number; patientOver?: Parameters<typeof patient>[0]; lineNames?: { lineIndex: number; drugName: string | null }[] } = {}) {
  return buildAssociationAdvice({
    association: { rules: over.rules ?? [rule("r1", "spray", "olio")], lines: over.lines ?? [inSale(0, "spray")] },
    lines: over.lineNames ?? [{ lineIndex: 0, drugName: "Spray nasal eau de mer" }],
    catalog: over.catalog ?? [spray, olioseptil, miel, pastilles],
    blockedProductIds: new Set(over.blocked ?? []),
    alreadyProposedProductIds: new Set(over.proposed ?? []),
    patient: patient(over.patientOver),
    max: over.max,
  });
}

describe("une association commune à toutes les officines se présente comme telle", () => {
  it("dit « PharmaBoost » (et non « votre officine ») ; celle de l'officine garde ses mots", () => {
    const common = build({ rules: [rule("central:ca1", "spray", "olio")] });
    expect(common.recommendations[0].shortReason).toBe("Association PharmaBoost avec « Spray nasal eau de mer »");
    expect(common.recommendations[0].justification).toContain("définie par PharmaBoost");
    expect(common.recommendations[0].source).toBe("ASSOCIATION");
    const own = build({ rules: [rule("a1", "spray", "olio")] });
    expect(own.recommendations[0].shortReason).toBe("Association de votre officine avec « Spray nasal eau de mer »");
    // Quand la même association existe aux deux endroits, c'est celle de l'officine qui parle.
    const both = build({ rules: [rule("a1", "spray", "olio"), rule("central:ca1", "spray", "olio")] });
    expect(both.recommendations).toHaveLength(1);
    expect(both.recommendations[0].shortReason).toBe("Association de votre officine avec « Spray nasal eau de mer »");
  });
});

describe("une association propose le produit conseillé", () => {
  it("quand son déclencheur est dans la vente, sans aucun médicament", () => {
    const { recommendations, opportunities, skipped } = build();
    expect(recommendations).toHaveLength(1);
    expect(recommendations[0]).toMatchObject({ productId: "olio", source: "ASSOCIATION" });
    expect(opportunities[0]).toMatchObject({ kind: "COMFORT", isBlocked: false, coverage: "COVERED", ruleKey: "association:r1" });
    expect(opportunities[0].triggeredBy).toEqual([{ lineIndex: 0, drugName: "Spray nasal eau de mer" }]);
    expect(recommendations[0].opportunityKey).toBe(opportunities[0].key);
    expect(skipped).toEqual([]);
  });

  it("ne dit rien quand le déclencheur n'est pas dans la vente", () => {
    const { recommendations, skipped, notes } = build({ lines: [] });
    expect(recommendations).toEqual([]);
    expect(skipped).toEqual([]);
    expect(notes).toEqual([]);
  });

  it("n'est pas réciproque : le produit conseillé dans la vente ne rappelle pas le déclencheur", () => {
    const { recommendations } = build({ lines: [inSale(0, "olio")] });
    expect(recommendations).toEqual([]);
  });

  it("dit ce que le pharmacien a écrit, mot pour mot — sans rien ajouter", () => {
    const sentence = "Pour calmer la toux grasse, en complément du lavage du nez.";
    const { recommendations } = build({ rules: [rule("r1", "spray", "olio", { sentence })] });
    expect(recommendations[0].counterScript).toBe(sentence);
    // Aucune allégation produite par PharmaBoost : sans phrase, une formule neutre qui ne dit rien de médical.
    const neutral = build().recommendations[0].counterScript;
    expect(neutral).toBe("Avec « Spray nasal eau de mer », je peux aussi vous proposer « OLIOSEPTIL BRONCHE ».");
    expect(neutral).not.toMatch(/soulage|traite|guérit|efficace|soigne/i);
  });

  it("garde les précautions de la fiche produit et ne les efface jamais", () => {
    expect(build().recommendations[0].precautions).toEqual(["Ne pas utiliser chez l'enfant de moins de 6 ans."]);
  });
});

describe("une association ne contourne aucun garde-fou", () => {
  const cases: [string, Parameters<typeof build>[0], keyof typeof ASSOCIATION_SKIP_LABELS][] = [
    ["la rupture de stock", { catalog: [spray, { ...olioseptil, stockQuantity: 0 }] }, "OUT_OF_STOCK"],
    ["un produit écarté par la sécurité pour ce patient", { blocked: ["olio"] }, "SAFETY"],
    ["un produit absent du catalogue", { catalog: [spray] }, "NOT_IN_CATALOG"],
    ["un produit désactivé", { catalog: [spray, { ...olioseptil, isActive: false }] }, "NOT_IN_CATALOG"],
    ["un médicament à prescription obligatoire", { catalog: [spray, { ...olioseptil, prescriptionConditions: ["liste I"] }] }, "PRESCRIPTION_ONLY"],
    ["un produit déjà dans la vente", { lines: [inSale(0, "spray"), inSale(1, "olio")] }, "ALREADY_IN_SALE"],
    ["un produit que le moteur propose déjà", { proposed: ["olio"] }, "ALREADY_PROPOSED"],
  ];
  for (const [label, over, reason] of cases) {
    it(`respecte ${label} : rien n'est proposé, la raison est tracée`, () => {
      const { recommendations, skipped, notes } = build(over);
      expect(recommendations).toEqual([]);
      expect(skipped).toEqual([{ ruleId: "r1", reason }]);
      expect(notes.join(" ")).toContain(ASSOCIATION_SKIP_LABELS[reason]);
    });
  }

  it("respecte une contre-indication déclarée sur la fiche produit pour une patiente enceinte (via le moteur de sécurité)", () => {
    // Le moteur de sécurité place le produit dans `blockedProductIds` ; l'association ne peut pas le ressortir.
    const { recommendations } = build({ blocked: ["olio"], patientOver: { isPregnant: true } });
    expect(recommendations).toEqual([]);
  });
});

describe("plusieurs associations", () => {
  it("ne propose qu'une carte par produit conseillé, avec tous ses déclencheurs", () => {
    const { recommendations, opportunities } = build({
      rules: [rule("r1", "spray", "olio"), rule("r2", "miel", "olio")],
      lines: [inSale(0, "spray"), inSale(1, "miel")],
      catalog: [spray, olioseptil, miel],
    });
    expect(recommendations).toHaveLength(1);
    expect(opportunities[0].triggeredBy.map((trigger) => trigger.lineIndex)).toEqual([0, 1]);
    expect(recommendations[0].shortReason).toContain("et");
  });

  it("respecte l'ordre choisi par le pharmacien, puis la limite par boîte scannée (deux)", () => {
    const rules = [rule("r3", "spray", "pastilles", { sortOrder: 3 }), rule("r1", "spray", "olio", { sortOrder: 1 }), rule("r2", "spray", "miel", { sortOrder: 2 })];
    const full = build({ rules });
    expect(full.recommendations.map((r) => r.productId)).toEqual(["olio", "miel"]);
    expect(full.skipped).toEqual([{ ruleId: "r3", reason: "LIMIT" }]);
    expect(MAX_ASSOCIATION_PER_LINE).toBe(2);
    expect(MAX_ASSOCIATION_ADVICE).toBe(6);
  });

  it("une boîte qui a beaucoup d'associations ne prend plus la place des autres boîtes scannées", () => {
    // Le Gaviscon (3 associations) puis le shampoing anti-poux (1) : avant, les 3 places partaient au Gaviscon.
    const { recommendations } = build({
      rules: [rule("g1", "spray", "olio", { sortOrder: 1 }), rule("g2", "spray", "miel", { sortOrder: 2 }), rule("g3", "spray", "pastilles", { sortOrder: 3 }), rule("p1", "miel2", "mouchoirs", { sortOrder: 4 })],
      lines: [inSale(0, "spray"), inSale(1, "miel2")],
      catalog: [spray, olioseptil, miel, pastilles, miel2, mouchoirs],
    });
    expect(recommendations.map((r) => r.productId)).toEqual(["olio", "miel", "mouchoirs"]);
  });

  it("classe les cartes dans l'ordre : la première association garde le meilleur score", () => {
    const { recommendations } = build({ rules: [rule("r1", "spray", "olio", { sortOrder: 1 }), rule("r2", "spray", "miel", { sortOrder: 2 })] });
    expect(recommendations[0].totalScore).toBeGreaterThan(recommendations[1].totalScore);
  });
});

describe("dans la pipeline complète", () => {
  function input(over: Partial<PipelineInput> = {}): PipelineInput {
    return {
      lines: [{ lineIndex: 0, drugName: "Spray nasal eau de mer", posology: null, durationDays: null, confirmed: true }],
      knowledge: new Map(),
      patient: patient({ patientId: null }),
      catalog: [spray, olioseptil],
      rules: [],
      history: {},
      explanations: [],
      extractionFindings: [],
      usedSimulatedProviders: false,
      ...over,
    };
  }

  it("une vente spontanée d'un produit conseil propose le suivant : la vente est un conseil, l'issue le dit", () => {
    const result = runAnalysisPipeline(input({ associations: { rules: [rule("r1", "spray", "olio")], lines: [inSale(0, "spray")] } }));
    expect(result.recommendations.map((r) => [r.productId, r.source])).toEqual([["olio", "ASSOCIATION"]]);
    expect(result.outcome).toBe("PROPOSALS");
    expect(result.opportunities.some((o) => o.ruleKey === "association:r1")).toBe(true);
    const stages = result.trace.map((stage) => stage.stage);
    expect(stages[stages.length - 1]).toBe("PRODUCT_ASSOCIATIONS");
    expect(stages[stages.length - 2]).toBe("COMMERCIAL_OPTIMIZATION");
  });

  it("sans association, la trace et le résultat sont inchangés", () => {
    const without = runAnalysisPipeline(input());
    expect(without.recommendations).toEqual([]);
    expect(without.trace.map((stage) => stage.stage)).not.toContain("PRODUCT_ASSOCIATIONS");
    expect(without.outcome).toBe("NO_RELEVANT_NEED");
    const empty = runAnalysisPipeline(input({ associations: { rules: [], lines: [] } }));
    expect(empty.trace.map((stage) => stage.stage)).not.toContain("PRODUCT_ASSOCIATIONS");
  });

  it("le moteur de sécurité du patient écarte le produit conseillé : l'association ne le ressort pas", () => {
    // Fiche produit : contre-indiqué à la femme enceinte (vigilance déclarée par l'officine).
    const risky = { ...olioseptil, vigilances: [{ population: "PREGNANCY", level: "CONTRAINDICATION" as const, note: null }] };
    const result = runAnalysisPipeline(
      input({ catalog: [spray, risky], patient: patient({ patientId: "p1", isPregnant: true }), associations: { rules: [rule("r1", "spray", "olio")], lines: [inSale(0, "spray")] } }),
    );
    expect(result.recommendations).toEqual([]);
    const stage = result.trace.find((entry) => entry.stage === "PRODUCT_ASSOCIATIONS");
    expect(stage?.notes.join(" ")).toContain("écarté par la sécurité");
  });

  it("le même produit n'est pas proposé deux fois : ni par le moteur, ni par une association", () => {
    const base = input({ associations: { rules: [rule("r1", "spray", "olio")], lines: [inSale(0, "spray")] } });
    const once = runAnalysisPipeline(base);
    expect(once.recommendations.filter((r) => r.productId === "olio")).toHaveLength(1);
  });
});

describe("un médicament du catalogue national comme déclencheur (Coryzalia)", () => {
  const coryzalia = drugKey("CORYZALIA, comprimé orodispersible");
  const medicineLine = (lineIndex: number, name: string): AssociationInput["lines"][number] => ({ lineIndex, keys: [drugKey(name)], productId: null });
  const names = [{ lineIndex: 0, drugName: "CORYZALIA, comprimé orodispersible" }];

  it("reconnaît un médicament par son nom, sans la forme ni les accents ni la casse", () => {
    expect(drugKey("CORYZALIA, comprimé orodispersible")).toBe("drug:CORYZALIA");
    expect(drugKey("CORYZALIA, solution buvable en récipient unidose")).toBe("drug:CORYZALIA");
    expect(drugKey("  coryzalia ")).toBe("drug:CORYZALIA");
    expect(drugKey("Rhinadvil Rhume")).toBe("drug:RHINADVIL RHUME");
    // Le dosage fait partie du nom : deux dosages, deux médicaments.
    expect(drugKey("DOLIPRANE 500 mg, gélule")).not.toBe(drugKey("DOLIPRANE 1000 mg, comprimé"));
  });

  it("propose le produit conseillé quand le médicament est dans la vente, sans qu'aucun produit du stock ne le soit", () => {
    const { recommendations, opportunities } = build({ rules: [rule("r1", coryzalia, "olio", { sentence: "Pour accompagner Coryzalia." })], lines: [medicineLine(0, "CORYZALIA, comprimé orodispersible")], lineNames: names });
    expect(recommendations).toHaveLength(1);
    expect(recommendations[0]).toMatchObject({ productId: "olio", source: "ASSOCIATION", counterScript: "Pour accompagner Coryzalia." });
    // Le nom dit à voix haute est celui du médicament, sans sa forme galénique.
    expect(opportunities[0].title).toBe("Associé à « CORYZALIA »");
    expect(opportunities[0].triggeredBy).toEqual([{ lineIndex: 0, drugName: "CORYZALIA" }]);
  });

  it("vaut pour toutes les formes du même médicament : la clé est la même", () => {
    const { recommendations } = build({ rules: [rule("r1", coryzalia, "olio")], lines: [medicineLine(0, "CORYZALIA, solution buvable en récipient unidose")], lineNames: [{ lineIndex: 0, drugName: "CORYZALIA, solution buvable en récipient unidose" }] });
    expect(recommendations).toHaveLength(1);
  });

  it("ne se déclenche pas pour un autre médicament", () => {
    const { recommendations } = build({ rules: [rule("r1", coryzalia, "olio")], lines: [medicineLine(0, "OSCILLOCOCCINUM, granules")], lineNames: [{ lineIndex: 0, drugName: "OSCILLOCOCCINUM, granules" }] });
    expect(recommendations).toEqual([]);
  });

  it("garde tous les garde-fous : rupture, sécurité du patient, médicament à prescription, produit déjà dans la vente", () => {
    const lines = [medicineLine(0, "CORYZALIA, comprimé orodispersible")];
    expect(build({ rules: [rule("r1", coryzalia, "olio")], lines, lineNames: names, catalog: [{ ...olioseptil, stockQuantity: 0 }] }).skipped).toEqual([{ ruleId: "r1", reason: "OUT_OF_STOCK" }]);
    expect(build({ rules: [rule("r1", coryzalia, "olio")], lines, lineNames: names, blocked: ["olio"] }).skipped).toEqual([{ ruleId: "r1", reason: "SAFETY" }]);
    expect(build({ rules: [rule("r1", coryzalia, "olio")], lines, lineNames: names, catalog: [{ ...olioseptil, prescriptionConditions: ["liste I"] }] }).skipped).toEqual([{ ruleId: "r1", reason: "PRESCRIPTION_ONLY" }]);
    // Le produit conseillé est aussi dans la vente (bipé) : pas reproposé.
    const both = [medicineLine(0, "CORYZALIA, comprimé orodispersible"), inSale(1, "olio")];
    expect(build({ rules: [rule("r1", coryzalia, "olio")], lines: both, lineNames: names }).skipped).toEqual([{ ruleId: "r1", reason: "ALREADY_IN_SALE" }]);
  });

  it("une ligne peut être un médicament ET un produit du stock : les deux associations s'appliquent, une carte par produit conseillé", () => {
    const both: AssociationInput["lines"] = [{ lineIndex: 0, keys: [coryzalia, productKey("spray")], productId: "spray" }];
    const { recommendations } = build({ rules: [rule("r1", coryzalia, "miel"), rule("r2", "spray", "olio")], lines: both, lineNames: names });
    expect(recommendations.map((r) => r.productId).sort()).toEqual(["miel", "olio"]);
  });

  it("dans la pipeline complète : un médicament conseil bipé, sans ordonnance, propose le produit choisi", () => {
    const result = runAnalysisPipeline({
      lines: [{ lineIndex: 0, drugName: "CORYZALIA, comprimé orodispersible", posology: null, durationDays: null, confirmed: true }],
      knowledge: new Map(),
      patient: patient({ patientId: null }),
      catalog: [spray, olioseptil],
      rules: [],
      history: {},
      explanations: [],
      extractionFindings: [],
      usedSimulatedProviders: false,
      associations: { rules: [rule("r1", coryzalia, "olio")], lines: [medicineLine(0, "CORYZALIA, comprimé orodispersible")] },
    });
    expect(result.recommendations.map((r) => [r.productId, r.source])).toEqual([["olio", "ASSOCIATION"]]);
    expect(result.outcome).toBe("PROPOSALS");
  });
});

describe("un médicament SANS ordonnance du stock comme produit proposé (« Mes associations »)", () => {
  // La boîte la mieux fournie de la spécialité choisie, telle que `loadAssociationDrugProducts` la rend au moteur.
  const doliprane = product({ id: "presentation:pr_doli", name: "DOLIPRANE 500 mg, gélule", category: "AUTRE", stockQuantity: 14, substances: ["PARACÉTAMOL"], matchingTags: ["PARACÉTAMOL", "DOLIPRANE 500 mg, gélule"] });
  const national = { ...doliprane, origin: "NATIONAL_DRUG" as const, presentationId: "pr_doli" };

  it("est proposé comme un produit de l'officine : même carte, même source", () => {
    const { recommendations, skipped } = build({ rules: [rule("r1", "spray", national.id)], catalog: [spray, national] });
    expect(skipped).toEqual([]);
    expect(recommendations.map((r) => [r.productId, r.source])).toEqual([["presentation:pr_doli", "ASSOCIATION"]]);
  });

  const cases: [string, Parameters<typeof build>[0], keyof typeof ASSOCIATION_SKIP_LABELS][] = [
    ["soumis à prescription : jamais", { catalog: [spray, { ...national, prescriptionConditions: ["Liste II"] }] }, "PRESCRIPTION_ONLY"],
    ["en rupture", { catalog: [spray, { ...national, stockQuantity: 0 }] }, "OUT_OF_STOCK"],
    ["écarté par la sécurité du patient", { catalog: [spray, national], blocked: [national.id] }, "SAFETY"],
    ["plus détenu par l'officine", { catalog: [spray] }, "NOT_IN_CATALOG"],
    ["déjà dans la vente, sous une autre forme", { catalog: [spray, national], lineNames: [{ lineIndex: 0, drugName: "Spray nasal eau de mer" }, { lineIndex: 1, drugName: "DOLIPRANE 500 mg, comprimé" }] }, "ALREADY_IN_SALE"],
  ];
  for (const [label, over, reason] of cases) {
    it(`n'est pas proposé ${label}`, () => {
      const { recommendations, skipped } = build({ rules: [rule("r1", "spray", national.id)], ...over });
      expect(recommendations).toEqual([]);
      expect(skipped).toEqual([{ ruleId: "r1", reason }]);
    });
  }

  it("dans la pipeline complète : le moteur de sécurité l'écarte quand sa substance est déjà délivrée", () => {
    const result = runAnalysisPipeline({
      lines: [
        { lineIndex: 0, drugName: "Spray nasal eau de mer", posology: null, durationDays: null, confirmed: true },
        { lineIndex: 1, drugName: "DAFALGAN 1 g", posology: null, durationDays: null, confirmed: true },
      ],
      knowledge: new Map(),
      official: new Map([["dafalgan 1 g", { substances: ["PARACÉTAMOL"] } as never]]),
      patient: patient({ patientId: null }),
      catalog: [spray, national],
      rules: [],
      history: {},
      explanations: [],
      extractionFindings: [],
      usedSimulatedProviders: false,
      associations: { rules: [rule("r1", "spray", national.id)], lines: [inSale(0, "spray")] },
    });
    expect(result.recommendations.filter((r) => r.productId === national.id)).toEqual([]);
    const stage = result.trace.find((entry) => entry.stage === "PRODUCT_ASSOCIATIONS");
    expect(stage?.notes.join(" ")).toContain("écarté par la sécurité");
  });

  it("dans la pipeline complète : soumis à prescription, il est écarté deux fois (sécurité, puis association)", () => {
    const result = runAnalysisPipeline({
      lines: [{ lineIndex: 0, drugName: "Spray nasal eau de mer", posology: null, durationDays: null, confirmed: true }],
      knowledge: new Map(),
      patient: patient({ patientId: null }),
      catalog: [spray, { ...national, prescriptionConditions: ["Liste I"] }],
      rules: [],
      history: {},
      explanations: [],
      extractionFindings: [],
      usedSimulatedProviders: false,
      associations: { rules: [rule("r1", "spray", national.id)], lines: [inSale(0, "spray")] },
    });
    expect(result.recommendations).toEqual([]);
    const stage = result.trace.find((entry) => entry.stage === "PRODUCT_ASSOCIATIONS");
    expect(stage?.notes.join(" ")).toContain("soumis à prescription");
  });
});

describe("si le patient ne veut pas du produit conseillé : une autre possibilité de SON stock (19 oct. 2026)", () => {
  const imedia = product({ id: "imedia", name: "LACTIBIANE IMEDIA Pdr orod 4St", brand: null, category: "PROBIOTIQUES", matchingTags: ["probiotique", "flore intestinale", "tolérance digestive", "lactibiane", "imedia", "pdr", "orod", "4st"], stockQuantity: 6, salePriceCents: 990, purchasePriceCents: 500 });
  const reference = product({ id: "ref", name: "LACTIBIANE REFERENCE STICK 20", brand: null, category: "PROBIOTIQUES", matchingTags: ["probiotique", "flore intestinale", "tolérance digestive", "lactibiane", "reference", "stick"], stockQuantity: 4, salePriceCents: 1890, purchasePriceCents: 1000 });
  const bion = product({ id: "bion", name: "BION 3 AD DEFENSE CPR BT 30", brand: null, category: "PROBIOTIQUES", matchingTags: ["probiotique", "flore intestinale", "tolérance digestive", "bion", "defense", "cpr"], stockQuantity: 3, salePriceCents: 1590, purchasePriceCents: 800 });
  const topic = product({ id: "topic", name: "LACTIBIANE TOPIC AD 125ML", brand: null, category: "PROBIOTIQUES", matchingTags: ["probiotique", "flore intestinale", "tolérance digestive", "lactibiane", "topic", "125ml"], stockQuantity: 9 });
  const enfant = product({ id: "enfant", name: "LACTIBIANE IMEDIA ENFANT STICK 4", brand: null, category: "PROBIOTIQUES", matchingTags: ["probiotique", "flore intestinale", "tolérance digestive", "lactibiane", "imedia", "enfant", "stick"], stockQuantity: 9 });
  const baby = product({ id: "baby", name: "BABYBIANE IMEDIA Pdr 7Sach", brand: null, category: "PROBIOTIQUES", matchingTags: ["probiotique", "flore intestinale", "babybiane", "imedia"], stockQuantity: 9 });
  const rupture = product({ id: "rupture", name: "ERGYPHILUS CONF GELU BT 60", brand: null, category: "PROBIOTIQUES", matchingTags: ["probiotique", "flore intestinale", "tolérance digestive", "ergyphilus"], stockQuantity: 0 });
  const loperamide = { lineIndex: 0, keys: ["drug:LOPERAMIDE VIATRIS 2 MG"], productId: null };
  const run = (over: { blocked?: string[]; catalog?: CatalogProduct[] } = {}) =>
    build({ rules: [rule("central:ca1", "drug:LOPERAMIDE VIATRIS 2 MG", "imedia")], lines: [loperamide], lineNames: [{ lineIndex: 0, drugName: "LOPERAMIDE VIATRIS 2 mg" }], catalog: over.catalog ?? [imedia, reference, bion, topic, enfant, baby, rupture], blocked: over.blocked });

  it("le plus proche du produit conseillé, puis le plus proche d'une autre marque ; ni crème, ni produit enfant, ni rupture", () => {
    const [rec] = run().recommendations;
    expect(rec.productId).toBe("imedia");
    expect(rec.alternatives?.map((alt) => alt.productId)).toEqual(["ref", "bion"]);
    expect(rec.alternatives?.[0].counterScript).toBe("Si vous préférez, je peux aussi vous proposer « LACTIBIANE REFERENCE STICK 20 ».");
  });

  it("jamais un produit écarté par la sécurité pour ce patient", () => {
    expect(run({ blocked: ["ref"] }).recommendations[0].alternatives?.map((alt) => alt.productId)).toEqual(["bion"]);
  });

  it("rien plutôt qu'un produit au hasard : aucune autre possibilité du même usage, aucune alternative", () => {
    expect(run({ catalog: [imedia, topic, enfant, baby, rupture] }).recommendations[0].alternatives).toEqual([]);
  });
});

describe("trois produits pour un conseil de la console ajouté par lot (Donna, 22 déc. 2026)", () => {
  const mag = (id: string, stockQuantity: number, over: Partial<CatalogProduct> = {}) => product({ id, name: `Magnésium ${id}`, category: "AUTRE", stockQuantity, ...over });
  const drug = "drug:UVEDOSE";
  const lines: AssociationInput["lines"] = [{ lineIndex: 0, keys: [drug], productId: null }];
  const lineNames = [{ lineIndex: 0, drugName: "UVEDOSE" }];
  const sentence = "Avec la vitamine D, le magnésium.";

  it("une seule carte : le produit du challenge D'ABORD, puis le mieux en stock, puis celui qui rapporte le plus ; jamais un produit en rupture", () => {
    const catalog = [
      mag("gros-stock", 40),
      mag("challenge", 3, { activeChallenge: "Challenge hiver" }),
      mag("marge", 5, { salePriceCents: 2000, purchasePriceCents: 500 }),
      mag("petit", 2),
      mag("rupture", 0),
    ];
    const rules = catalog.map((item, index) => rule(`central:m${index}`, drug, item.id, { sentence }));
    const { recommendations } = build({ rules, catalog, lines, lineNames });
    expect(recommendations).toHaveLength(1);
    expect(recommendations[0].productId).toBe("challenge");
    expect((recommendations[0].alternatives ?? []).map((item) => item.productId)).toEqual(["gros-stock", "marge"]);
  });

  it("une date courte passe aussi devant le stock (fondateur, 27 déc. 2026)", () => {
    const catalog = [mag("gros-stock", 40), mag("date-courte", 4, { shortDate: { expiresOn: "2027-02-01", daysLeft: 36, level: "SOON" } as CatalogProduct["shortDate"] }), mag("petit", 2)];
    const trio = pickAssociationTrio(catalog);
    expect(trio.map((item) => item.id)).toEqual(["date-courte", "gros-stock", "petit"]);
  });

  it("sans challenge ni date courte, le premier choix tourne : le moins proposé passe devant", () => {
    const catalog = [mag("a", 30), mag("b", 20), mag("c", 10)];
    expect(pickAssociationTrio(catalog)[0].id).toBe("a");
    expect(pickAssociationTrio(catalog, undefined, { a: { proposed: 1, accepted: 0, purchased: 0 } })[0].id).toBe("b");
    expect(pickAssociationTrio(catalog, undefined, { a: { proposed: 1, accepted: 0, purchased: 0 }, b: { proposed: 1, accepted: 0, purchased: 0 } })[0].id).toBe("c");
    expect(pickAssociationTrio(catalog, undefined, { a: { proposed: 2, accepted: 0, purchased: 0 }, b: { proposed: 2, accepted: 0, purchased: 0 }, c: { proposed: 2, accepted: 0, purchased: 0 } })[0].id).toBe("a");
    // Un challenge ne tourne jamais : il reste devant.
    const withChallenge = [...catalog, mag("ch", 5, { activeChallenge: "Hiver" })];
    expect(pickAssociationTrio(withChallenge, undefined, { ch: { proposed: 50, accepted: 0, purchased: 0 } })[0].id).toBe("ch");
  });

  it("sans challenge, la place va au suivant le mieux en stock ; les associations d'une officine restent chacune son conseil", () => {
    const catalog = [mag("a", 30), mag("b", 20), mag("c", 10)];
    const central = build({ rules: catalog.map((item, index) => rule(`central:m${index}`, drug, item.id, { sentence })), catalog, lines, lineNames });
    expect(central.recommendations).toHaveLength(1);
    expect([central.recommendations[0].productId, ...(central.recommendations[0].alternatives ?? []).map((item) => item.productId)].sort()).toEqual(["a", "b", "c"]);
    const own = build({ rules: catalog.map((item, index) => rule(`o${index}`, drug, item.id, { sentence })), catalog, lines, lineNames });
    expect(own.recommendations.length).toBeGreaterThan(1);
  });
});

describe("jamais un produit pour animaux avec un médicament humain (Donna, 22 déc. 2026)", () => {
  it("une association vers un produit pour chevaux ou chiens n'est pas proposée", () => {
    const cheval = product({ id: "cheval", name: "Electrolytes pour chevaux S buv", category: "AUTRE", stockQuantity: 9 });
    const { recommendations, skipped } = build({ rules: [rule("central:v1", "spray", "cheval")], catalog: [spray, cheval] });
    expect(recommendations).toHaveLength(0);
    expect(skipped[0].reason).toBe("SAFETY");
  });
});
