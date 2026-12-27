"use client";

import { OVERSTOCK_LABEL } from "@/core/overstock/campaign";
import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Hourglass, LifeBuoy, MessageCircle, Minus, Pill, Star, X } from "lucide-react";
import type { HelpAdvice } from "@/core/poste/island-bridge";
import { BANNER } from "../../../agent/src/banner-design";
import type { CounterSheetLine } from "../../../agent/src/counter-sheet";
import type { IslandOutcome } from "@/core/island/banner-flow";
import { Robot } from "@/components/robot";
import type { IslandAdvice } from "./counter-island";
import { withoutMargin } from "./no-margin";
import { sendsToDoctor } from "@/core/counter/answer-filter";
import { IslandShell } from "./island-shell";
import { FicheIsland, FicheLink, FicheOpener, FicheSource } from "./vidal-fiche";
import { HelixBackdrop } from "@/components/app/helix/helix-backdrop";
import { islandTheme, MIX_PAPER, PHARMABOOST_GREEN } from "./island-theme";
import { ROUTINE_CSS, RoutineIsland, RoutineThumbs, type IslandRoutine } from "./routine-island";
import { GreenCross, SCAN_CSS, WHITE_PILL_WIDTH, WhitePill, shortAdviceName, whiteFoundWidth, type ScanLook } from "./scan-capsule";

/**
 * La bannière « mix » du poste (fondateur, 19 oct. 2026, maquette 5 choisie) : le haut reste toujours à l'écran — le meilleur
 * conseil, le challenge, la marge possible de la vente — et, à la souris, elle se déploie sur ce meilleur conseil en deux
 * temps (fondateur, 22 oct. 2026 : « Discours » retiré) : 1. Fiche (posologie, à dire au patient, contre-indications, effets
 * indésirables), 2. Questions (les deux questions, réponses cliquables). Plus de lien « Fiche complète ». Les autres conseils se parcourent avec les flèches ; l'autre possibilité en
 * stock pour la même boîte est à un clic. Vendu / Non vendu restent sans clic : un conseil bipé est « Bipé », et ne compte vendu
 * qu'à la validation de la vente (fondateur, 21 oct. 2026 : « vendu seulement si le pharmacien a cliqué sur FIN Valider »).
 *
 * L'ancienne bannière (`CounterIsland` compacte) reste joignable : `?banniere=ancienne` (voir poste-island.tsx).
 */

const C = islandTheme({ ...BANNER.colors, ...PHARMABOOST_GREEN, ...MIX_PAPER });
const T = BANNER.text;

/** La pastille « Partenaire » : bleu ardoise, discrète, à part des pastilles qui poussent à vendre. */
const PARTNER_BG = "#E3E9F6";
const PARTNER_FG = "#28406E";

/** La pastille « Surstock » : orange, à part du challenge (vert citron) et de la date courte (rouge). */
const OVERSTOCK_BG = "#FFB547";
const OVERSTOCK_FG = "#3D2300";

/** « 4,79 € » → 479 ; rien de lisible → 0. */
export function centsOf(price: string | undefined): number {
  const match = /(\d+)(?:[,.](\d{1,2}))?/.exec((price ?? "").replace(/\s/g, ""));
  if (!match) return 0;
  return Number(match[1]) * 100 + Number((match[2] ?? "0").padEnd(2, "0"));
}

/** 1143 → « 11,43 € ». */
export function eurosOf(cents: number): string {
  return `${(cents / 100).toFixed(2).replace(".", ",")} €`;
}

/**
 * L'ordre de présentation : d'abord ce qui coche le plus (challenge, date courte), puis la meilleure marge ; à égalité, l'ordre
 * du serveur. Rend les index dans `items` (la réponse part toujours avec l'index d'origine).
 */
export function bestOrder(items: readonly Pick<IslandAdvice, "challenge" | "shortDate" | "margin" | "overstock">[]): number[] {
  // Un produit en campagne de surstock passe devant tout (fondateur, 25 oct. 2026) : l'officine veut d'abord l'écouler.
  const score = (item: (typeof items)[number]) => Number(Boolean(item.overstock)) * 10 + Number(Boolean(item.challenge)) + Number(Boolean(item.shortDate));
  return items.map((_, index) => index).sort((a, b) => score(items[b]) - score(items[a]) || centsOf(items[b].margin) - centsOf(items[a].margin) || a - b);
}

/**
 * Les lignes du haut de la bannière repliée (fondateur, 23 oct. 2026 : « conseil 1 en lien avec le produit 1 dans LGPI, conseil
 * 2 avec le produit 2 ») : pour chaque boîte scannée, dans l'ordre où elle est arrivée, son meilleur conseil pas encore vendu
 * (challenge, date courte, puis marge : `bestOrder`), ou son conseil vendu s'ils le sont tous. Un conseil sans boîte connue fait
 * sa propre ligne. Rend des index dans `items`.
 */
export function headsByBox(items: readonly Pick<IslandAdvice, "drug">[], order: readonly number[], sold: (index: number) => boolean): number[] {
  const boxes: (string | number)[] = [];
  items.forEach((item, index) => {
    const key = item.drug || index;
    if (!boxes.includes(key)) boxes.push(key);
  });
  // Une boîte dont tous les conseils sont des étapes de routine (hors de `order`) n'a pas de carte à elle.
  return boxes
    .map((key) => {
      const mine = order.filter((index) => (items[index].drug || index) === key);
      return mine.find((index) => !sold(index)) ?? mine[0];
    })
    .filter((head): head is number => head !== undefined);
}

/** Ce que la vente peut rapporter : la somme des marges connues des conseils (« jusqu'à 11,43 € »). */
export function possibleMargin(items: readonly Pick<IslandAdvice, "margin">[]): number {
  return items.reduce((sum, item) => sum + centsOf(item.margin), 0);
}

// « Discours » retiré, « Aide » ajoutée (fondateur, 22 oct. 2026) : la fiche, les questions, et l'aide quand on ne sait pas répondre.
type Step = "ask" | "sheet" | "help";
const STEPS: { id: Step; label: string; Icon: typeof Pill }[] = [
  { id: "sheet", label: "Fiche", Icon: Pill },
  { id: "ask", label: "Questions", Icon: MessageCircle },
  { id: "help", label: "Aide", Icon: LifeBuoy },
];

export type MixIslandProps = {
  items: IslandAdvice[];
  outcomes: readonly (IslandOutcome | undefined)[];
  /** Déployée (la souris est sur l'île) ; repliée, seul le haut reste. */
  open: boolean;
  /** Debout contre un bord de l'écran : plus étroite. */
  narrow?: boolean;
  look?: number | null;
  aurore?: boolean;
  onOpen: () => void;
  /** Un clic sur le haut de la bannière ouverte la referme (fondateur, 21 oct. 2026). */
  onClose?: () => void;
  onFinish: () => void;
  onAnswer: (index: number, outcome: IslandOutcome) => void;
  /** Les boîtes scannées : celle qui est en challenge (toute la gamme d'un laboratoire) le dit en haut, avec son gain. */
  boxes?: { id: string; name: string; challenge?: string; reward?: string }[];
  /** L'onglet « Aide » : les questions déjà posées sur cette vente et leurs réponses ; absent, pas d'onglet Aide. */
  help?: { log: HelpExchange[]; onAsk: (question: string, advice: HelpAdvice) => void };
  /**
   * La routine (fondateur, 28 oct. 2026), en essai : un repère parmi ceux du premier conseil (`routineChip`), à droite de la
   * petite bannière (`headAside`), ou sur une ligne à part sous elle (`belowHead`). La routine elle-même s'ouvre dans une
   * deuxième bannière (routine-island.tsx).
   */
  /** Le conseil sur lequel la grande bannière s'ouvre d'abord (index dans `items`) ; absent : le meilleur pas encore vendu. */
  startAt?: number;
  /** Une ligne par conseil dans la petite bannière, et non une par boîte (la démo au comptoir). */
  everyAdvice?: boolean;
  routineChip?: ReactNode;
  /** Juste à côté du nom du premier conseil (le mot « Routine » qui clignote). */
  routineBeside?: ReactNode;
  headAside?: ReactNode;
  belowHead?: ReactNode;
  /**
   * La bannière « cartes photo » (fondateur, 29 oct. 2026, essai 1 de /robot-apercu/banniere-suite) : une carte par conseil —
   * grande photo, prix et marge à droite, repères en couleur —, qui s'ouvre sur place sur « À dire au patient » et les questions,
   * dont les réponses mènent aux alternatives. Absente : la bannière « mix » d'avant.
   */
  cards?: boolean;
  /** Le scan qui précède (la croix ou la gélule) : la bannière en cartes entre comme dans l'essai. */
  enterFrom?: ScanLook;
  /**
   * Réduire la bannière à tout moment, même en plein conseil (fondateur, 29 oct. 2026 : « elle peut gêner le pharmacien par
   * rapport au LGO »), en essai : la façon de réduire (A à E, /robot-apercu/reduire). Le visuel seul : la vente continue.
   */
  reduce?: ReduceStyle;
  /** Le site (fondateur, 29 oct. 2026) : la bannière montrée d'emblée routine ouverte, ou réduite. */
  initialPanel?: "routine" | "reduced";
};

export type ReduceStyle = "a" | "b" | "c" | "d" | "e";

/** Une question à l'aide et sa réponse (vide tant qu'elle n'est pas arrivée). */
export type HelpExchange = { advice: string; question: string; answer: string; error?: string };

