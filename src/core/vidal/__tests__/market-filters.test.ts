import { describe, expect, it } from "vitest";
import { isForAnimals, marketAudienceOf, marketFormOf, refineMatches } from "../market-filters";

describe("les filtres du marché VIDAL (Donna, 22 déc. 2026)", () => {
  it("la forme : la vitamine C à avaler d'un côté, les sérums et crèmes de l'autre", () => {
    for (const name of ["UPSA Vitamine C 1000 Cpr à croquer T/15", "APRIUM Vitamine C 1000 mg Cpr eff B/20", "NOVOMA Vitamine C liposomale Gél Fl/90", "BIOCYTE Vitamine C liposomée Pdr 10Sticks", "LEHNING PATE SUISSE Vitamine C Gomme B/40", "HERBESAN Panax Ginseng Gelée royale Vitamine C Acérola S buv 20Amp/15ml", "JUVAMINE COLLAGENE VITAMINE C Pdr beauté de la peau Pot/150g", "LACTIBIANE REFERENCE Stick orodispersible orange B/20"]) {
      expect(marketFormOf(name), name).toBe("ORAL");
    }
    for (const name of ["CERAVE SKIN RENEWING Sérum Vitamine C T/30ml", "NUHANCIAM Mousse nettoyante Vitamine C Fl pompe/150ml", "ALEXIS COSMETIC SO RICH! Masque capillaire vitaminé Spray/150ml", "LACTIBIANE TOPIC AD Cr T/125ml", "IROHA Patch yeux anti-fatigue Vitamine C Sach/2"]) {
      expect(marketFormOf(name), name).toBe("EXTERNAL");
    }
    for (const name of ["SUPRALAB VITAMINE C LIPOSOMALE 60 GEL", "SIDN VITAMINE C LIPOSOMALE 500 MG SID 30GEL", "MICRONUTRAE VITAMINE C EFFE CITRON 20 CPS", "SAWES Bonbon citron sans sucre vitamine c Blister/8", "UPSA Vitamine C Gom à mâcher kids Pot/60", "COOPER VITASCORBOLGOMMES VITAMINE C 1000MG 30 X2", "LIQUAMINE D3 VEGAN Vitamine D3 1000 UI Liquide Fl cpte-gttes/20ml"]) {
      expect(marketFormOf(name), name).toBe("ORAL");
    }
    for (const name of ["Q+A Gel Vitamine C body scrub Pot/200ml", "SENCE EAU MICELLAIRE VITAMINE C 750ML", "NOVEXPERT Brume Vitamine C Spray/150ml"]) expect(marketFormOf(name), name).toBe("EXTERNAL");
    expect(marketFormOf("ETAT PUR ACTIF PUR VITAMINE C 10 % Sol Fl/15ml")).toBe("UNKNOWN");
  });

  it("adulte ou enfant, lu dans le libellé", () => {
    expect(marketAudienceOf("LACTIBIANE REFLEXE ENFANT Sachet 10/1g")).toBe("CHILD");
    expect(marketAudienceOf("FRANCE BEBE GUMMIES IMMUNITY Vitamine D Propolis Gomme cerise 4 ans Pot/60")).toBe("CHILD");
    expect(marketAudienceOf("NHCO ORTHOSAMINE 3-18ANS")).toBe("CHILD");
    expect(marketAudienceOf("LACTIBIANE REFERENCE Stick orodispersible orange B/20")).toBe("ADULT");
  });

  it("les produits pour animaux : le type VIDAL, ou l'espèce écrite", () => {
    expect(isForAnimals({ name: "EQUISPORT ELECTROLYTES S buv Bd/25l", itemType: "VETERINARY" })).toBe(true);
    expect(isForAnimals({ name: "Croquettes chien adulte", itemType: "DIETETIC" })).toBe(true);
    expect(isForAnimals({ name: "APURNA ELECTROLYTES Pdr pour boisson neutre 5Sach/8g", itemType: "DIETETIC" })).toBe(false);
  });

  it("« Affiner » : dosages avec ou sans espace, virgule = ou, tiret = sans", () => {
    expect(refineMatches("APRIUM Vitamine C 1000 mg Cpr eff B/20", "1000mg")).toBe(true);
    expect(refineMatches("COOPER VITASCORBOLGOMMES VITAMINE C 1000MG 30 X2", "1000 mg")).toBe(true);
    expect(refineMatches("UPSA Vitamine C 1000 Cpr à croquer T/15", "1000mg")).toBe(true);
    expect(refineMatches("JUVAMINE VITAMINE C 500 Cpr à croquer B/120", "500 mg, 1000 mg")).toBe(true);
    expect(refineMatches("BEAVERHILL Taxifoline et Vitamine C 30 mg Gél Pilulier/90", "500 mg, 1000 mg")).toBe(false);
    expect(refineMatches("NOVABOOST Vitamine C 1000 mg + Zinc 10 mg + Vitamine D3 1000 UI", "10 mg")).toBe(true);
    expect(refineMatches("NOVABOOST Vitamine C 1000 mg + Zinc 10 mg", "100 mg")).toBe(false);
    expect(refineMatches("COPMED Vitamine D3 2000 UI S buv Fl/20ml", "2000mg")).toBe(false);
    expect(refineMatches("CERAVE SKIN RENEWING Sérum Vitamine C T/30ml", "vitamine -serum")).toBe(false);
    expect(refineMatches("La Compagnie des Sens Gél Magnésium bisglycinate", "magnesium bisglycinate")).toBe(true);
  });
});
