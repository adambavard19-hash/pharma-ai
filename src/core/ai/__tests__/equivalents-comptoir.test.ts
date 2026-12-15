import { describe, expect, it } from "vitest";
import { buildAssociationAdvice, productKey, type ProductAssociationRule } from "../engines/associations";
import { equivalentPool, parseEquivalents, parseKeywords, type EquivalentTarget } from "@/core/vidal/equivalents";
import { patient, product } from "./fixtures";
import { analyse, AMOXICILLINE } from "./scenarios-conseils";
import type { CatalogProduct } from "../types";

/**
 * Fondateur, 1er déc. 2026 : « sous antibiotique, PharmaBoost doit pouvoir proposer tous les probiotiques adaptés —
 * Lactibiane ATB, Ultra-Levure, Saccharomyces boulardii — et adapter la meilleure proposition au stock et à la marge ».
 */

const spray = product({ id: "spray", name: "Spray nasal eau de mer", category: "AUTRE", stockQuantity: 12 });
// Même usage, trois gammes : la marge HT unitaire départage (prix TTC, TVA 5,5 %).
const lactibiane = product({ id: "lacti", name: "LACTIBIANE ATB Gél B/10", ean: "3401000000001", category: "PROBIOTIQUES", stockQuantity: 5, salePriceCents: 1290, purchasePriceCents: 900, vatRate: 5.5 });
const boulardii = product({ id: "boul", name: "BOULARDII GELULES 15", ean: "3770002638439", category: "AUTRE", stockQuantity: 9, salePriceCents: 1290, purchasePriceCents: 500, vatRate: 5.5 });
const ultra = product({ id: "ultra", name: "ULTRA-LEVURE 200 mg gél", ean: "3400930000002", category: "AUTRE", stockQuantity: 0, salePriceCents: 1290, purchasePriceCents: 300, vatRate: 5.5 });

const rule = (over: Partial<ProductAssociationRule> = {}): ProductAssociationRule => ({ id: "central:a1", triggerKey: productKey("spray"), adviceProductId: "lacti", sentence: null, sortOrder: 0, ...over });

function build(rules: ProductAssociationRule[], catalog: CatalogProduct[], proposed: string[] = []) {
  return buildAssociationAdvice({
    association: { rules, lines: [{ lineIndex: 0, keys: [productKey("spray")], productId: "spray" }] },
    lines: [{ lineIndex: 0, drugName: "Spray nasal eau de mer" }],
    catalog,
    blockedProductIds: new Set(),
    alreadyProposedProductIds: new Set(proposed),
    patient: patient(),
  });
}

describe("une association propose l'équivalent en stock qui rapporte le plus", () => {
  it("Boulardii (meilleure marge, en stock) passe devant Lactibiane ; Ultra-Levure, en rupture, n'est jamais proposée malgré sa marge", () => {
    const { recommendations } = build([rule({ alternativeProductIds: ["boul", "ultra"] })], [spray, lactibiane, boulardii, ultra]);
    expect(recommendations.map((r) => r.productId)).toEqual(["boul"]);
  });

  it("sans équivalent validé, le produit de l'association reste proposé, comme avant", () => {
    expect(build([rule()], [spray, lactibiane, boulardii]).recommendations.map((r) => r.productId)).toEqual(["lacti"]);
  });

  it("le produit de l'association en rupture : l'équivalent en stock le remplace", () => {
    const out = build([rule({ alternativeProductIds: ["boul"] })], [spray, { ...lactibiane, stockQuantity: 0 }, boulardii]);
    expect(out.recommendations.map((r) => r.productId)).toEqual(["boul"]);
  });

  it("un équivalent déjà proposé par ailleurs n'est pas reproposé : on prend le suivant", () => {
    const out = build([rule({ alternativeProductIds: ["boul"] })], [spray, lactibiane, boulardii], ["boul"]);
    expect(out.recommendations.map((r) => r.productId)).toEqual(["lacti"]);
  });

  it("aucun ne peut être proposé : la raison dite est celle du produit de l'association", () => {
    const out = build([rule({ alternativeProductIds: ["ultra"] })], [spray, { ...lactibiane, stockQuantity: 0 }, ultra]);
    expect(out.recommendations).toEqual([]);
    expect(out.skipped[0].reason).toBe("OUT_OF_STOCK");
  });
});

