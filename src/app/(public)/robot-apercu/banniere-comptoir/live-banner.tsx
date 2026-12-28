"use client";

import { useState } from "react";
import type { IslandAdvice } from "@/components/island/counter-island";
import type { IslandOutcome } from "@/core/island/banner-flow";
import { MixIsland } from "@/components/island/mix-island";
import { ISLAND_CSS } from "@/components/island/island-shell";
import { AURORE_CSS } from "@/components/island/island-aurore";
import { FicheSource, ficheFromUrl } from "@/components/island/vidal-fiche";
import type { CounterSheet } from "../../../../../agent/src/counter-sheet";

const ficheLoader = ficheFromUrl((name) => `/api/poste/fiche-vidal-essai?q=${encodeURIComponent(name)}`);

/**
 * La vente d'exemple complète (fondateur, 6 déc. 2026 : « la bannière complète, finie, avec toutes les améliorations ») : une
 * ordonnance reconnue (amoxicilline + prednisolone + Hélicidine = infection ORL avec toux), le conseil n° 1 sous antibiotique,
 * une routine, et le Zolpidem du même patient. Trois conseils au plus, la routine compte pour un. Produits et prix : exemples ;
 * les fiches VIDAL, elles, sont les vraies.
 */
const SITUATION = { key: "orl-toux", title: "Infection ORL avec toux", drugs: ["Amoxicilline", "Prednisolone", "Hélicidine"] };

function sheet(name: string, extra: Partial<CounterSheet>): CounterSheet {
  return { name, reasons: [], script: "", contraindications: [], usage: [], description: "", more: { contraindications: 0, usage: 0 }, cut: false, situation: SITUATION, ...extra };
}

const BASE: IslandAdvice[] = [
  {
    name: "LACTIBIANE ATB 10 GELULES",
    drug: "AMOXICILLINE BIOGARAN 1 g",
    price: "11,90 €",
    stock: "IN_STOCK",
    quantity: 7,
    overstock: true,
    shortDate: "03/2027",
    sheet: sheet("LACTIBIANE ATB 10 GELULES", {
      reasons: ["Sous antibiotique, la flore intestinale est fragilisée."],
      script: "Avec l'antibiotique, je vous conseille ce probiotique pour protéger votre flore intestinale.",
      usage: [{ text: "1 gélule par jour, à 2 heures d'écart de l'antibiotique." }],
      contraindications: [{ text: "Déconseillé chez la personne immunodéprimée ou porteuse d'un cathéter." }],
      noInteraction: "Amoxicilline",
      forTreatment: "1 boîte pour les 7 jours d'antibiotique",
      ask: ["C'est pour un enfant ?", "Déjà eu la diarrhée sous antibiotique ?"],
      answers: [
        { ask: 0, label: "Oui", say: "La forme enfant : comprimé à croquer, goût fraise.", product: { name: "LACTIBIANE ATB ENFANT 10 COMPRIMES", price: "10,90 €", stock: "IN_STOCK", quantity: 3 } },
        { ask: 0, label: "Non", say: "La gélule adulte convient." },
        { ask: 1, label: "Oui", say: "Commencer dès aujourd'hui et continuer 7 jours après la fin de l'antibiotique : 2 boîtes." },
        { ask: 1, label: "Non", say: "1 gélule par jour pendant le traitement suffit." },
      ],
      alternatives: [{ name: "ULTRA-LEVURE 200 MG 10 GELULES", price: "7,20 €", stock: "IN_STOCK", quantity: 9 }, { name: "PROBIOLOG FLORVITAL 30 GELULES", price: "14,90 €", stock: "LOW_STOCK", quantity: 3 }],
    }),
  },
  {
    name: "PRORHINEL SPRAY DOUX 100ML",
    drug: "HELICIDINE 10 % SIROP",
    price: "6,90 €",
    stock: "IN_STOCK",
    quantity: 11,
    sheet: sheet("PRORHINEL SPRAY DOUX 100ML", { usage: [{ text: "2 à 3 pulvérisations par narine, matin et soir." }], routine: { key: "routine-orl", title: "Nez bouché, en douceur", step: "Laver le nez", index: 0, count: 2 } }),
  },
  {
    name: "PHYSIOMER NEZ BOUCHE 135ML",
    drug: "HELICIDINE 10 % SIROP",
    price: "8,50 €",
    stock: "LOW_STOCK",
    quantity: 2,
    sheet: sheet("PHYSIOMER NEZ BOUCHE 135ML", { usage: [{ text: "1 pulvérisation par narine, jusqu'à 6 fois par jour." }], routine: { key: "routine-orl", title: "Nez bouché, en douceur", step: "Déboucher", index: 1, count: 2 } }),
  },
  {
    name: "AEQUASYAL SPRAY BUCCAL 20ML",
    drug: "ZOLPIDEM ZENTIVA 10 mg",
    price: "12,90 €",
    stock: "IN_STOCK",
    quantity: 6,
    challenge: true,
    challengeLabel: "Laboratoire · 1 € par boîte",
    sheet: sheet("AEQUASYAL SPRAY BUCCAL 20ML", {
      reasons: ["Sécheresse buccale fréquemment rapportée sous zolpidem."],
      usage: [{ text: "1 à 2 pulvérisations à l'intérieur des joues, 3 à 4 fois par jour." }],
      contraindications: [{ text: "Allergie à l'un des composants." }],
      noInteraction: "Zolpidem",
      ask: ["La bouche est sèche surtout la nuit ?", "Vous portez un appareil dentaire ?"],
      answers: [
        { ask: 0, label: "Oui, la nuit", say: "Un gel tient plus longtemps : à appliquer au coucher.", product: { name: "GUM HYDRAL GEL HUMECTANT 50ML", price: "9,50 €", stock: "IN_STOCK", quantity: 4 } },
        { ask: 0, label: "Non, la journée", say: "Le spray suffit, quand la bouche est sèche." },
        { ask: 1, label: "Oui", say: "Un bain de bouche sans alcool, compatible avec l'appareil.", product: { name: "BIOXTRA BAIN DE BOUCHE 250ML", price: "10,90 €", stock: "IN_STOCK", quantity: 2 } },
        { ask: 1, label: "Non", say: "Le spray convient." },
      ],
      alternatives: [{ name: "GUM HYDRAL GEL HUMECTANT 50ML", price: "9,50 €", stock: "IN_STOCK", quantity: 4 }],
    }),
  },
];