export function MixIsland({ items: rawItems, outcomes, open, narrow, look, aurore = true, onOpen, onClose, onFinish, onAnswer, boxes = [], help, startAt, everyAdvice = false, routineChip, routineBeside, headAside, belowHead, cards = false, enterFrom, reduce, initialPanel }: MixIslandProps) {
  const items = withoutMargin(rawItems);
  const challengedBoxes = boxes.filter((box) => box.challenge);
  // La routine (fondateur, 28 oct. 2026, essai « C » qui clignote) : ses étapes quittent la liste des conseils ; leurs photos
  // clignotent à droite de la petite bannière et, au survol, la routine s'ouvre dans une deuxième bannière.
  const routine = routineOf(items, outcomes);
  const [routineOpen, setRoutineOpen] = useState(initialPanel === "routine");
  // Le produit dont la fiche VIDAL est ouverte ; les produits ne sont cliquables que si la bannière sait où lire une fiche.
  const [fiche, setFiche] = useState<string | null>(null);
  const ficheSource = useContext(FicheSource);
  const openFiche = ficheSource ? setFiche : null;
  const allOrder = bestOrder(items);
  const order = routine && routine.indexes.length < items.length ? allOrder.filter((i) => !routine.indexes.includes(i)) : allOrder;
  const sold = (index: number) => outcomes[index] === "SOLD";
  const soldIndexes = order.filter(sold);
  const firstOpen = order.find((index) => !sold(index)) ?? order[0];
  const [at, setAt] = useState(() => Math.max(0, order.indexOf(startAt !== undefined && order.includes(startAt) ? startAt : firstOpen)));
  const [step, setStep] = useState<Step>("sheet");
  const position = Math.min(at, order.length - 1);
  const index = order[position];
  const item = items[index];
  const go = (next: number) => {
    setAt((next + order.length) % order.length);
    setStep("sheet");
  };
  const alternatives = order.map((i, pos) => ({ i, pos })).filter(({ i }) => i !== index && item.drug && items[i].drug === item.drug);
  const heads = everyAdvice ? order : headsByBox(items, order, sold);
  // Un conseil vendu (le logiciel de caisse le dit) descend en bas, grisé, coché : il laisse la place aux autres (6 déc. 2026).
  const cardHeads = [...heads.filter((head) => !sold(head)), ...heads.filter((head) => sold(head))];
  // Une ligne du haut : la grande bannière s'ouvre (ou reste ouverte) sur ce conseil.
  const show = (head: number) => {
    setAt(Math.max(0, order.indexOf(head)));
    setStep("sheet");
    if (!open) onOpen();
  };
  const width = narrow ? (open ? 330 : 300) : open ? 400 : 400;

  // La bannière réduite : la petite bannière blanche (« pill »), ou la croix seule (« dot »). Elle se rouvre d'un clic ; la vente,
  // elle, continue (rien n'est vendu ni refusé en réduisant).
  const [reduced, setReduced] = useState<null | "pill" | "dot">(initialPanel === "reduced" ? "pill" : null);
  const [over, setOver] = useState(false);
  // Réduite d'un clic, la petite bannière apparaît sous la souris : sans ce verrou, le survol la rouvrait aussitôt (fondateur,
  // 6 nov. 2026 : « quand j'appuie sur Réduire, ça réouvre direct »). Elle ne se rouvre au survol qu'une fois la souris sortie.
  // La bannière rétrécit en s'animant : la souris en « sort » puis y « rentre » aussitôt. Une sortie ne compte qu'après 700 ms.
  const [armed, setArmed] = useState(true);
  const reducedAt = useRef(0);
  const reduceTo = (to: "pill" | "dot", byClick = true) => {
    setRoutineOpen(false);
    if (open && onClose) onClose();
    setOver(false);
    setArmed(!byClick);
    reducedAt.current = byClick ? performance.now() : 0;
    setReduced(to);
  };
  const armAfterLeave = () => {
    if (performance.now() - reducedAt.current > 700) setArmed(true);
  };
  // D : la bannière se réduit seule 8 secondes après que la souris l'a quittée (ou sans jamais avoir été survolée), et se
  // rouvre au survol. Retenue pour le poste le 2 nov. 2026, avec le bouton « – Réduire » gardé. Un conseil ou une routine
  // ouverts d'un clic restent ouverts : le pharmacien est en train de les lire.
  useEffect(() => {
    if (reduce !== "d" || reduced || over || open || routineOpen) return;
    const id = setTimeout(() => reduceTo("pill", false), 8000);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reduceTo ne dépend que de l'état courant
  }, [reduce, reduced, over, open, routineOpen]);

  if (cards && reduce && reduced) {
    const count = heads.length + (routine ? 1 : 0);
    const reopen = () => setReduced(null);
    if (reduced === "dot") {
      return (
        <>
          <style>{`${SCAN_CSS}\n${CARDS_CSS}`}</style>
          <IslandShell width={52} tone="accent" className="crd-white" contentKey="reduite-croix" label="Bannière réduite (cliquez pour rouvrir)">
            <button type="button" data-ile-reduite="croix" onClick={reopen} title="Rouvrir les conseils" className="relative flex size-[52px] items-center justify-center">
              <GreenCross lit={4} size={26} />
              <span className="absolute top-1 right-1 flex size-[17px] items-center justify-center rounded-full bg-[#0E8A7B] text-[10px] font-extrabold text-white ring-2 ring-white">{count}</span>
            </button>
          </IslandShell>
        </>
      );
    }
    if (reduce === "b") {
      const found = heads.map((head) => ({ name: shortAdviceName(items[head].name), challenge: items[head].challenge, shortDate: Boolean(items[head].shortDate) }));
      return (
        <>
          <style>{`${SCAN_CSS}\n${CARDS_CSS}`}</style>
          <IslandShell width={whiteFoundWidth(found) + 26} tone="accent" className="crd-white" contentKey="reduite-noms" label="Bannière réduite (cliquez pour rouvrir)">
            <button type="button" data-ile-reduite="noms" onClick={reopen} title="Rouvrir les conseils" className="flex w-full items-center pr-3">
              <span className="min-w-0 flex-1"><WhitePill phase="found" found={found} /></span>
              <ChevronDown className="size-4 shrink-0 text-[#0E8A7B]" aria-hidden="true" />
            </button>
          </IslandShell>
        </>
      );
    }
    return (
      <>
        <style>{`${SCAN_CSS}\n${CARDS_CSS}`}</style>
        <IslandShell width={WHITE_PILL_WIDTH + 44} tone="accent" className="crd-white" contentKey="reduite-pastille" label="Bannière réduite (cliquez pour rouvrir)" onPointerEnter={reduce === "d" ? () => { if (!armed) return; setOver(true); reopen(); } : undefined} onPointerLeave={reduce === "d" ? armAfterLeave : undefined}>
          <button type="button" data-ile-reduite="pastille" onClick={reopen} title="Rouvrir les conseils" className="flex h-10 w-full items-center justify-center gap-2.5 px-4">
            <GreenCross lit={4} />
            <span className="text-[11px] font-bold tracking-[0.22em] whitespace-nowrap text-[#0F2B26] uppercase">
              Pharma<span className="text-[#0E8A7B]">boost</span>
            </span>
            <span className="flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#0E8A7B] px-1 text-[10.5px] font-extrabold text-white">{count}</span>
            <ChevronDown className="size-4 text-[#0E8A7B]" aria-hidden="true" />
          </button>
        </IslandShell>
      </>
    );
  }

  // Le haut de la bannière en essai : la croix et PHARMABOOST à gauche, les boutons pour réduire à droite, dans le cadre menthe.
  const reduceBar = reduce && reduce !== "b" && (
    <div data-ile-reduire-barre="" className="flex h-6 items-center gap-1.5 px-1.5 pb-0.5">
      <GreenCross lit={4} size={15} />
      <span className="text-[9.5px] font-bold tracking-[0.2em] text-[#0F2B26] uppercase">
        Pharma<span className="text-[#0E8A7B]">boost</span>
      </span>
      <span className="flex-1" />
      <button type="button" data-ile-reduire="" onClick={() => reduceTo(reduce === "e" ? "dot" : "pill")} title="Réduire la bannière" aria-label="Réduire la bannière" className="inline-flex h-6 items-center gap-1 rounded-full bg-white/85 px-2 text-[10.5px] font-bold text-[#0E7A4E] shadow-sm ring-1 ring-[#0E8A7B]/25 hover:bg-white">
        <Minus className="size-3.5" strokeWidth={3} />
        {reduce !== "e" && reduce !== "c" && "Réduire"}
      </button>
      {reduce === "c" && (
        <button type="button" data-ile-masquer="" onClick={() => reduceTo("dot")} title="Ne garder que la croix" aria-label="Ne garder que la croix" className="inline-flex size-6 items-center justify-center rounded-full bg-white/85 text-[#0E7A4E] shadow-sm ring-1 ring-[#0E8A7B]/25 hover:bg-white">
          <X className="size-3.5" strokeWidth={3} />
        </button>
      )}
    </div>
  );

  if (cards && fiche) {
    // La fiche VIDAL d'un produit prend la place de ce qui était ouvert ; « Retour » y ramène (6 déc. 2026).
    return (
      <>
        <style>{`${ROUTINE_CSS}\n${SCAN_CSS}\n${CARDS_CSS}`}</style>
        <FicheIsland name={fiche} width={narrow ? 248 : 256} onBack={() => setFiche(null)} />
      </>
    );
  }

  if (cards && routine && routineOpen) {
    // La routine ouverte prend aussi la place de la liste (6 déc. 2026) : une seule bannière à l'écran.
    return (
      <>
        <style>{`${ROUTINE_CSS}\n${SCAN_CSS}\n${CARDS_CSS}`}</style>
        <FicheOpener.Provider value={openFiche}>
          <RoutineIsland routine={routine.view} width={narrow ? 248 : 256} cards onClose={() => setRoutineOpen(false)} />
        </FicheOpener.Provider>
      </>
    );
  }

  if (cards && open && !routineOpen) {
    // Le conseil ouvert PREND LA PLACE de la liste (fondateur, 6 déc. 2026 : « c'est beaucoup trop gros, on comprend rien ») : une
    // seule bannière à l'écran, la croix ramène à la liste.
    return (
      <>
        <style>{`${ROUTINE_CSS}\n${SCAN_CSS}\n${CARDS_CSS}`}</style>
        <FicheOpener.Provider value={openFiche}>
        <AdviceIsland
          item={item}
          width={narrow ? 248 : 256}
          sold={sold(index)}
          onClose={onClose}
          onCancelSold={() => onAnswer(index, null)}
          alternatives={alternatives.slice(0, 2).map(({ i, pos }) => ({ item: items[i], go: () => go(pos) }))}
          help={help}
        />
        </FicheOpener.Provider>
      </>
    );
  }

  if (cards) {
    // Plus étroite sur l'écran du logiciel (fondateur, 30 oct. 2026 : « trop large, prend trop d'espace ») : même police, même
    // taille d'écriture, 310 px au lieu de 400 ; photo 48 px et marges plus fines (même jour, « toujours aussi grand »).
    // 2 nov. 2026 (« réduis encore, ça gêne les pharmaciens », et « on ne voit pas le texte au complet ») : 272 px, photo
    // 40 px, écriture un cran plus petite, et les noms ENTIERS (produit et médicament), sur autant de lignes qu'il faut.
    // Même jour, encore un cran : 256 px, photo 36 px.
    const cardsWidth = narrow ? 248 : 256;
    return (
      <>
        <style>{`${ROUTINE_CSS}\n${SCAN_CSS}\n${CARDS_CSS}`}</style>
        {/* Fond blanc sur l'ADN, comme la routine et le conseil ouverts (fondateur, 29 oct. 2026 : « le fond blanc sur toutes les bannières »). */}
        <IslandShell
          width={cardsWidth}
          tone="accent"
          className={`crd-light${enterFrom ? ` crd-enter-${enterFrom}` : ""}`}
          contentKey="cartes"
          label="Conseils de la vente (cliquez sur un conseil pour l'ouvrir)"
          onPointerEnter={reduce === "d" ? () => setOver(true) : undefined}
          onPointerLeave={reduce === "d" ? () => setOver(false) : undefined}
        >
          <div className="relative overflow-hidden rounded-[22px] crd-frame bg-[#EFF3F1]">
            <div className="pointer-events-none absolute inset-0 isolate" aria-hidden="true">
              <HelixBackdrop position="contained" framing="app" lazy className="[&_canvas]:scale-[1.6]" />
            </div>
            <div className="crd-pad relative p-2">
              {reduceBar}
              <div data-ile-cartes="" className="rounded-[18px] bg-white p-1.5 shadow-[0_12px_32px_-18px_rgba(15,43,38,0.55)]" style={{ color: L.ink }}>
                {cardHeads.map((head, row) => {
                  const advice = items[head];
                  const active = open && head === index;
                  const done = sold(head);
                  return (
                    <div key={head} className={`crd-in${row > 0 ? " mt-1 border-t border-[#E3EBE8] pt-1" : ""}`} style={{ animationDelay: `${row * 90}ms` }}>
                      <button
                        type="button"
                        data-ile-replie={row === 0 ? "" : undefined}
                        data-ile-mix-ligne={row + 1}
                        aria-expanded={active}
                        onClick={() => {
                          // Un seul panneau ouvert à la fois : le conseil prend la place de la routine.
                          setRoutineOpen(false);
                          if (active && onClose) onClose();
                          else show(head);
                        }}
                        className={`flex w-full items-center gap-2 rounded-2xl px-1 py-1 text-left transition-colors ${active ? "bg-[#EAF6F0]" : "hover:bg-[#F3F7F5]"}${done ? " opacity-50" : ""}`}
                      >
                        <CardPhoto src={advice.image} name={advice.name} />
                        <span className="min-w-0 flex-1">
                          {/* Le médicament de la vente en premier, en haut à gauche (fondateur, 6 déc. 2026 : « le médicament de base en
                              haut à gauche, c'est pas mal »). */}
                          {/* Les conseils de TOUTE l'ordonnance, du n° 1 au n° 3 (fondateur, 6 déc. 2026 : « c'est censé relier les médicaments ;
                              pas un conseil pour l'amoxicilline puis un autre pour le Zolpidem ») : le médicament se lit en ouvrant. */}
                          <span data-ile-mix-rang="" className="block text-[9.5px] leading-[13px] font-bold tracking-[0.12em] uppercase" style={{ color: L.green }}>Conseil n° {row + 1}</span>
                          {/* Le nom ENTIER, jamais coupé de « … », à côté de la coche « Vendu » (fondateur, 29 oct. puis 2 nov. 2026). */}
                          <span className="flex items-start gap-1.5 text-[13px] leading-[16px] font-bold">
                            <span className="min-w-0 break-words">
                              {advice.name}
                              {/* Un petit ⚠ quand une précaution compte ; le texte se lit en ouvrant le conseil (6 déc. 2026). */}
                              {!done && cautionOf(advice.sheet) && <span data-ile-mix-attention="" className="ml-1" style={{ color: "#B42318" }} title="Précaution : ouvrez le conseil">⚠</span>}
                            </span>
                            {done && <span className="mt-px inline-flex shrink-0 items-center gap-0.5 text-[11px] font-bold" style={{ color: L.green }}><Check className="size-3.5" strokeWidth={3} aria-hidden="true" />Vendu</span>}
                          </span>
                          <span data-ile-mix-repere="" className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] font-semibold">
                            {/* Le prix et la marge sous le nom (2 nov. 2026) : le nom prend toute la largeur, la bannière reste basse. Le
                                prix seulement avec un stock fiable (jamais un chiffre douteux) ; « Marge » en toutes lettres. */}
                            {advice.price && advice.stock !== "UNKNOWN" && <span className="text-[13px] font-bold tabular-nums" style={{ color: L.green }}>{advice.price}</span>}
                            {advice.margin && <span className="inline-block rounded-md bg-[#FFE58A] px-1.5 text-[11px] font-bold whitespace-nowrap text-[#4A3500] tabular-nums">Marge {advice.margin}</span>}
                            {advice.overstock && <span className="rounded-full px-1.5" style={{ background: OVERSTOCK_BG, color: OVERSTOCK_FG }}>{OVERSTOCK_LABEL}</span>}
                            {advice.partner && <span className="rounded-full px-1.5" style={{ background: PARTNER_BG, color: PARTNER_FG }}>Partenaire</span>}
                            {advice.stock !== "UNKNOWN" && (
                              <span className="inline-flex items-center gap-1 rounded-full px-1.5" style={{ color: stockInk(advice), background: stockTint(advice) }}>
                                <span className="size-1.5 rounded-full" style={{ background: stockInk(advice) }} />
                                {stockLabel(advice)}
                              </span>
                            )}
                            {advice.challenge && <span className="inline-flex items-center gap-1 rounded-full bg-[#EEFFC2] px-1.5 text-[#3F5A00]"><Star className="size-3 fill-current" aria-hidden="true" />{T.challenge}</span>}
                            {advice.shortDate && <span className="inline-flex items-center gap-1 text-[#C23A2B]"><Hourglass className="size-3" aria-hidden="true" />{advice.shortDate}</span>}
                          </span>
                        </span>
                      </button>
                    </div>
                  );
                })}

                {/* La boîte scannée en challenge, en pastille comme la marge et le stock (fondateur, 30 oct. 2026 : « juste le nom du
                    produit, l'étoile, le challenge et 1 € par boîte ») : sans le nom de l'opération du laboratoire. */}
                {challengedBoxes.length > 0 && (
                  <div data-ile-challenge="" className="mx-1.5 mt-1 flex flex-wrap gap-1">
                    {challengedBoxes.map((box) => (
                      <span key={box.id} className="inline-block rounded-xl bg-[#EEFFC2] px-2 py-0.5 text-[11px] leading-[15px] font-semibold text-[#3F5A00]">
                        <Star className="mr-1 inline-block size-3 -translate-y-px fill-current align-middle" aria-hidden="true" />
                        {T.challenge} · {box.name}
                        {box.reward ? <span data-ile-challenge-gain=""> · {box.reward}</span> : null}
                      </span>
                    ))}
                  </div>
                )}

                {belowHead}

                {/* Plus de bouton « Terminer » (fondateur, 29 oct. 2026 : « tout se passe depuis le LGO ») : la vente se termine quand le
                    logiciel de gestion la valide. La routine s'ouvre d'un clic, à la place du conseil, dans sa deuxième bannière. */}
                {routine && <div className="mx-1.5 my-1 h-px bg-[#E3EBE8]" />}
                {routine && (
                  <div data-ile-cartes-routine="">
                    <button
                      type="button"
                      aria-expanded={routineOpen}
                      onClick={() => {
                        if (routineOpen) {
                          setRoutineOpen(false);
                          return;
                        }
                        if (open && onClose) onClose();
                        setRoutineOpen(true);
                      }}
                      className={`flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left ${routineOpen ? "bg-[#F1EEFF]" : "hover:bg-[#F3F7F5]"}`}
                    >
                      <span className="flex -space-x-2">
                        {routine.view.steps.filter((step) => step.image).map((step, i) => (
                          <span key={`${step.label}-${i}`} className={routineOpen ? "inline-flex" : "crd-blink inline-flex"} style={{ animationDelay: `${i * 0.25}s` }}>
                            <span className="inline-flex size-[26px] items-center justify-center overflow-hidden rounded-lg border-2 border-white bg-white ring-1 ring-[#E3EBE8]">
                              {/* eslint-disable-next-line @next/next/no-img-element -- photo studio locale */}
                              <img src={step.image} alt="" className="size-full object-contain p-0.5" />
                            </span>
                          </span>
                        ))}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[9.5px] leading-[13px] font-bold tracking-[0.12em] uppercase" style={{ color: "#6B4FD8" }}>Routine</span>
                        <span className="block text-[12.5px] leading-[16px] font-bold break-words">{routine.view.title}</span>
                        <span className="block text-[11px]" style={{ color: L.muted }}>{routine.view.steps.length} produits, étape par étape</span>
                      </span>
                      <ChevronDown className={`size-4 transition-transform ${routineOpen ? "rotate-180" : ""}`} style={{ color: L.muted }} aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
              {reduce === "b" && (
                <button type="button" data-ile-reduire="" onClick={() => reduceTo("pill")} title="Réduire la bannière" aria-label="Réduire la bannière" className="mx-auto mt-1 -mb-1 flex h-5 items-center gap-1 rounded-full px-3 text-[10px] font-bold tracking-[0.08em] text-[#0E5C45] uppercase hover:bg-white/50">
                  <ChevronUp className="size-3.5" strokeWidth={3} /> Réduire
                </button>
              )}
            </div>
          </div>
        </IslandShell>
      </>
    );
  }

  return (
    <>
    {routine && <style>{ROUTINE_CSS}</style>}
    <IslandShell
      width={width}
      tone="accent"
      contentKey={open ? "mix-ouvert" : "mix-replie"}
      label="Conseils de la vente (cliquez pour les voir)"
      // L'hélice d'ADN vivante du site derrière la bannière (fondateur, 21 oct. 2026 : essai « 1 » de /robot-apercu/adn-vivant).
      backdrop={aurore ? <div data-ile-helice="" className="absolute inset-0 isolate"><HelixBackdrop position="contained" framing="app" lazy className="[&_canvas]:scale-[1.6]" /></div> : undefined}
    >
      <div data-ile-mix={open ? "ouvert" : "replie"}>
        {/* Le haut, toujours là (fondateur, 23 oct. 2026) : une ligne par boîte scannée dans LGPI, dans l'ordre du scan — le
            meilleur conseil pour le produit 1, puis pour le produit 2… (stock, marge, challenge, date courte, comme avant). Un clic
            sur une ligne déploie la grande bannière sur CE conseil. */}
        <div className="flex w-full items-start gap-2 px-2 py-1.5">
          <Robot size={30} mood="happy" look={look} label="Le robot PharmaBoost" />
          <div className="min-w-0 flex-1 space-y-1">
            {heads.map((head, row) => {
              const advice = items[head];
              const active = open && head === index;
              return (
                <button
                  key={head}
                  type="button"
                  data-ile-replie={row === 0 ? "" : undefined}
                  data-ile-mix-ligne={row + 1}
                  aria-expanded={open}
                  onClick={() => (active && onClose ? onClose() : show(head))}
                  className={`flex w-full min-w-0 flex-col rounded-lg px-1 py-0.5 text-left${heads.length > 1 && row > 0 ? " border-t border-[#0F2F2A]/10 pt-1" : ""}`}
                >
                  <span className="flex items-center gap-2 text-[13.5px] leading-[18px] font-semibold tracking-[-0.01em] text-[#0F2F2A]">
                    {aurore && row === 0 && <span className="aur-dot shrink-0" aria-hidden="true" />}
                    {heads.length > 1 && (
                      <span className="inline-flex size-[18px] shrink-0 items-center justify-center rounded-full text-[10.5px] font-bold text-white" style={{ background: L.green }}>
                        {row + 1}
                      </span>
                    )}
                    {/* Jamais « 1 bipé · +3,28 € à la validation » (fondateur, 22 oct. 2026 : « je ne veux pas voir ça ») : le nom du conseil. */}
                    <span className="break-words">{advice.name}</span>
                    {row === 0 && routineBeside}
                    {sold(head) && <Check className="size-3.5 shrink-0" strokeWidth={3} style={{ color: L.green }} aria-label="Vendu" />}
                  </span>
                  {heads.length > 1 && advice.drug && <span className="break-words text-[10.5px] leading-[14px] font-semibold text-[#3F5E57]">pour {advice.drug}</span>}
                  {/* Sous le nom, avant tout clic (fondateur, 22 oct. 2026), en couleurs : stock vert (orange s'il est faible, rouge en
                      rupture), marge jaune, challenge vert citron, date courte rouge. */}
                  <span data-ile-mix-repere="" className="mt-0.5 flex flex-wrap items-center gap-1">
                    {advice.overstock && <HeadChip bg={OVERSTOCK_BG} fg={OVERSTOCK_FG}>{OVERSTOCK_LABEL}</HeadChip>}
                    {advice.partner && <HeadChip bg={PARTNER_BG} fg={PARTNER_FG}>Partenaire</HeadChip>}
                    {advice.stock !== "UNKNOWN" && <HeadChip {...stockColors(advice)}>{stockLabel(advice)}</HeadChip>}
                    {advice.margin && <HeadChip bg="#FFE58A" fg="#4A3500">Marge {advice.margin}</HeadChip>}
                    {advice.challenge && <HeadChip bg={C.challengeBg} fg={C.challengeFg}>★ {T.challenge}</HeadChip>}
                    {advice.shortDate && <HeadChip bg="#FF8A80" fg="#4A0B07">{T.shortDate} {advice.shortDate}</HeadChip>}
                    {row === 0 && routineChip}
                  </span>
                </button>
              );
            })}
          </div>
          {headAside}
          {routine && !headAside && <RoutineThumbs routine={routine.view} open={routineOpen} blink onToggle={() => setRoutineOpen((value) => !value)} onHover={() => setRoutineOpen(true)} />}
          <button
            type="button"
            data-ile-client-suivant=""
            data-ile-sans-deploiement=""
            onClick={onFinish}
            className={aurore ? "aur-btn h-8 shrink-0 rounded-full px-3 text-[12px] font-semibold" : "h-8 shrink-0 rounded-xl px-2.5 text-[12px] font-bold"}
            style={aurore ? undefined : { background: C.accent, color: "#04261A" }}
          >
            Terminer →
          </button>
        </div>

        {/* La boîte scannée est en challenge (fondateur, 19 oct. 2026 : Lactibiane Imedia, laboratoire Pileje, 1 € par boîte) :
            toujours visible, repliée ou non. */}
        {challengedBoxes.length > 0 && (
          <div data-ile-challenge="" className="mx-2 mb-1.5 flex items-start gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] leading-[15px] font-semibold" style={{ background: "rgba(242,165,22,0.14)", color: C.challengeIcon }}>
            <span aria-hidden="true">★</span>
            <span className="min-w-0 flex-1">
              {challengedBoxes.map((box) => (
                <span key={box.id} className="block">
                  {/^challenge\b/i.test(box.challenge ?? "") ? box.challenge : `Challenge ${box.challenge}`} : {box.name}
                  {/* Le gain, de la couleur du challenge : sur le fond noir de la bannière, l'encre foncée d'avant ne se voyait plus (21 oct. 2026). */}
                  {box.reward ? <span data-ile-challenge-gain=""> · {box.reward}</span> : null}
                </span>
              ))}
            </span>
          </div>
        )}

        {belowHead}

        {open && (
          <div className="px-2 pb-2">
            <div className="flex items-center gap-2 px-1 pb-1">
              <span className="min-w-0 flex-1 break-words text-[11px] font-semibold text-[#3F5E57]">
                {position === 0 ? "À proposer en premier" : `Conseil ${position + 1} sur ${order.length}`}
                {item.drug ? ` · pour ${item.drug}` : ""}
              </span>
              {order.length > 1 && (
                <>
                  <button type="button" aria-label="Conseil précédent" onClick={() => go(position - 1)} className="inline-flex size-7 items-center justify-center rounded-full bg-[#0F2F2A]/10 text-[#0F2F2A] hover:bg-[#0F2F2A]/20">
                    <ChevronLeft className="size-4" aria-hidden="true" />
                  </button>
                  <button type="button" aria-label="Conseil suivant" onClick={() => go(position + 1)} className="inline-flex size-7 items-center justify-center rounded-full" style={{ background: C.accent, color: "#04261A" }}>
                    <ChevronRight className="size-4" aria-hidden="true" />
                  </button>
                </>
              )}
            </div>

            {/* La carte ouverte, comme l'essai « L » de /robot-apercu/carte-conseil (fondateur, 22 oct. 2026 : « je veux vraiment que
                ça ressemble au L ») : l'hélice du site sur papier clair tout autour, une grande carte blanche pleine, la photo et le titre
                dedans (le petit titre vert ne passe plus sur l'ADN, 22 oct. 2026), le nom et le prix en grand, la raison encadrée, les onglets à droite, des rubriques légères. */}
            <div data-ile-mix-l="" className="relative overflow-hidden rounded-[22px] bg-[#EFF3F1]">
              <div className="pointer-events-none absolute inset-0 isolate" aria-hidden="true">
                <HelixBackdrop position="contained" framing="app" lazy className="[&_canvas]:scale-[1.6]" />
              </div>
              <div className="relative p-2.5">
                <div data-ile-mix-carte="" className="rounded-[18px] p-3 text-left shadow-[0_12px_32px_-18px_rgba(15,43,38,0.55)]" style={{ background: "#FFFFFF", color: L.ink }}>
                  <div className="flex items-center gap-3">
                    {/* La photo studio du produit ; sans photo studio, rien (jamais une photo amateur). */}
                    {item.image && (
                      <span className="inline-flex size-[60px] shrink-0 items-center justify-center rounded-xl bg-white p-1 ring-1 ring-[#E3EBE8]">
                        {/* eslint-disable-next-line @next/next/no-img-element -- image locale de l'agent ou du site, déjà dimensionnée */}
                        <img data-ile-mix-photo="" src={item.image} alt="" width={52} height={52} draggable={false} className="isl-float size-full object-contain" />
                      </span>
                    )}
                    <div className="min-w-0 flex-1 pb-0.5">
                      {item.drug && <p className="text-[10px] font-bold tracking-[0.14em] uppercase" style={{ color: L.green }}>pour {item.drug}</p>}
                      {/* Le prix collé au nom du conseil, puis la marge et le stock sur une même ligne (fondateur, 22 oct. 2026). */}
                      <p key={index} data-ile-mix-titre="" className="mt-0.5 text-[17px] leading-[21px] font-bold tracking-[-0.025em] break-words">
                        {item.sheet?.name || item.name}
                        {/* Le prix seulement avec un stock fiable (jamais un chiffre douteux). */}
                        <span className="ml-2 whitespace-nowrap tabular-nums" style={{ color: L.green }}>{item.price && item.stock !== "UNKNOWN" ? item.price : "—"}</span>
                      </p>
                    </div>
                  </div>
                  <Tags item={item} margin={item.margin} />
                  {(item.sheet?.reasons[0] || item.reason) && (
                    <p className="mt-2 rounded-xl border-2 px-3 py-1.5 text-[12.5px] leading-[17px]" style={{ borderColor: "#5E9C8C", color: L.ink, fontWeight: 400 }}>{item.sheet?.reasons[0] || item.reason}</p>
                  )}

                  {sold(index) ? (
                    // Un conseil bipé : une ligne discrète, pas un grand panneau (fondateur, 22 oct. 2026).
                    <div data-ile-mix-vendu="" className="mt-3 flex items-center gap-2 rounded-xl px-3 py-2 text-[12.5px] font-bold" style={{ background: L.soft, color: L.ink }}>
                      <Check className="size-4 shrink-0" strokeWidth={3} style={{ color: L.green }} aria-hidden="true" />
                      <span className="flex-1">Vendu</span>
                      {soldIndexes.length < order.length && (
                        <button type="button" onClick={() => go(order.findIndex((i) => !sold(i)))} className="h-7 rounded-lg px-2.5 text-[11.5px] font-bold text-white" style={{ background: L.green }}>
                          Conseil suivant
                        </button>
                      )}
                      <button type="button" onClick={() => onAnswer(index, null)} className="text-[11px] font-semibold underline-offset-2 hover:underline" style={{ color: L.muted }}>
                        Annuler
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="mt-2 flex justify-end">
                        <div role="tablist" className="inline-flex rounded-xl border p-1" style={{ background: L.soft, borderColor: "#B9D8CE" }}>
                          {STEPS.filter((entry) => entry.id !== "help" || help).map(({ id, label }) => (
                            <button
                              key={id}
                              type="button"
                              role="tab"
                              aria-selected={step === id}
                              data-ile-mix-etape={id}
                              onClick={() => setStep(id)}
                              className="h-6 rounded-md px-2.5 text-[11.5px] font-semibold"
                              style={step === id ? { background: "#FFFFFF", color: L.ink, boxShadow: "0 1px 3px rgba(15,43,38,.18)" } : { color: L.muted }}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <ScrollBody key={`${index}-${step}`}>
                        {step === "ask" && <Ask key={index} item={item} />}
                        {step === "sheet" && <Sheet item={item} />}
                        {step === "help" && help && <Help item={item} help={help} />}
                      </ScrollBody>
                      {((item.sheet?.alternatives?.length ?? 0) > 0 || alternatives.length > 0) && (
                        <div data-ile-mix-alternative="" className="mt-2">
                          <p className="text-[10px] font-bold tracking-[0.14em] uppercase" style={{ color: L.muted }}>Autre alternative en stock</p>
                          <div className="mt-1 space-y-1">
                            {(item.sheet?.alternatives ?? []).map((other) => (
                              <div key={other.name} className="flex items-center gap-2 rounded-xl border px-2.5 py-1.5" style={{ borderColor: "#E3EBE8" }}>
                                <span className="min-w-0 flex-1 break-words text-[12.5px] font-semibold">{other.name}</span>
                                {other.price && <span className="shrink-0 text-[12.5px] font-bold tabular-nums" style={{ color: L.green }}>{other.price}</span>}
                                {other.margin && <span className="shrink-0 rounded-md border px-1.5 py-0.5 text-[9.5px] font-bold tabular-nums" style={{ borderColor: "#BDE5CF", background: "#EAF8F0", color: "#0E7A4E" }}>MARGE {other.margin}</span>}
                              </div>
                            ))}
                            {alternatives.slice(0, 2).map(({ i, pos }) => (
                              <button key={i} type="button" onClick={() => go(pos)} className="flex w-full items-center gap-2 rounded-xl border px-2.5 py-1.5 text-left hover:bg-[#F6F9F8]" style={{ borderColor: "#E3EBE8" }}>
                                <span className="min-w-0 flex-1 break-words text-[12.5px] font-semibold">{items[i].name}</span>
                                {items[i].price && items[i].stock !== "UNKNOWN" && <span className="shrink-0 text-[12.5px] font-bold tabular-nums" style={{ color: L.green }}>{items[i].price}</span>}
                                <ChevronRight className="size-3.5 shrink-0" style={{ color: L.muted }} aria-hidden="true" />
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>

            {order.length > 1 && (
              <div className="flex justify-center gap-1.5 pt-2">
                {order.map((i, pos) => (
                  <span key={i} className="h-1.5 rounded-full transition-all" style={{ width: pos === position ? 16 : 6, background: sold(i) ? C.challengeBg : pos === position ? "#FFFFFF" : "rgba(255,255,255,0.3)" }} />
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </IslandShell>
    {routine && routineOpen && (
      <RoutineIsland routine={routine.view} width={width} cards onClose={() => setRoutineOpen(false)} onPointerLeave={() => setRoutineOpen(false)} />
    )}
    </>
  );
}

/**
 * La routine de la vente : les conseils qui portent une étape de routine (`sheet.routine`), ceux de la première routine
 * seulement (une vente n'en montre qu'une), rangés dans l'ordre des étapes. `null` sans routine.
 */
function routineOf(items: readonly IslandAdvice[], outcomes: readonly (IslandOutcome | undefined)[]): { indexes: number[]; view: IslandRoutine } | null {
  const first = items.find((item) => item.sheet?.routine)?.sheet?.routine;
  if (!first) return null;
  const indexes = items.map((item, index) => ({ item, index })).filter(({ item }) => item.sheet?.routine?.key === first.key).sort((a, b) => (a.item.sheet?.routine?.index ?? 0) - (b.item.sheet?.routine?.index ?? 0));
  return {
    indexes: indexes.map(({ index }) => index),
    view: {
      title: first.title,
      drug: indexes[0]?.item.drug,
      steps: indexes.map(({ item, index }) => ({
        label: item.sheet?.routine?.step ?? "",
        name: item.sheet?.name || item.name,
        // Le prix seulement avec un stock fiable (jamais un chiffre douteux), comme la carte du conseil.
        price: item.price && item.stock !== "UNKNOWN" ? item.price : undefined,
        margin: item.margin,
        stock: item.stock,
        quantity: item.quantity,
        image: item.image,
        sold: outcomes[index] === "SOLD",
      })),
    },
  };
}

function Tags({ item, margin }: { item: IslandAdvice; /** La marge, pour le pharmacien seul : sur la même ligne que le stock. */ margin?: string }) {
  const stock =
    item.stock === "IN_STOCK" ? { label: `${T.inStock}${item.quantity !== undefined ? ` · ${item.quantity}` : ""}`, fg: C.numberFg }
    : item.stock === "LOW_STOCK" ? { label: `${T.lowStock}${item.quantity !== undefined ? ` · ${item.quantity}` : ""}`, fg: C.lowFg }
    : item.stock === "OUT_OF_STOCK" ? { label: "Rupture", fg: C.outFg }
    : null;
  return (
    <div className="mt-1.5 flex flex-wrap gap-1">
      {item.overstock && <Chip bg={OVERSTOCK_BG} fg={OVERSTOCK_FG}>{OVERSTOCK_LABEL} · à proposer en priorité</Chip>}
      {item.partner && <Chip bg={PARTNER_BG} fg={PARTNER_FG}>Partenaire · {item.partner}</Chip>}
      {margin && <Chip bg="#FFF5D6" fg="#9A6400">Marge {margin}</Chip>}
      {item.challenge && <Chip bg={C.challengeBg} fg={C.challengeFg}>★ {item.challengeLabel ? (/^challenge\b/i.test(item.challengeLabel) ? item.challengeLabel : `${T.challenge} ${item.challengeLabel}`) : T.challenge}</Chip>}
      {item.shortDate && <Chip bg={C.dateBg} fg={C.dateFg}>{T.shortDate} {item.shortDate}</Chip>}
      {stock && <Chip bg={C.cell} fg={stock.fg}>{stock.label}</Chip>}
    </div>
  );
}

/**
 * Le texte de l'onglet, à hauteur fixe : ce qui dépasse (« À dire au patient » sous la posologie) se lit en faisant défiler,
 * la bannière ne grandit pas. Un repère « ▾ suite » le dit tant qu'il reste du texte plus bas.
 */
function ScrollBody({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => setMore(el.scrollHeight - el.scrollTop - el.clientHeight > 4);
    check();
    const observer = new ResizeObserver(check);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    el.addEventListener("scroll", check, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", check);
    };
  }, []);
  return (
    <div className="relative">
      <div ref={ref} data-ile-mix-l-corps="" className="mt-2 max-h-[150px] pr-1.5 text-[12px] leading-[17px]">
        <div>{children}</div>
      </div>
      {more && (
        <button
          type="button"
          onClick={() => ref.current?.scrollBy({ top: 90, behavior: "smooth" })}
          className="absolute right-3 bottom-0 left-0 flex h-7 items-end justify-center bg-gradient-to-t from-white via-white/90 to-transparent pb-0.5 text-[10.5px] font-bold"
          style={{ color: L.green }}
        >
          ▾ suite
        </button>
      )}
    </div>
  );
}

/**
 * Le stock d'un conseil, en clair : « En stock · 29 », « Stock faible · 3 », « Rupture ». Un stock ancien ou inconnu ne
 * s'affiche plus du tout (fondateur, 27 déc. 2026 : « pas besoin de sortir ça », le pharmacien au comptoir n'y peut rien ; le
 * titulaire est prévenu dans son espace) : les appels le filtrent avant.
 */
function stockLabel(item: IslandAdvice): string {
  const count = item.quantity !== undefined ? ` · ${item.quantity}` : "";
  return item.stock === "IN_STOCK" ? `${T.inStock}${count}` : item.stock === "LOW_STOCK" ? `${T.lowStock}${count}` : item.stock === "OUT_OF_STOCK" ? "Rupture" : "Stock à vérifier";
}

/** Le fond de la pastille du stock sur fond blanc. */
function stockTint(item: IslandAdvice): string {
  return item.stock === "IN_STOCK" ? "#E3F6EC" : item.stock === "LOW_STOCK" ? "#FFF1DE" : item.stock === "OUT_OF_STOCK" ? "#FFE4E0" : "#EEF2F0";
}

/** La couleur du stock sur fond blanc : vert, orange s'il est faible, rouge en rupture, gris s'il est à vérifier. */
function stockInk(item: IslandAdvice): string {
  return item.stock === "IN_STOCK" ? "#0E7A4E" : item.stock === "LOW_STOCK" ? "#B45309" : item.stock === "OUT_OF_STOCK" ? "#B42318" : "#5B6B66";
}

/** Les couleurs du stock dans la petite bannière : vert, orange s'il est faible, rouge en rupture, gris s'il est à vérifier. */
function stockColors(item: IslandAdvice): { bg: string; fg: string } {
  return item.stock === "IN_STOCK" ? { bg: "#7BE0B0", fg: "#063B26" } : item.stock === "LOW_STOCK" ? { bg: "#FFB86B", fg: "#4A2600" } : item.stock === "OUT_OF_STOCK" ? { bg: "#FF8A80", fg: "#4A0B07" } : { bg: "rgba(255,255,255,0.14)", fg: "#F2FFF9" };
}

/** Un repère de la petite bannière du haut, lisible sur le fond noir. */
function HeadChip({ bg = "rgba(255,255,255,0.14)", fg = "#F2FFF9", children }: { bg?: string; fg?: string; children: ReactNode }) {
  return <span className="inline-flex h-[18px] items-center rounded-full px-1.5 text-[10.5px] font-bold whitespace-nowrap [text-shadow:none]" style={{ background: bg, color: fg }}>{children}</span>;
}

function Chip({ bg, fg, children }: { bg: string; fg: string; children: ReactNode }) {
  return <span className="inline-flex h-5 items-center rounded-full px-2 text-[10.5px] font-bold" style={{ background: bg, color: fg }}>{children}</span>;
}

/** 3. Questions : les deux questions ; la réponse touchée dit quoi faire, et parfois un produit plus précis du stock. */
/** 2. Questions : deux questions, des réponses en pastilles ; la réponse touchée dit quoi proposer, parfois un produit plus précis. */
function Ask({ item, onPropose }: { item: IslandAdvice; /** « Proposer celui-ci » : le produit de la réponse prend la place du conseil. */ onPropose?: (product: StockPick) => void }) {
  const ask = item.sheet?.ask ?? [];
  const answers = (item.sheet?.answers ?? []).filter((answer) => !sendsToDoctor(answer));
  const [picked, setPicked] = useState<Record<number, number>>({});
  if (ask.length === 0) return <p style={{ color: L.muted, fontWeight: 400 }}>Les questions de ce conseil sont en cours de rédaction : appuyez-vous sur la fiche.</p>;
  return (
    <ol className="space-y-2.5" style={{ color: L.ink }}>
      {ask.map((question, q) => {
        const choices = answers.filter((answer) => answer.ask === q);
        // Une question sans réponse écrite ne mène nulle part : on ne la montre pas (fondateur, 6 déc. 2026).
        if (choices.length === 0) return null;
        const chosen = picked[q] !== undefined ? choices[picked[q]] : undefined;
        return (
          <li key={question} data-pitch-question="">
            <p className="flex gap-2 text-[12.5px] leading-[17px] font-semibold">
              <span className="mt-px inline-flex size-4 shrink-0 items-center justify-center rounded-full text-[9.5px] font-bold text-white" style={{ background: L.green }}>{q + 1}</span>
              {question}
            </p>
            {choices.length > 0 && (
              <div className="mt-1 ml-6 flex flex-wrap gap-1">
                {choices.map((choice, n) => (
                  <button
                    key={choice.label}
                    type="button"
                    data-pitch-answer=""
                    aria-pressed={picked[q] === n}
                    onClick={() => setPicked((current) => {
                      const next = { ...current };
                      if (next[q] === n) delete next[q];
                      else next[q] = n;
                      return next;
                    })}
                    className="h-6 rounded-full border px-2.5 text-[11.5px] font-semibold transition-colors"
                    style={picked[q] === n ? { background: L.green, borderColor: L.green, color: "#FFFFFF" } : { background: "#FFFFFF", borderColor: "#B9D8CE", color: L.ink }}
                  >
                    {choice.label}
                  </button>
                ))}
              </div>
            )}
            {chosen && (
              <div data-pitch-then="" className="isl-pop mt-1 ml-6 rounded-lg px-2.5 py-1.5 text-[12px] leading-[16px]" style={{ background: L.soft, fontWeight: 400 }}>
                <p>→ {chosen.say}</p>
                {chosen.product && (
                  <p data-pitch-product="" className="mt-1 flex flex-wrap items-center gap-x-2 font-semibold">
                    <FicheLink name={chosen.product.name} className="min-w-0 flex-1 break-words">{chosen.product.name}</FicheLink>
                    {chosen.product.price && <span className="tabular-nums" style={{ color: L.green }}>{chosen.product.price}</span>}
                    {onPropose && (
                      <button type="button" data-pitch-proposer="" onClick={() => onPropose(chosen.product!)} className="mt-0.5 basis-full rounded-md px-2 py-0.5 text-left text-[11px] font-bold text-white" style={{ background: L.green }}>
                        Proposer celui-ci
                      </button>
                    )}
                    {chosen.product.margin && <span className="rounded px-1 text-[10px] font-bold tabular-nums" style={{ background: "#FFF5D6", color: "#9A6400" }}>Marge {chosen.product.margin}</span>}
                  </p>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/**
 * 1. Fiche : posologie, conseils au patient, contre-indications, effets indésirables — ce que PharmaBoost sait ; une rubrique
 * vide renvoie à la notice. La posologie, c'est combien et combien de fois par jour (fondateur, 22 oct. 2026) : les mises en
 * garde à dire au patient (« diarrhée au-delà de 48 h : consultez ») ont leur rubrique, jamais sous « Posologie ».
 */
function Sheet({ item }: { item: IslandAdvice }) {
  const sheet = item.sheet;
  const usage = sheet?.usage ?? [];
  const effects = sheet?.sideEffects ?? [];
  const contraindications = sheet?.contraindications ?? [];
  // Compacte (fondateur, 22 oct. 2026 : « ça prend trop d'espace ») : les rubriques vides tiennent en une seule ligne.
  const unknown = [contraindications.length === 0 ? "contre-indications" : null, effects.length === 0 ? "effets indésirables" : null].filter(Boolean);
  return (
    <div className="space-y-2.5">
      <Part title="Posologie">{sheet?.description ? <p className="break-words">{sheet.description}</p> : <Missing>{POSOLOGY_MISSING}</Missing>}</Part>
      {usage.length > 0 && (
        <Part title="À dire au patient">
          <Lines lines={usage.slice(0, TELL_MAX)} />
        </Part>
      )}
      {contraindications.length > 0 && (
        <Part title="Contre-indications">
          <Lines lines={contraindications} />
        </Part>
      )}
      {effects.length > 0 && (
        <Part title="Effets indésirables">
          <p className="break-words">{effects.join(" · ")}</p>
          <p className="text-[10.5px]" style={{ color: L.muted }}>Fréquents, d&apos;après le RCP officiel (BDPM).</p>
        </Part>
      )}
      {unknown.length > 0 && <Missing>{`${unknown.join(" et ").replace(/^./, (c) => c.toUpperCase())} : non renseignés dans PharmaBoost, voir la notice.`}</Missing>}
    </div>
  );
}

const POSOLOGY_MISSING = "Non renseignée dans PharmaBoost : voir la notice.";

/**
 * 3. Aide : le pharmacien qui ne sait pas répondre au patient pose sa question sur CE conseil ; la réponse arrive dessous
 * (agent du poste → serveur → modèle). Rien du patient ne part : la question et la fiche du conseil.
 */
function Help({ item, help, light = false }: { item: IslandAdvice; help: NonNullable<MixIslandProps["help"]>; /** Dans la fiche menthe (fondateur, 29 oct. 2026) : les couleurs de la bannière, sans la phrase d'introduction. */ light?: boolean }) {
  const [draft, setDraft] = useState("");
  const name = item.sheet?.name || item.name;
  const log = help.log.filter((entry) => entry.advice === name).slice(-3);
  const ask = () => {
    const question = draft.replace(/\s+/g, " ").trim();
    if (question.length < 2) return;
    help.onAsk(question.slice(0, 400), {
      name,
      ...(item.sheet?.reasons[0] || item.reason ? { reason: item.sheet?.reasons[0] || item.reason } : {}),
      ...(item.sheet?.description ? { posology: item.sheet.description } : {}),
      ...(item.sheet?.usage.length ? { tell: item.sheet.usage.map((line) => line.text) } : {}),
    });
    setDraft("");
  };
  return (
    <div className="space-y-2" data-ile-aide="">
      {log.length === 0 && !light && <p style={{ color: C.inkSoft }}>Le patient pose une question à laquelle vous ne savez pas répondre ? Demandez à l&apos;aide, sur ce conseil.</p>}
      {log.map((entry, index) => (
        <div key={index} className="space-y-1">
          <p className="ml-6 rounded-xl rounded-br-sm px-2.5 py-1.5 text-white" style={{ background: light ? L.green : C.pick }}>{entry.question}</p>
          <p className="mr-6 rounded-xl rounded-bl-sm px-2.5 py-1.5" style={light ? { background: "#FFFFFF", color: L.ink, boxShadow: "0 0 0 1px #CFE3DA" } : { background: C.raised, color: C.raisedInk }}>
            {entry.answer || entry.error || "L'aide réfléchit…"}
          </p>
        </div>
      ))}
      <div className={light ? "flex items-center gap-2 rounded-full bg-[#F1FAF6] py-1 pr-1 pl-3 ring-1 ring-[#BFE6D4]" : "flex gap-1.5"} data-ile-sans-deploiement="">
        {light && <MessageCircle className="size-4 shrink-0" style={{ color: L.green }} aria-hidden="true" />}
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") ask();
          }}
          maxLength={400}
          placeholder={light ? "Une question du patient ?" : "Ex. : peut-on le prendre enceinte ?"}
          className={light ? "h-8 min-w-0 flex-1 bg-transparent text-[12.5px] text-[#0F2F2A] outline-none" : "h-8 min-w-0 flex-1 rounded-lg bg-white px-2.5 text-[12px] text-[#0F2F2A] outline-none"}
        />
        <button type="button" onClick={ask} className={light ? "h-8 shrink-0 rounded-full px-3 text-[12px] font-bold text-white" : "h-8 shrink-0 rounded-lg px-2.5 text-[11.5px] font-bold"} style={light ? { background: L.green } : { background: C.accent, color: "#04261A" }}>
          Demander
        </button>
      </div>
      {!light && <p className="text-[10px]" style={{ color: C.inkSoft }}>Aide du modèle : vérifiez sur la notice ou le RCP avant de conseiller.</p>}
    </div>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      {/* Les sous-titres légers de l'essai « L » (22 oct. 2026) : petites capitales espacées, gris doux ; le texte dessous, foncé. */}
      <p className="text-[10px] font-bold tracking-[0.14em] uppercase" style={{ color: L.muted }}>{title}</p>
      <div className="mt-1 space-y-1" style={{ color: L.ink, fontWeight: 400 }}>{children}</div>
    </div>
  );
}

function Lines({ lines }: { lines: CounterSheetLine[] }) {
  return (
    <ul className="space-y-0.5">
      {lines.map((line) => (
        // Droit et sans gras, comme l'essai « L » (22 oct. 2026) ; en ligne, pour passer devant le gras du fond noir.
        <li key={line.text} className="break-words" style={{ fontStyle: "normal", fontWeight: 400 }}>
          · {line.text}
          {line.detail ? <span style={{ color: L.muted }}> — {line.detail}</span> : null}
        </li>
      ))}
    </ul>
  );
}

function Missing({ children }: { children: ReactNode }) {
  return <p style={{ color: L.muted, fontWeight: 400 }}>{children}</p>;
}

/** Les couleurs de la carte ouverte (essai « L ») : encre foncée sur blanc, vert de la marque, gris doux. */
const L = { ink: "#0F2B26", green: "#0E8A7B", muted: "#5B6B66", soft: "#F3F7F5" } as const;

/** « À dire au patient » : deux phrases au plus (fondateur, 22 oct. 2026 : « trop d'info, limite à 2 phrases »). */
const TELL_MAX = 2;

/**
 * La photo studio du conseil, sur sa tuile blanche. Sans photo studio : RIEN, ici comme sur la carte ouverte et les étapes de
 * routine (fondateur, 6 déc. 2026 : « enlève cet encadré vert avec les initiales, ça fait pas beau ni pro »).
 */
function CardPhoto({ src }: { src?: string; name: string }) {
  // Grandes photos (fondateur, 29 oct. 2026, variante A) : on lit de loin, depuis le comptoir.
  if (!src) return null;
  return (
    <span className="inline-flex size-[36px] shrink-0 items-center justify-center overflow-hidden rounded-[10px] bg-white">
      {/* eslint-disable-next-line @next/next/no-img-element -- image locale de l'agent ou du site, déjà dimensionnée */}
      <img data-ile-mix-photo="" src={src} alt="" width={34} height={34} draggable={false} className="size-full object-contain p-0.5" />
    </span>
  );
}

/** Les initiales d'un produit : « FORMAG MAGNESIUM… » → « FM », « Hydratis » → « HY ». */
export function monogramOf(name: string): string {
  const words = name.replace(/[^\p{L}\s]/gu, " ").split(/\s+/).filter((word) => word.length > 1);
  if (words.length === 0) return "+";
  return (words.length > 1 ? `${words[0][0]}${words[1][0]}` : words[0].slice(0, 2)).toUpperCase();
}

/** Un produit du stock que le pharmacien met à la place du conseil (autre choix, ou produit d'une réponse). */
type StockPick = { name: string; price?: string; stock?: string; quantity?: number };

/** Une contre-indication qui apprend quelque chose : « allergie à l'un des composants » vaut pour tout produit, on ne l'affiche pas. */
export function cautionOf(sheet: IslandAdvice["sheet"]): string | null {
  const line = (sheet?.contraindications ?? []).find((entry) => !/^(?:allergie|hypersensibilit[eé])\b.{0,40}\b(?:composants?|substances?|excipients?)\b/i.test(entry.text.trim()));
  return line?.text ?? null;
}

/**
 * « Pourquoi ce conseil ? » (fondateur, 27 déc. 2026 : « si le pharmacien a un doute, il clique dessus, il dit ah oui, c'est
 * vrai ») : fermé d'office, il dit en clair la raison du conseil pour ce traitement, puis pourquoi CE produit — challenge,
 * date courte, surstock, stock. Jamais la marge ni un montant au comptoir.
 */
function Why({ item, count }: { item: IslandAdvice; /** Le nombre de produits proposés pour ce besoin. */ count: number }) {
  const [open, setOpen] = useState(false);
  const clinical = (item.sheet?.reasons ?? []).filter((reason) => !/n'est pas renseignée/.test(reason)).slice(0, 2);
  const product: string[] = [];
  if (item.challenge) product.push(item.challengeLabel ? `Challenge laboratoire en cours : ${item.challengeLabel}.` : "Challenge laboratoire en cours sur ce produit.");
  if (item.shortDate) product.push(`Date courte (${item.shortDate}) : à écouler en priorité.`);
  if (item.overstock) product.push("Surstock dans votre pharmacie : à proposer en priorité.");
  if (item.stock === "IN_STOCK" || item.stock === "LOW_STOCK") product.push(item.quantity !== undefined ? `En stock chez vous : ${item.quantity} boîte${item.quantity > 1 ? "s" : ""}.` : "En stock chez vous.");
  if (count > 1) product.push(`Choisi parmi ${count} produits en stock pour le même besoin ; les autres juste au-dessus.`);
  if (clinical.length === 0 && product.length === 0) return null;
  return (
    <div data-ile-mix-pourquoi="">
      <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1 text-left text-[11.5px] font-bold hover:bg-[#F6F9F8]" style={{ background: L.soft, color: L.ink }}>
        <span className="inline-flex size-4 shrink-0 items-center justify-center rounded-full text-[10px] font-extrabold text-white" style={{ background: L.green }}>?</span>
        <span className="flex-1">Pourquoi ce conseil ?</span>
        {open ? <ChevronUp className="size-3.5" aria-hidden="true" /> : <ChevronDown className="size-3.5" aria-hidden="true" />}
      </button>
      {open && (
        <div className="mt-1 space-y-1.5 px-1 text-[11.5px] leading-[15px]">
          {clinical.length > 0 && (
            <div>
              <p className="text-[9.5px] font-bold tracking-[0.12em] uppercase" style={{ color: L.green }}>Pour ce traitement</p>
              {clinical.map((reason) => <p key={reason}>{reason}</p>)}
            </div>
          )}
          {product.length > 0 && (
            <div>
              <p className="text-[9.5px] font-bold tracking-[0.12em] uppercase" style={{ color: L.green }}>Pourquoi ce produit</p>
              {product.map((reason) => <p key={reason}>· {reason}</p>)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Le conseil ouvert (fondateur, 6 déc. 2026 : « le moins gros possible… trop d'infos, on comprend rien ») : à la place de la
 * liste, dans cet ordre et rien d'autre — pour quel médicament, le produit, prix et stock ; comment le prendre ; la précaution
 * qui compte ; les questions QUI MÈNENT QUELQUE PART (une réponse propose un autre produit ou une autre conduite) ; l'autre
 * choix en stock. Une question sans réponse écrite ne s'affiche pas.
 */
function AdviceIsland({ item, width, sold, onClose, onCancelSold, alternatives, help }: { item: IslandAdvice; width: number; sold: boolean; onClose?: () => void; onCancelSold: () => void; alternatives: { item: IslandAdvice; go: () => void }[]; help?: MixIslandProps["help"] }) {
  const take = (item.sheet?.usage ?? []).slice(0, TELL_MAX).map((line) => line.text);
  const caution = cautionOf(item.sheet);
  const answers = (item.sheet?.answers ?? []).filter((answer) => !sendsToDoctor(answer));
  const useful = (item.sheet?.ask ?? []).some((_, q) => answers.some((answer) => answer.ask === q));
  // « Autre choix en stock » (fondateur, 6 déc. 2026 : « quand on clique dessus, il faut qu'il se passe quelque chose ») : un clic
  // le met à la place du produit conseillé — nom, prix, stock — et le produit conseillé passe en « autre choix ». Un second clic
  // revient. Sa prise et ses précautions ne sont pas celles du produit conseillé : on renvoie à sa notice.
  // Une réponse du patient peut aussi proposer un produit : « Proposer celui-ci » le met à la place, de la même façon (6 déc. 2026).
  const [pick, setPick] = useState<StockPick | null>(null);
  const allOthers = item.sheet?.alternatives ?? [];
  const shown: Pick<IslandAdvice, "name" | "price" | "stock" | "quantity" | "image"> = pick ? { name: pick.name, price: pick.price, stock: (pick.stock as IslandAdvice["stock"]) ?? "UNKNOWN", quantity: pick.quantity } : item;
  const others: { product: StockPick; back?: boolean }[] = pick
    ? [{ product: { name: item.name, price: item.price && item.stock !== "UNKNOWN" ? item.price : undefined }, back: true }, ...allOthers.filter((other) => other.name !== pick.name).map((product) => ({ product }))]
    : allOthers.map((product) => ({ product }));
  const section = "text-[9.5px] font-bold tracking-[0.12em] uppercase";
  // Les 3 choix EN HAUT, l'un sous l'autre (Donna, 23 déc. 2026 : « qu'on puisse réellement voir les 3 choix différents, là
  // c'est relégué tout en bas ») : le conseil puis les autres produits du stock pour le même besoin ; un clic choisit.
  const mainChoice: StockPick = { name: item.name, price: item.price && item.stock !== "UNKNOWN" ? item.price : undefined, stock: item.stock, quantity: item.quantity };
  const choices: StockPick[] = allOthers.length > 0 ? [mainChoice, ...allOthers].slice(0, 3) : [];
  if (pick && choices.length > 0 && !choices.some((choice) => choice.name === pick.name)) choices.push(pick);
  const chooser = choices.length > 1;
  const chosen = pick ? Math.max(0, choices.findIndex((choice) => choice.name === pick.name)) : 0;
  return (
    // « crd-light » : blanc et arrondi dès la première image — sur le poste, la fenêtre montrait un rond noir le temps
    // que la fiche s'affiche (vidéo du 29 oct. 2026).
    <IslandShell width={width} tone="accent" className="crd-light" contentKey={`conseil-${item.name}`} label={`Conseil : ${item.name}`}>
      <div data-ile-conseil="" className="relative overflow-hidden rounded-[22px] crd-frame bg-[#EFF3F1]">
        <div className="pointer-events-none absolute inset-0 isolate" aria-hidden="true">
          <HelixBackdrop position="contained" framing="app" lazy className="[&_canvas]:scale-[1.6]" />
        </div>
        <div className="crd-pad relative p-2">
          <div data-ile-mix-carte="" className="space-y-2 rounded-[18px] bg-white p-2.5 text-left shadow-[0_12px_32px_-18px_rgba(15,43,38,0.55)]" style={{ color: L.ink }}>
            <div className="flex items-start gap-2">
              {shown.image ? (
                <span className="inline-flex size-[40px] shrink-0 items-center justify-center rounded-[10px] bg-white ring-1 ring-[#E3EBE8]">
                  {/* eslint-disable-next-line @next/next/no-img-element -- photo studio locale */}
                  <img src={shown.image} alt="" width={36} height={36} className="size-full object-contain p-0.5" />
                </span>
              ) : null}
              <div className="min-w-0 flex-1">
                {item.drug && <p className="text-[9.5px] leading-[13px] font-bold tracking-[0.12em] break-words uppercase" style={{ color: L.green }}>pour <FicheLink name={item.drug}>{item.drug}</FicheLink></p>}
                {chooser ? (
                  <p data-ile-mix-choix-titre="" className="mt-0.5 text-[13px] leading-[17px] font-bold">{choices.length} choix{item.stock !== "UNKNOWN" ? " en stock" : ""}</p>
                ) : (
                <>
                {/* Le titre ouvre la fiche VIDAL complète (fondateur, 6 déc. 2026 : « quand tu cliques sur le titre du médicament »). */}
                <p data-ile-mix-nom="" className="text-[13.5px] leading-[17px] font-bold break-words">
                  <FicheLink name={shown.name}>{shown.name}</FicheLink>
                </p>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-semibold">
                  {shown.price && shown.stock !== "UNKNOWN" && <span className="text-[13px] font-bold tabular-nums" style={{ color: L.green }}>{shown.price}</span>}
                  {shown.stock !== "UNKNOWN" && (
                    <span className="inline-flex items-center gap-1 rounded-full px-1.5" style={{ color: stockInk(shown as IslandAdvice), background: stockTint(shown as IslandAdvice) }}>
                      <span className="size-1.5 rounded-full" style={{ background: stockInk(shown as IslandAdvice) }} />
                      {stockLabel(shown as IslandAdvice)}
                    </span>
                  )}
                </p>
                </>
                )}
                {pick && !chooser && <p className="mt-0.5 text-[10.5px] leading-[13px]" style={{ color: L.muted }}>Autre choix, même besoin. Prise : voir sa fiche.</p>}
                {/* Vérifié par VIDAL, sinon rien (6 déc. 2026). */}
                {!pick && !chooser && item.sheet?.noInteraction && <p data-ile-mix-sans-interaction="" className="mt-1 inline-block rounded-full px-1.5 py-px text-[10.5px] font-semibold" style={{ background: "#E3F6EC", color: "#0B7A55" }}>✓ Sans interaction avec {item.sheet.noInteraction}</p>}
                {!pick && !chooser && item.sheet?.forTreatment && <p data-ile-mix-quantite="" className="mt-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold" style={{ background: L.soft }}>{item.sheet.forTreatment}</p>}
              </div>
              {onClose && (
                <button type="button" onClick={onClose} aria-label="Revenir aux conseils" className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-[#0F2F2A]/8 text-[#0F2F2A] hover:bg-[#0F2F2A]/15">
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
            {chooser && (
              <div data-ile-mix-choix="" role="radiogroup" aria-label="Choix en stock" className="space-y-1">
                {choices.map((choice, position) => {
                  const active = position === chosen;
                  const stockOf = (position === 0 ? item : { ...choice, stock: choice.stock ?? "UNKNOWN" }) as IslandAdvice;
                  return (
                    <button
                      key={choice.name}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      data-ile-mix-choix-produit=""
                      onClick={() => setPick(position === 0 ? null : choice)}
                      className="flex w-full items-center gap-2 rounded-[10px] border px-2 py-1.5 text-left transition-colors"
                      style={{ borderColor: active ? L.green : "#E3EBE8", background: active ? "#EEF8F3" : "#FFFFFF", boxShadow: active ? `inset 0 0 0 1px ${L.green}` : undefined }}
                    >
                      <span className="inline-flex size-[22px] shrink-0 items-center justify-center rounded-full text-[11px] font-bold" style={active ? { background: L.green, color: "#FFFFFF" } : { background: "#EEF2F0", color: L.muted }}>
                        {active ? <Check className="size-3" strokeWidth={3} aria-hidden="true" /> : position + 1}
                      </span>
                      {position === 0 && item.image ? (
                        // eslint-disable-next-line @next/next/no-img-element -- photo studio locale
                        <img src={item.image} alt="" width={26} height={26} className="size-[26px] shrink-0 object-contain" />
                      ) : null}
                      <span className="min-w-0 flex-1">
                        <span className="block text-[11.5px] leading-[14px] font-bold break-words">{choice.name}</span>
                        <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[10.5px] font-semibold">
                          {choice.price && <span className="tabular-nums" style={{ color: L.green }}>{choice.price}</span>}
                          {stockOf.stock !== "UNKNOWN" && (
                            <span className="inline-flex items-center gap-1 rounded-full px-1.5" style={{ color: stockInk(stockOf), background: stockTint(stockOf) }}>
                              <span className="size-1.5 rounded-full" style={{ background: stockInk(stockOf) }} />
                              {stockLabel(stockOf)}
                            </span>
                          )}
                        </span>
                      </span>
                    </button>
                  );
                })}
                {pick && <p className="text-[10.5px] leading-[13px]" style={{ color: L.muted }}>Autre choix, même besoin. Prise : voir sa fiche.</p>}
                {!pick && item.sheet?.noInteraction && <p data-ile-mix-sans-interaction="" className="inline-block rounded-full px-1.5 py-px text-[10.5px] font-semibold" style={{ background: "#E3F6EC", color: "#0B7A55" }}>✓ Sans interaction avec {item.sheet.noInteraction}</p>}
                {!pick && item.sheet?.forTreatment && <p data-ile-mix-quantite="" className="rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold" style={{ background: L.soft }}>{item.sheet.forTreatment}</p>}
              </div>
            )}
            {!pick && <Why item={item} count={chooser ? choices.length : 1} />}
            {sold && (
              <p data-ile-mix-vendu="" className="flex items-center gap-2 rounded-lg px-2 py-1 text-[11.5px] font-bold" style={{ background: L.soft }}>
                <Check className="size-3.5" strokeWidth={3} style={{ color: L.green }} aria-hidden="true" />
                <span className="flex-1">Vendu</span>
                <button type="button" onClick={onCancelSold} className="text-[10.5px] font-semibold underline-offset-2 hover:underline" style={{ color: L.muted }}>Annuler</button>
              </p>
            )}
            {!pick && take.length > 0 && (
              <div data-ile-mix-prise="">
                <p className={section} style={{ color: L.green }}>Comment le prendre</p>
                <div className="text-[12px] leading-[16px]">{take.map((line) => <p key={line}>{line}</p>)}</div>
              </div>
            )}
            {!pick && caution && (
              <p data-ile-mix-ci="" className="rounded-lg px-2 py-1 text-[11.5px] leading-[15px] font-semibold" style={{ background: "#FEF3F2", color: "#B42318" }}>
                ⚠ {caution}
              </p>
            )}
            {!pick && useful && (
              <div data-ile-mix-questions="">
                <p className={`${section} mb-1`} style={{ color: L.green }}>Demandez au patient</p>
                <Ask key={item.name} item={item} onPropose={(product) => setPick(product)} />
              </div>
            )}
            {((!chooser && others.length > 0) || alternatives.length > 0) && (
              <div data-ile-mix-alternative="">
                <p className={section} style={{ color: L.muted }}>{pick && !chooser ? "Les autres choix" : "Autre choix en stock"}</p>
                <div className="mt-1 space-y-1">
                  {!chooser && others.map(({ product: other, back }) => (
                    <button key={other.name} type="button" data-ile-mix-autre="" onClick={() => setPick(back ? null : other)} className="flex w-full items-center gap-2 rounded-lg border px-2 py-1 text-left hover:bg-[#F6F9F8]" style={{ borderColor: "#E3EBE8" }}>
                      <span className="min-w-0 flex-1 break-words text-[11.5px] font-semibold">
                        {back && <span className="block text-[9.5px] font-bold tracking-[0.08em] uppercase" style={{ color: L.green }}>Revenir au conseil</span>}
                        {other.name}
                      </span>
                      {other.price && <span className="shrink-0 text-[11.5px] font-bold tabular-nums" style={{ color: L.green }}>{other.price}</span>}
                      <ChevronRight className="size-3.5 shrink-0" style={{ color: L.muted }} aria-hidden="true" />
                    </button>
                  ))}
                  {alternatives.map(({ item: other, go }) => (
                    <button key={other.name} type="button" onClick={go} className="flex w-full items-center gap-2 rounded-lg border px-2 py-1 text-left hover:bg-[#F6F9F8]" style={{ borderColor: "#E3EBE8" }}>
                      <span className="min-w-0 flex-1 break-words text-[11.5px] font-semibold">{other.name}</span>
                      {other.price && other.stock !== "UNKNOWN" && <span className="shrink-0 text-[11.5px] font-bold tabular-nums" style={{ color: L.green }}>{other.price}</span>}
                      <ChevronRight className="size-3.5 shrink-0" style={{ color: L.muted }} aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </div>
            )}
            {/* L'Aide en une seule ligne, toujours là au bas de la fiche (fondateur, 29 oct. 2026, proposition D). */}
            {help && (
              <div className="border-t border-[#E3EBE8] pt-2">
                <Help item={item} help={help} light />
              </div>
            )}
          </div>
        </div>
      </div>
    </IslandShell>
  );
}

const CARDS_CSS = `
.crd-blink{animation:crd-blink 1.6s ease-in-out infinite}
@keyframes crd-blink{0%,100%{opacity:1;transform:none}50%{opacity:.55;transform:translateY(-1px)}}
.crd-in{animation:crd-in .4s cubic-bezier(.2,.9,.3,1) both}
@keyframes crd-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.crd-in,.crd-blink{animation:none}}
`;