describe("un conseil déclenché par un médicament accepte ses équivalents validés", () => {
  it("sous amoxicilline, un Boulardii sans étiquette « probiotique » devient proposable une fois validé comme équivalent", () => {
    const untagged = product({ id: "boul", name: "BOULARDII GELULES 15 PRESCRIPTION NATURE", ean: "3770002638439", category: "AUTRE", matchingTags: [], stockQuantity: 9, salePriceCents: 1290, purchasePriceCents: 500, vatRate: 5.5 });
    const without = analyse([AMOXICILLINE], [untagged]);
    expect(without.recommendations.map((r) => r.productId)).not.toContain("boul");
    const keys = without.opportunities.map((o) => o.ruleKey ?? o.key);
    const ruleKey = keys.find((key) => key === "digestive-tolerance-antibiotics") ?? keys[0];
    const withEquivalent = analyse([AMOXICILLINE], [untagged], { ruleEquivalents: { [ruleKey]: ["3770002638439"] } });
    expect(withEquivalent.recommendations.map((r) => r.productId)).toContain("boul");
  });
});

describe("au comptoir, un conseil ne propose QUE ses produits validés (Donna, 15 déc. 2026)", () => {
  const tagged = product({ id: "lacti", name: "LACTIBIANE ATB Gél B/10", ean: "3401000000001", category: "PROBIOTIQUES", matchingTags: ["probiotique", "flore intestinale"], stockQuantity: 5 });
  const other = product({ id: "ultra", name: "ULTRA-LEVURE 200 mg gél", ean: "3400930000002", category: "PROBIOTIQUES", matchingTags: ["probiotique", "flore intestinale"], stockQuantity: 5 });

  it("sans produit validé, rien n'est proposé — même un produit du bon rayon", () => {
    const out = analyse([AMOXICILLINE], [tagged, other], { onlyValidatedProducts: true, ruleEquivalents: {} });
    expect(out.recommendations.map((r) => r.productId)).toEqual([]);
  });

  it("avec un produit validé, seul celui-là sort ; l'autre du même rayon jamais", () => {
    const keys = analyse([AMOXICILLINE], [tagged, other]).opportunities.map((o) => o.ruleKey ?? o.key);
    const ruleKey = keys.find((key) => key === "digestive-tolerance-antibiotics") ?? keys[0];
    const out = analyse([AMOXICILLINE], [tagged, other], { onlyValidatedProducts: true, ruleEquivalents: { [ruleKey]: ["3400930000002"] } });
    expect(out.recommendations.map((r) => r.productId)).toEqual(["ultra"]);
  });
});

describe("la recherche des équivalents", () => {
  const target: EquivalentTarget = { key: "rule:x", label: "Probiotique sous antibiotique", need: "", category: "PROBIOTIQUES", tags: ["probiotique"], preferWords: ["lactibiane atb"], referenceEan: null, referenceName: null };

  it("compare aussi les produits sans étiquette dont le nom porte un mot donné par le modèle (« boulardii »)", () => {
    const untagged = product({ id: "b", name: "BOULARDII GELULES 15", ean: "3770002638439", category: "AUTRE", matchingTags: [] });
    const other = product({ id: "o", name: "SHAMPOOING DOUX", ean: "3770002638440", category: "AUTRE", matchingTags: [] });
    expect(equivalentPool(target, [untagged, other]).map((p) => p.id)).toEqual([]);
    expect(equivalentPool(target, [untagged, other], undefined, parseKeywords({ mots: ["boulardii", "gélule"] })).map((p) => p.id)).toEqual(["b"]);
  });

  it("jamais un médicament remboursé ni un produit sans code-barres", () => {
    const reimbursed = product({ id: "r", name: "Probiotique remboursé", ean: "3400930000009", category: "PROBIOTIQUES", matchingTags: ["probiotique"], reimbursed: true });
    const noEan = product({ id: "n", name: "Probiotique vrac", ean: null, category: "PROBIOTIQUES", matchingTags: ["probiotique"] });
    expect(equivalentPool(target, [reimbursed, noEan])).toEqual([]);
  });

  it("ne garde que les identifiants de la liste, avec une raison, une fois chacun", () => {
    const candidates = [{ shortId: "E01", ean: "1", name: "A", brand: null, category: "", tags: [], vidal: null }];
    expect(parseEquivalents({ equivalents: [{ id: "E01", raison: "VIDAL : même souche" }, { id: "E01", raison: "doublon" }, { id: "E99", raison: "hors liste" }, { id: "E01", raison: "" }] }, candidates)).toEqual([{ candidate: candidates[0], reason: "VIDAL : même souche" }]);
  });
});
