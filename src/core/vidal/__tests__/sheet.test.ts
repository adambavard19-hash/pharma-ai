import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { decodeEntities, htmlToText } from "../atom";
import { alertsOf, alertsRequest, buildSheet, hitsOf, rankHits } from "../sheet";

/** De vraies réponses de l'API VIDAL, relevées le 1er déc. 2026 (sans les clés). */
const fixture = (name: string) => readFileSync(join(__dirname, "fixtures", name), "utf8");

describe("lecture des flux VIDAL", () => {
  it("décode les entités doublement échappées", () => {
    expect(decodeEntities(decodeEntities("Pr&amp;eacute;caution d&amp;#39;emploi"))).toBe("Précaution d'emploi");
    expect(htmlToText("&lt;p&gt;Risque: &lt;/p&gt;&lt;p&gt;h&amp;eacute;morragies&lt;/p&gt;")).toBe("Risque:\nhémorragies");
  });

  it("Diprostène : médicament injectable, H02AB, sur liste 1", () => {
    const sheet = buildSheet({
      product: fixture("diprostene-product.xml"),
      atc: fixture("diprostene-atc.xml"),
      routes: fixture("diprostene-routes.xml"),
      contraindications: fixture("diprostene-ci.xml"),
    })!;
    expect(sheet.vidalId).toBe("5397");
    expect(sheet.kind).toBe("MEDICAMENT");
    expect(sheet.name).toMatch(/DIPROSTENE susp inj/);
    expect(sheet.atc?.code).toMatch(/^H02AB/);
    expect(sheet.routes).toContain("intramusculaire");
    expect(sheet.routes).toContain("intra-articulaire");
    expect(sheet.list).toBe("Liste 1");
    expect(sheet.withoutPrescription).toBe(false);
    expect(sheet.contraindications.map((c) => c.label)).toContain("Herpès");
    expect(sheet.contraindications.find((c) => c.label === "Herpès")?.absolute).toBe(true);
    expect(sheet.contraindications.find((c) => /Nouveau-né/.test(c.label))?.absolute).toBe(false);
  });

  it("Effluvium : parapharmacie, trouvée par son code-barres, avec sa fiche texte", () => {
    expect(hitsOf(fixture("effluvium-search-code.xml"))).toEqual([{ vidalId: "143778", name: expect.stringMatching(/EFFLUVIUM/) }]);
    const sheet = buildSheet({ product: fixture("effluvium-product.xml"), document: fixture("effluvium-document.xml") })!;
    expect(sheet.kind).toBe("PARAPHARMACIE");
    expect(sheet.monograph).toMatch(/Composition/i);
    expect(sheet.monograph).toMatch(/enceintes/);
    expect(sheet.monograph).not.toMatch(/<|&lt;/);
  });
});

describe("analyse d'une liste de produits", () => {
  it("aucune donnée de patient dans la requête : un patient vide, des identifiants de produits", () => {
    const xml = alertsRequest(["76005", "19846", "pas-un-id"]);
    expect(xml).toContain("<patient/>");
    expect(xml).toContain("vidal://product/76005");
    expect(xml).not.toContain("pas-un-id");
    expect(xml).not.toMatch(/dateOfBirth|gender|weight/);
  });

  it("ibuprofène + Seroplex : l'interaction ANSM en premier, ni effets indésirables ni précaution liée au sexe", () => {
    const alerts = alertsOf(fixture("alerts-ibuprofene-seroplex.xml"));
    expect(alerts[0].type).toBe("DRUG_INTERACTION");
    expect(alerts[0].title).toMatch(/SEROPLEX.*IBUPROFENE/);
    expect(alerts[0].text).toMatch(/hémorragies/);
    expect(alerts[0].source).toMatch(/Ansm/);
    expect(alerts.some((a) => a.type === "SIDE_EFFECT")).toBe(false);
    expect(alerts.some((a) => /enceinte/.test(a.text))).toBe(false);
  });
});

describe("le produit demandé d'abord", () => {
  it("« kardegic » : KARDEGIC avant l'aspirine injectable", () => {
    const hits = [
      { vidalId: "1", name: "ACIDE ACETYLSALICYLIQUE PANPHARMA 1 g pdre/solv p sol inj" },
      { vidalId: "2", name: "KARDEGIC 75 mg pdre p sol buv en sachet" },
    ];
    expect(rankHits("kardegic", hits)[0].vidalId).toBe("2");
    expect(rankHits("Doliprane 1000", [{ vidalId: "a", name: "DOLIPRANE 500 mg gél" }, { vidalId: "b", name: "DOLIPRANE 1000 mg cp" }])[0].vidalId).toBe("b");
  });
});
