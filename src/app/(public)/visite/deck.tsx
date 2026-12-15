"use client";

import { useState } from "react";
import type { DemoDay } from "@/core/site/demo-slots";
import { Stage, type Slide } from "../presentation/stage";
import { ConstatSlide, IdeaSlide, SCANLINE_CSS } from "../presentation/slides-a";
import { InstallSlide, ResultsSlide } from "../presentation/slides-b";
import { VisitBookingSlide, VisitCover, VisitKnowsSlide, VisitAppSlide, VisitBloodSlide, VisitLiveSale, VisitPatientSlide, VisitSimulatorSlide, VisitTrustSlide, type Simulation } from "./slides";

/**
 * La présentation de la visite en pharmacie (fondateur, 15 déc. 2026) : Adam ou son commercial, à l'iPad, devant le titulaire,
 * 5 minutes. Treize diapositives, la bannière vivante, la simulation avec les chiffres de la pharmacie, et la réservation de la
 * démo à la fin (le vrai agenda, l'e-mail de confirmation part aussitôt). Notes de l'orateur : `?notes=1`.
 */
export function VisitDeck({ days, salesRepCode, presenter }: { days: DemoDay[]; salesRepCode: string; /** Qui présente (`?par=donna`) : noté sur la démo réservée. */ presenter: string | null }) {
  const [simulation, setSimulation] = useState<Simulation>({ clients: 200, counters: 3 });

  const slides: Slide[] = [
    { id: "ouverture", title: "PharmaBoost", render: () => <VisitCover />, notes: "Bonjour, je vous prends 5 minutes. PharmaBoost, c'est un assistant qui s'affiche au comptoir, à côté de votre logiciel, et qui propose au pharmacien le bon conseil pour chaque ordonnance, pris dans votre stock." },
    { id: "constat", title: "Le constat", render: () => <ConstatSlide />, notes: "Faites-les réagir : « Combien de vos ventes sur ordonnance repartent sans le conseil qui allait avec ? » Touchez une carte pour la retourner : derrière, ce que PharmaBoost change." },
    { id: "idee", title: "Le principe", render: () => <IdeaSlide />, notes: "Trois temps : on scanne comme d'habitude, PharmaBoost propose, le pharmacien décide. On ne change rien à leur logiciel." },
    { id: "vente", title: "Une vente en direct", tone: "light", render: () => <VisitLiveSale />, notes: "Touchez « Scanner une boîte ». La petite bannière cherche, puis annonce les conseils : l'hydratant oculaire en surstock et date courte, le baume lèvres avec l'étoile du challenge, et la routine peau. Touchez une carte pour montrer la fiche. Puis « Biper » : la boîte bipée passe « Vendu »." },
    { id: "bannière", title: "Ce que la bannière sait", render: () => <VisitKnowsSlide />, notes: "Insistez : uniquement leur stock, les dates courtes d'abord (moins de pertes), le surstock qu'ils veulent écouler, les challenges des laboratoires, et les routines. Touchez la routine pour l'ouvrir." },
    { id: "confiance", title: "La confiance", render: () => <VisitTrustSlide />, notes: "La question qui revient : « Qui choisit les conseils ? » Notre pharmacienne, Donna, les valide un par un, avec le produit précis. Le pharmacien reste maître. Et aucune fiche patient." },
    { id: "patient", title: "Le bilan et l'appli", render: () => <VisitPatientSlide />, notes: "Le patient repart avec son bilan conseil par e-mail, avec son accord : son traitement, les conseils, quand les prendre. Il le retrouve dans l'appli PharmaBoost. Touchez « Les cures » : 7 jours avant la fin, un rappel au nom de la pharmacie, il revient. Aucune fiche patient." },
    { id: "appli", title: "L'appli PharmaBoost", render: () => <VisitAppSlide />, notes: "L'appli gratuite des patients. « Scanner une boîte » : le patient scanne sa boîte, il voit toute la fiche (à quoi il sert, comment le prendre, ce qu'il faut savoir), les conseils qui vont avec, et s'ils sont dans sa pharmacie (la lecture du stock arrive bientôt : dites-le comme ça). « Offres et alertes » : une remise d'un laboratoire ou l'offre de la pharmacie apparaît chez tous ses patients, avec une notification. « Sa pharmacie » : il choisit la sienne et y revient." },
    { id: "prise-de-sang", title: "La prise de sang", render: () => <VisitBloodSlide />, notes: "Dans l'appli, le patient photographie ses résultats : chaque analyse sur une carte du corps. Touchez un organe (les os pour la vitamine D) : la jauge, la zone normale, l'explication. Changez de patient en haut. Pour un manque léger, le complément validé par Donna, à demander à la pharmacie. Rien n'est enregistré." },
    { id: "resultats", title: "Pour le titulaire", render: () => <ResultsSlide />, notes: "Pour le titulaire : les conseils proposés, vendus, le chiffre d'affaires ajouté et la marge, par collaborateur. Les collaborateurs ne voient que leurs ventes, sans montant. Le bilan arrive chaque semaine par e-mail. Les chiffres affichés sont des exemples." },
    { id: "calcul", title: "Avec vos chiffres", tone: "deep", render: () => <VisitSimulatorSlide value={simulation} onChange={setSimulation} />, notes: "Demandez : « Combien de clients par jour, environ ? Combien de comptoirs ? » Réglez devant eux. Montrez que ça fait moins de trois conseils par comptoir et par jour. Rappelez que c'est une estimation." },
    { id: "installation", title: "L'installation", render: () => <InstallSlide />, notes: "Touchez « Installer ». Un double-clic par poste, le logiciel ne change pas, et la mise en service est faite avec eux : installation, réglages, formation." },
    { id: "demo", title: "Réserver la démo", render: () => <VisitBookingSlide days={days} salesRepCode={salesRepCode} simulation={simulation} presenter={presenter} />, notes: "Remplissez avec eux : prénom, nom, portable, e-mail, et le créneau. « Réserver la démo » : la démo est dans notre agenda, et ils reçoivent l'e-mail de confirmation tout de suite. Pas de créneau qui convient ? « Être rappelé »." },
  ];

  return (
    <>
      <style>{SCANLINE_CSS}</style>
      <Stage slides={slides} />
    </>
  );
}
