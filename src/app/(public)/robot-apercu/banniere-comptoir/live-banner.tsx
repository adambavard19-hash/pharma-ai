"use client";

import { useState } from "react";
import type { IslandAdvice } from "@/components/island/counter-island";
import type { IslandOutcome } from "@/core/island/banner-flow";
import { MixIsland } from "@/components/island/mix-island";
import { ISLAND_CSS } from "@/components/island/island-shell";
import { AURORE_CSS } from "@/components/island/island-aurore";

/** Vente d'exemple (fondateur, 6 déc. 2026) : le Zolpidem de la photo de Donna, avec le bon produit. Prix et produits : exemples. */
const ITEMS: IslandAdvice[] = [
  {
    name: "AEQUASYAL SPRAY BUCCAL 20ML",
    drug: "ZOLPIDEM ZENTIVA 10 mg",
    price: "12,90 €",
    stock: "IN_STOCK",
    quantity: 6,
    reason: "Sécheresse buccale fréquemment rapportée sous zolpidem.",
    sheet: {
      name: "AEQUASYAL SPRAY BUCCAL 20ML",
      reasons: ["Sécheresse buccale fréquemment rapportée sous zolpidem : spray buccal d'hydratation, sans interaction."],
      script: "Vous avez la bouche sèche depuis le début du traitement ? Ce spray hydrate la bouche pendant plusieurs heures.",
      contraindications: [{ text: "Allergie à l'un des composants." }],
      usage: [{ text: "1 à 2 pulvérisations à l'intérieur des joues, 3 à 4 fois par jour." }, { text: "Peut s'utiliser avant le coucher." }],
      description: "",
      more: { contraindications: 0, usage: 0 },
      cut: false,
      ask: ["La bouche est sèche surtout la nuit ?", "Vous portez un appareil dentaire ?"],
      answers: [
        { ask: 0, label: "Oui, la nuit", say: "Un gel tient plus longtemps : à appliquer au coucher.", product: { name: "GUM HYDRAL GEL HUMECTANT 50ML", price: "9,50 €" } },
        { ask: 0, label: "Non, la journée", say: "Le spray suffit : 1 à 2 pulvérisations quand la bouche est sèche." },
        { ask: 1, label: "Oui", say: "Un gel sans sucre, à étaler sur les gencives et sous l'appareil.", product: { name: "BIOXTRA GEL BUCCAL 50ML", price: "10,90 €" } },
        { ask: 1, label: "Non", say: "Le spray convient." },
      ],
      alternatives: [{ name: "GUM HYDRAL GEL HUMECTANT 50ML", price: "9,50 €" }],
    },
  },
  {
    name: "LACTIBIANE ATB 10 GELULES",
    drug: "AMOXICILLINE BIOGARAN 1 g",
    price: "11,90 €",
    stock: "LOW_STOCK",
    quantity: 2,
    reason: "Sous antibiotique, la flore intestinale est fragilisée.",
    sheet: {
      name: "LACTIBIANE ATB 10 GELULES",
      reasons: ["Sous antibiotique, la flore intestinale est fragilisée : probiotique pendant toute la durée du traitement."],
      script: "",
      contraindications: [{ text: "Déconseillé chez la personne immunodéprimée ou porteuse d'un cathéter." }],
      usage: [{ text: "1 gélule par jour, à 2 heures d'écart de l'antibiotique." }],
      description: "",
      more: { contraindications: 0, usage: 0 },
      cut: false,
      alternatives: [{ name: "ULTRA-LEVURE 200 MG 10 GELULES", price: "7,20 €" }],
    },
  },
];

export function LiveBanner({ opened }: { opened: boolean }) {
  const [open, setOpen] = useState(opened);
  const [outcomes, setOutcomes] = useState<(IslandOutcome | undefined)[]>([]);
  return (
    <div data-ile-style="aurore" className="relative">
      <style>{`${ISLAND_CSS}\n${AURORE_CSS}`}</style>
      <MixIsland
        items={ITEMS}
        outcomes={outcomes}
        open={open}
        cards
        everyAdvice
        startAt={0}
        onOpen={() => setOpen(true)}
        onClose={() => setOpen(false)}
        onFinish={() => undefined}
        onAnswer={(index, outcome) => setOutcomes((list) => Object.assign([...list], { [index]: outcome }))}
      />
    </div>
  );
}
