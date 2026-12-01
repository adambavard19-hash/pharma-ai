import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { blocksProposal, coveredByRules, paraWarnings, parseRoutine, vidalContext } from "../proposals";
import { alertsOf, buildSheet } from "../sheet";

const fixture = (name: string) => readFileSync(join(__dirname, "fixtures", name), "utf8");
const alert = (over: Partial<Parameters<typeof blocksProposal>[0]>) => ({ type: "DRUG_INTERACTION", title: "", text: "", severity: "LEVEL_1", level: null, source: null, ...over });

describe("préparation des associations avec VIDAL", () => {
  it("une contre-indication, une association déconseillée ou une redondance écarte le produit", () => {
    expect(blocksProposal(alert({ level: "Contre-indication" }))).toBe(true);
    expect(blocksProposal(alert({ level: "Association déconseillée" }))).toBe(true);
    expect(blocksProposal(alert({ type: "REDUNDANT_ACTIVE_INGREDIENT" }))).toBe(true);
  });

  it("« à prendre en compte », une précaution ou une interaction alimentaire n'écartent pas", () => {
    expect(blocksProposal(alert({ level: "A prendre en compte" }))).toBe(false);
    expect(blocksProposal(alert({ type: "PRECAUTION", level: "Précaution d'emploi" }))).toBe(false);
    expect(blocksProposal(alert({ type: "FOOD_INTERACTION" }))).toBe(false);
    // La vraie interaction ibuprofène + Seroplex est « à prendre en compte ».
    expect(alertsOf(fixture("alerts-ibuprofene-seroplex.xml")).some(blocksProposal)).toBe(false);
  });

  it("un médicament déjà couvert par un conseil écrit n'est pas repréparé ; un préfixe trop court ne couvre rien", () => {
    expect(coveredByRules("J01CA04", [{ atcPrefixes: ["J01"] }])).toBe(true);
    expect(coveredByRules("C10AA05", [{ atcPrefixes: ["J01"] }])).toBe(false);
    expect(coveredByRules("C10AA05", [{ atcPrefixes: ["C"] }])).toBe(false);
  });

  it("le modèle reçoit la fiche VIDAL : voies, indications, contre-indications", () => {
    const sheet = buildSheet({ product: fixture("diprostene-product.xml"), routes: fixture("diprostene-routes.xml"), contraindications: fixture("diprostene-ci.xml") })!;
    const text = vidalContext(sheet);
    expect(text).toMatch(/Fiche VIDAL du médicament : DIPROSTENE/);
    expect(text).toMatch(/Voies d'administration : intramusculaire/);
    expect(text).toMatch(/Contre-indications : .*Herpès/);
  });

  it("la fiche d'un produit de parapharmacie dit ce qu'il en est de la grossesse", () => {
    const sheet = buildSheet({ product: fixture("effluvium-product.xml"), document: fixture("effluvium-document.xml") })!;
    expect(paraWarnings(sheet.monograph)).toMatch(/enceintes/);
    expect(paraWarnings(null)).toBeNull();
  });
});

describe("routine préparée avec VIDAL", () => {
  const ids = new Set(["P01", "P02", "P03"]);
  it("garde 2 à 4 étapes de la liste, une phrase avec {product}", () => {
    const ok = parseRoutine({ aucune: false, titre: "Routine nez", raison: "VIDAL : épistaxis", phrase: "Nettoyez avec {product}.", etapes: [{ nom: "Laver", id: "P01" }, { nom: "Protéger", id: "P02" }] }, ids);
    expect(ok?.steps.map((s) => s.id)).toEqual(["P01", "P02"]);
  });
  it("refuse « aucune », une seule étape, un produit hors liste ou une phrase sans {product}", () => {
    expect(parseRoutine({ aucune: true }, ids)).toBeNull();
    expect(parseRoutine({ aucune: false, titre: "Routine", raison: "VIDAL : x", phrase: "Avec {product}.", etapes: [{ nom: "Laver", id: "P01" }] }, ids)).toBeNull();
    expect(parseRoutine({ aucune: false, titre: "Routine", raison: "VIDAL : x", phrase: "Avec {product}.", etapes: [{ nom: "Laver", id: "P01" }, { nom: "Autre", id: "P99" }] }, ids)).toBeNull();
    expect(parseRoutine({ aucune: false, titre: "Routine", raison: "VIDAL : x", phrase: "Sans produit.", etapes: [{ nom: "Laver", id: "P01" }, { nom: "Hydrater", id: "P02" }] }, ids)).toBeNull();
  });
});