/** Le fichier de stock a plus de 3 jours : pas de prix, le dernier chiffre connu avec sa date. */
function withStaleStock(items: IslandAdvice[]): IslandAdvice[] {
  return items.map((item) => ({ ...item, stock: "UNKNOWN", quantity: undefined, sheet: item.sheet ? { ...item.sheet, alternatives: item.sheet.alternatives?.map((other) => ({ name: other.name, stock: "UNKNOWN" })) } : item.sheet }));
}

export function CompleteBanner() {
  const [open, setOpen] = useState(false);
  const [outcomes, setOutcomes] = useState<(IslandOutcome | undefined)[]>([]);
  const [stale, setStale] = useState(false);
  const [key, setKey] = useState(0);
  const items = stale ? withStaleStock(BASE) : BASE;
  const soldFirst = outcomes[0] === "SOLD";
  return (
    <div className="flex flex-wrap items-start gap-8">
      <FicheSource.Provider value={ficheLoader}>
        <div data-ile-style="aurore" className="relative" key={key}>
          <style>{`${ISLAND_CSS}\n${AURORE_CSS}`}</style>
          <MixIsland
            items={items}
            outcomes={outcomes}
            open={open}
            cards
            everyAdvice
            onOpen={() => setOpen(true)}
            onClose={() => setOpen(false)}
            onFinish={() => undefined}
            onAnswer={(index, outcome) => setOutcomes((list) => Object.assign([...list], { [index]: outcome }))}
          />
        </div>
      </FicheSource.Provider>
      <div className="w-[300px] max-w-full space-y-2 rounded-2xl border border-[#E3EBE8] bg-white p-4 text-[13px]">
        <p className="text-[12px] font-bold tracking-[0.14em] uppercase text-[#5B6B66]">Simuler le comptoir</p>
        <button type="button" onClick={() => setOutcomes((list) => Object.assign([...list], { 0: soldFirst ? null : "SOLD" }))} className="w-full rounded-lg border border-[#E3EBE8] px-3 py-2 text-left font-semibold hover:bg-[#F6F9F8]">
          {soldFirst ? "↺ Annuler la vente du Lactibiane" : "Le logiciel de caisse valide : Lactibiane vendu"}
        </button>
        <button type="button" onClick={() => setStale((value) => !value)} className="w-full rounded-lg border border-[#E3EBE8] px-3 py-2 text-left font-semibold hover:bg-[#F6F9F8]">
          {stale ? "↺ Stock à jour" : "Fichier de stock vieux de 4 jours"}
        </button>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setOutcomes([]);
            setStale(false);
            setKey((value) => value + 1);
          }}
          className="w-full rounded-lg border border-[#E3EBE8] px-3 py-2 text-left font-semibold hover:bg-[#F6F9F8]"
        >
          ↺ Tout remettre à zéro
        </button>
      </div>
    </div>
  );
}
