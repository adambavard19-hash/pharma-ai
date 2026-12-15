import type { IslandAdvice } from "@/components/island/counter-island";
import { entryItems } from "../decouvrir/_components/banner-steps";

/**
 * La vente d'exemple de la visite en pharmacie (fondateur, 15 déc. 2026) : celle du site et du premier post, isotrétinoïne,
 * SANS AUCUNE MARQUE (pas de nom de produit commercial en rendez-vous), sans photo inventée, sans marge. Un hydratant oculaire
 * en surstock et date courte, un baume lèvres en challenge, puis la routine peau en trois étapes.
 */
const sheet = (name: string, reason: string, usage: string, routine?: { step: string; index: number }) => ({
  name,
  reasons: [reason],
  script: "",
  contraindications: [],
  usage: [{ text: usage }],
  description: "",
  more: { contraindications: 0, usage: 0 },
  cut: false,
  ...(routine ? { routine: { key: "routine-isotretinoine", title: "Routine peau sous isotrétinoïne", step: routine.step, index: routine.index, count: 3 } } : {}),
});

const base = { drug: "ISOTRÉTINOÏNE 20 mg", outcome: "NONE" as const, margin: "", image: "", availability: "IN_STOCK" };

export const VISIT_DRUG = "ISOTRÉTINOÏNE 20 mg capsule";

export const VISIT_ITEMS: IslandAdvice[] = entryItems({
  items: [
    {
      ...base,
      id: "visite-oeil",
      // Deux conseils pour le même médicament se rangent en « autre choix » l'un de l'autre : chacun nomme ce qu'il soigne.
      drug: "ISOTRÉTINOÏNE 20 mg · yeux",
      challenge: "",
      shortDate: "03/2027",
      name: "Hydratant oculaire",
      price: "9,90 €",
      reason: "Yeux secs sous isotrétinoïne.",
      quantity: "7",
      sheet: sheet("Hydratant oculaire", "Yeux secs sous isotrétinoïne.", "« Le traitement assèche aussi les yeux : quelques gouttes matin et soir, surtout avec des lentilles. »"),
    },
    {
      ...base,
      id: "visite-levres",
      drug: "ISOTRÉTINOÏNE 20 mg · lèvres",
      challenge: "Challenge laboratoire · 1 € par boîte",
      shortDate: "",
      name: "Baume lèvres réparateur",
      price: "7,95 €",
      reason: "Lèvres sèches dès les premiers jours.",
      quantity: "12",
      sheet: sheet("Baume lèvres réparateur", "Lèvres sèches dès les premiers jours.", "« Les lèvres sèchent vite sous ce traitement : à appliquer plusieurs fois par jour, à garder sur soi. »"),
    },
    ...([
      ["visite-r1", "Nettoyer", "Gel nettoyant doux", "12,90 €", "6"],
      ["visite-r2", "Hydrater", "Crème hydratante apaisante", "16,50 €", "4"],
      ["visite-r3", "Protéger", "Soin solaire SPF 50+", "20,75 €", "5"],
    ] as const).map(([id, step, name, price, quantity], index) => ({
      ...base,
      id,
      challenge: "",
      shortDate: "",
      name,
      price,
      reason: "Routine peau sous isotrétinoïne",
      quantity,
      sheet: sheet(name, "Routine peau sous isotrétinoïne", "« Une peau fragilisée : nettoyer doucement, hydrater, protéger du soleil. »", { step, index }),
    })),
  ],
});

// La campagne de surstock du titulaire : le premier conseil passe devant, pastille « Surstock ».
VISIT_ITEMS[0].overstock = true;
