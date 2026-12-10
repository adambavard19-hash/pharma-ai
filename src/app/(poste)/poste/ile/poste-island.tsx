"use client";

import { readOverstockLabel } from "@/core/overstock/campaign";
import { rankText } from "@/core/poste/counter-score";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type ComponentProps, type CSSProperties } from "react";
import { ArrowRight } from "lucide-react";
import { BANNER } from "../../../../../agent/src/banner-design";
import type { HostEntry } from "../../../../../agent/src/notice-center";
import { BURST_PIECES, CounterIsland, type IslandAdvice } from "@/components/island/counter-island";
import { STAGE_WIDTH } from "@/core/island/banner-flow";
import { IslandShell, ISLAND_CSS } from "@/components/island/island-shell";
import { IslandQuestions } from "@/components/island/island-questions";
import { MixIsland, type HelpExchange, type ReduceStyle } from "@/components/island/mix-island";
import { FicheSource, ficheFromUrl, type FicheLoader, type FicheResult } from "@/components/island/vidal-fiche";
import { VidalAnswerIsland, type VidalAnswerState } from "@/components/island/vidal-answer";
import { Robot } from "@/components/robot";
import {
  adviceLink,
  canReloadNow,
  answerWord,
  emailWord,
  bilanQrWord,
  finishWord,
  removeBoxWord,
  askWord,
  helpWord,
  ficheWord,
  vidalQuestionWord,
  type HelpAdvice,
  servedWord,
  shouldAskServed,
  splitBoxWord,
  INITIAL_POSTE,
  parseCommand,
  posteReducer,
  questionWord,
  readResume,
  resumeSnapshot,
  regionRects,
  sameRegion,
  SCAN_TIMEOUT_MS,
  stageDelay,
  type HostCommand,
  type IslandSide,
  type PosteView,
  type RegionRect,
} from "@/core/poste/island-bridge";
import { AURORE_CSS } from "@/components/island/island-aurore";
import { ESSAI_LENGTH_MS, ESSAI_SEQUENCE, isEssaiSale, QUESTION_SEQUENCE, QUESTION_TEXT } from "@/core/poste/island-fixtures";
import { readCounterSheet } from "../../../../../agent/src/counter-sheet";

/**
 * L'île du poste de caisse : la bannière validée (`CounterIsland`, les mêmes composants que l'aperçu), pilotée par
 * l'agent Windows au travers de WebView2. Elle reçoit les commandes de la bannière, renvoie les mêmes mots, et dit à la
 * fenêtre Windows quelle forme elle occupe (pour que le reste de l'écran laisse passer les clics).
 *
 * Trois façons d'être branchée :
 *  - dans WebView2 (le poste) : `window.chrome.webview` ;
 *  - dans un cadre (l'aperçu de développement `/robot-apercu/poste`) : messages avec la page parente, même origine ;
 *  - seule dans un navigateur : rien n'arrive, sauf `?essai=1` qui joue une vente d'exemple.
 */

type Outgoing = { type: "ready" } | { type: "word"; word: string } | { type: "region"; rects: RegionRect[] } | { type: "keyboard"; on: boolean } | { type: "drag" } | { type: "dragEnd" };

type WebViewBridge = { postMessage: (message: unknown) => void; addEventListener: (type: "message", listener: (event: { data: unknown }) => void) => void; removeEventListener: (type: "message", listener: (event: { data: unknown }) => void) => void };

const C = BANNER.colors;
const T = BANNER.text;
/** La largeur de l'île pendant le bonjour : assez pour trois lignes lisibles, sans masquer le logiciel de gestion. */
const GREETING_WIDTH = 420;
/** L'île repliée : le robot et « N conseils suggérés », rien d'autre. */
const FOLDED_WIDTH = 370;
/** L'île repliée debout, contre le bord gauche ou droit de l'écran : le robot, le nombre et le bouton, l'un sous l'autre. */
const SIDE_FOLDED_WIDTH = 132;
/** Où l'île se range dans la fenêtre Windows (600 × 760), selon la place choisie au poste : collée au bord de l'écran. */
const ROOT_LAYOUT: Record<IslandSide, string> = {
  haut: "w-full flex-col items-center pt-[5px]",
  // En bas, l'île touche le bas de l'écran et ce qui s'y ajoute (questions, « autre client ? ») se pose au-dessus.
  bas: "h-dvh w-full flex-col-reverse items-center pb-[5px]",
  gauche: "h-dvh w-full flex-col items-start justify-center pl-[5px]",
  droite: "h-dvh w-full flex-col items-end justify-center pr-[5px]",
};


const noSubscribe = () => () => {};


/** Le temps laissé au pharmacien pour donner l'e-mail du bilan après la validation dans LGPI. */
const VALIDATED_EMAIL_MS = 12_000;
/** Au-delà, une fin de vente sans réponse du serveur rend la bannière des conseils. */
const FINISH_WAIT_MS = 10_000;

/** Après le choix, la confirmation reste ce temps-là avant que l'île revienne au repos. */
const SERVED_THANKS_MS = 1_800;

/** La souris sortie de l'île, elle se replie après ce délai (un aller-retour rapide ne la fait pas clignoter). */
const FOLD_DELAY_MS = 600;

/** « 3 conseils suggérés », « 1 conseil suggéré », « Aucun conseil ». */
export function foldedLabel(count: number): string {
  if (count <= 0) return "Aucun conseil";
  return count === 1 ? "1 conseil suggéré" : `${count} conseils suggérés`;
}

/** « 1 vendu », « 2 vendus ». */
export function soldLabel(count: number): string {
  // Bipé, pas encore vendu : un conseil ne compte vendu qu'à la validation de la vente (fondateur, 21 oct. 2026).
  return count > 1 ? `${count} bipés` : "1 bipé";
}

/** « 2026-03-31 » → « 31/03/2026 ». */
export function frenchDay(iso: string): string {
  const [year, month, day] = iso.split("-");
  return `${day}/${month}/${year}`;
}

/** « Bonjour Léa, comment vas-tu ? … » → le titre doré « Bonjour Léa ! » et le reste en dessous (« Comment vas-tu ? … »). */
/** Le message « Bonjour » du robot au démarrage du poste : retiré (fondateur, 29 oct. 2026), gardé ici pour le remettre. */
const SHOW_GREETING = false as boolean;

export function greetingParts(text: string): { title: string; body: string } {
  const match = /^((?:Bonjour|Bravo)[^,!?]*)[,!]\s*(.*)$/s.exec(text.trim());
  if (!match) return { title: text.trim(), body: "" };
  const body = match[2].trim();
  return { title: `${match[1].trim()} !`, body: body ? body.charAt(0).toUpperCase() + body.slice(1) : "" };
}

function webview(): WebViewBridge | null {
  const chrome = (window as unknown as { chrome?: { webview?: WebViewBridge } }).chrome;
  return chrome?.webview ?? null;
}

/** Le canal avec l'agent (ou avec l'aperçu) : recevoir ses commandes, lui envoyer nos messages. */
function useBridge(onCommand: (command: HostCommand) => void): { send: (message: Outgoing) => void } {
  const handler = useRef(onCommand);
  useEffect(() => {
    handler.current = onCommand;
  });
  const sendRef = useRef<(message: Outgoing) => void>(() => {});

  useEffect(() => {
    const wv = webview();
    const receive = (raw: unknown) => {
      const command = parseCommand(raw);
      if (command) handler.current(command);
    };
    if (wv) {
      const listener = (event: { data: unknown }) => receive(event.data);
      wv.addEventListener("message", listener);
      sendRef.current = (message) => wv.postMessage(message);
      sendRef.current({ type: "ready" });
      return () => wv.removeEventListener("message", listener);
    }
    // Dans un cadre, la page qui l'entoure pilote la bannière (démo au comptoir) ; la vente d'exemple (`?essai`) joue seule.
    if (window.parent !== window && !new URLSearchParams(window.location.search).has("essai")) {
      const listener = (event: MessageEvent) => {
        if (event.origin !== window.location.origin) return;
        const data = event.data as { pbIsland?: unknown } | null;
        if (data && "pbIsland" in data) receive(data.pbIsland);
      };
      window.addEventListener("message", listener);
      sendRef.current = (message) => window.parent.postMessage({ pbIslandOut: message }, window.location.origin);
      sendRef.current({ type: "ready" });
      return () => window.removeEventListener("message", listener);
    }
    // Seule dans un navigateur : la vente d'exemple, en boucle, si on la demande.
    // `?essai=demande` : la bannière au repos, pour essayer « Demander un conseil » sans vente d'exemple qui passe par-dessus.
    // `?essai=question` : l'exemple de la question écrite, joué par la bannière elle-même (voir plus bas).
    if (!new URLSearchParams(window.location.search).has("essai") || ["demande", "question"].includes(new URLSearchParams(window.location.search).get("essai") ?? "")) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const play = () => {
      for (const step of ESSAI_SEQUENCE) timers.push(setTimeout(() => receive(step.command), step.at));
      timers.push(setTimeout(play, ESSAI_LENGTH_MS));
    };
    play();
    return () => timers.forEach(clearTimeout);
  }, []);

  return { send: useCallback((message: Outgoing) => sendRef.current(message), []) };
}

/**
 * Les conseils de la vente, tels que l'île les dessine. Chaque carte mène à la page PharmaBoost de la vente, ouverte sur
 * ce conseil (agent/src/sale-link.ts) : un lien relatif, donc toujours vers le serveur qui sert cette page. Au poste,
 * l'hôte Windows l'envoie au navigateur par défaut du PC ; ailleurs, c'est un lien normal (nouvel onglet).
 */
/** « Surstock » arrive dans le libellé du challenge (core/overstock/campaign.ts) : relu ici, il a sa propre pastille. */
function challengeOf(raw: string): Pick<IslandAdvice, "overstock" | "challenge" | "challengeLabel"> {
  const { overstock, challenge } = readOverstockLabel(raw);
  return { overstock, challenge: Boolean(challenge), challengeLabel: challenge ?? undefined };
}

const toAdvice = (entry: HostEntry): IslandAdvice[] =>
  entry.items.map((item) => ({
    name: item.name,
    price: item.price || undefined,
    margin: item.margin || undefined,
    drug: item.drug || undefined,
    reason: item.reason || undefined,
    ...challengeOf(item.challenge),
    shortDate: item.shortDate || undefined,
    stock: item.availability as IslandAdvice["stock"],
    quantity: item.quantity !== "" && Number.isFinite(Number(item.quantity)) ? Number(item.quantity) : undefined,
    image: item.image || undefined,
    href: isEssaiSale(entry.id) ? undefined : adviceLink(entry.id, item),
    // La carte déployée : relue une dernière fois (forme, bornes) — une commande d'une autre version ne casse pas l'île.
    sheet: readCounterSheet(item.sheet) ?? undefined,
  }));

/** Ce qu'on peut saisir pour déplacer l'île : tout, sauf les boutons, les champs, les liens et les listes qui défilent. */
function isDragHandle(target: EventTarget | null): boolean {
  // Une carte de conseil se déploie d'un appui : jamais une prise (elle est aussi dans la liste qui défile).
  return target instanceof Element && !target.closest("button, input, textarea, a, select, .isl-scroll, [data-advice-card]");
}

/** La version de cette page, fixée au build (publication) ; absente en développement. */
const PAGE_RELEASE = process.env.NEXT_PUBLIC_PB_RELEASE || null;
/** Toutes les 2 minutes, la bannière regarde si une nouvelle version est en ligne. */
const RELEASE_CHECK_MS = 2 * 60 * 1000;
/** La vente à l'écran, gardée le temps d'un rechargement sur une nouvelle version. */
const RESUME_KEY = "pb-ile-reprise";

export function PosteIsland() {
  const [view, dispatch] = useReducer(posteReducer, INITIAL_POSTE);
  // Les questions à l'« Aide » et leurs réponses, pour la vente à l'écran (la réponse arrive de l'agent : commande « help »).
  const [helpLog, setHelpLog] = useState<{ sale: string; log: HelpExchange[] }>({ sale: "", log: [] });
  // Le bilan par QR code de la vente à l'écran (fondateur, 5 nov. 2026) : demandé à l'agent, rendu par lui (op « bilan »).
  const [bilanQr, setBilanQr] = useState<{ sale: string; loading: boolean; url: string; error?: string } | null>(null);
  const receiveHelp = useCallback((sale: string, question: string, answer: string, error?: string) => {
    setHelpLog((current) => {
      if (current.sale !== sale) return current;
      const at = current.log.findLastIndex((entry) => entry.question === question && !entry.answer && !entry.error);
      if (at < 0) return current;
      const log = current.log.slice();
      log[at] = { ...log[at], answer, ...(error ? { error } : {}) };
      return { sale, log };
    });
  }, []);
  // Les fiches VIDAL demandées à l'agent (mot FICHE), en attente de sa réponse (commande « fiche »), par nom de produit.
  const fichesWaiting = useRef(new Map<string, ((result: FicheResult) => void)[]>());
  const receiveFiche = useCallback((name: string, result: FicheResult) => {
    const waiting = fichesWaiting.current.get(name) ?? [];
    fichesWaiting.current.delete(name);
    for (const resolve of waiting) resolve(result);
  }, []);
  // La question libre au repos (fondateur, 7 déc. 2026) : la réponse VIDAL attendue de l'agent (commande « vidal »).
  const [vidalQ, setVidalQ] = useState<VidalAnswerState | null>(null);
  type VidalReply = { kind: "vidal" | "conseils"; answer?: string; sources?: string[]; error?: string };
  const questionsWaiting = useRef(new Map<string, (reply: VidalReply) => void>());
  const { send } = useBridge(
    useCallback(
      (command: HostCommand) => {
        // Une boîte bipée pendant la réponse VIDAL : la vente passe devant (le conseil bipé y est Vendu).
        if (command.op === "scan") setVidalQ(null);
        if (command.op === "vidal") {
          const resolve = questionsWaiting.current.get(command.question);
          questionsWaiting.current.delete(command.question);
          resolve?.({ kind: command.kind, answer: command.answer, sources: command.sources, error: command.error });
        } else if (command.op === "fiche") receiveFiche(command.name, command.fiche ? { ok: true, fiche: command.fiche } : { ok: false, error: command.error ?? "Fiche indisponible." });
        else if (command.op === "help") receiveHelp(command.id, command.question, command.answer, command.error);
        else if (command.op === "bilan") setBilanQr((current) => (current && current.sale === command.id ? { sale: command.id, loading: false, url: command.url, error: command.error } : current));
        else dispatch({ type: "host", command, now: Date.now() });
      },
      [receiveHelp, receiveFiche],
    ),
  );
  // Une demande du comptoir (`demande-…`) n'est pas une vente : aucun Vendu, e-mail ni « Terminer » ne part vers l'agent pour elle.
  const word = useCallback((text: string | null) => { if (text && !/^(?!AIDE )\S+ demande-/.test(text)) send({ type: "word", word: text }); }, [send]);
  const { island, entry } = view;
  // La fiche VIDAL d'un produit cliqué (fondateur, 7 déc. 2026) : demandée à l'agent, qui la lit au serveur avec sa clé.
  // Vente d'exemple (`?essai`) : lue par le serveur de développement. Sans réponse en 20 s, la bannière le dit.
  const saleId = entry?.id ?? null;
  const ficheLoader = useMemo<FicheLoader>(() => {
    if (typeof window !== "undefined" && new URLSearchParams(window.location.search).has("essai")) return ficheFromUrl((name) => `/api/poste/fiche-vidal-essai?q=${encodeURIComponent(name)}`);
    return (raw) =>
      new Promise<FicheResult>((resolve) => {
        const name = raw.replace(/\s+/g, " ").trim().slice(0, 160);
        const text = ficheWord(saleId ?? "repos", name);
        if (!text) return resolve({ ok: false, error: "Fiche indisponible." });
        const timer = setTimeout(() => receiveFiche(name, { ok: false, error: "VIDAL ne répond pas pour l'instant." }), 20_000);
        const list = fichesWaiting.current.get(name) ?? [];
        list.push((result) => {
          clearTimeout(timer);
          resolve(result);
        });
        fichesWaiting.current.set(name, list);
        send({ type: "word", word: text });
      });
  }, [receiveFiche, send, saleId]);

  // « Qui a servi ce patient ? » (fondateur, 19 oct. 2026) : à la fin d'une vente avec au moins un conseil vendu, l'île demande
  // qui a servi — la personne du comptoir est choisie d'avance et gardée sans geste ; un collègue d'un clic. Personne ne change
  // d'espace. Tant que la question est là, l'île ne revient pas au repos et la page ne se recharge pas.
  const [served, setServed] = useState<{ id: string; chosen: string | null; done: boolean } | null>(null);
  const askServed = shouldAskServed(view);
  const servedRef = useRef(false);
  useEffect(() => {
    servedRef.current = askServed && !(served?.id === entry?.id && served?.done);
  }, [askServed, served, entry?.id]);

  // La bannière du poste est une page chargée une fois, au démarrage de PharmaBoost Connect : sans cela, elle gardait
  // l'ancienne version jusqu'au redémarrage du poste (13 oct. 2026). Une nouvelle version en ligne la recharge, au repos
  // comme pendant une vente restée ouverte (19 oct. 2026) : la vente à l'écran est gardée et revient aussitôt rechargée.
  // La fenêtre Windows ne reçoit rien hors des capsules : une capsule qui grandit sous une souris immobile n'envoie aucun
  // mouvement, et l'île se repliait alors sous le curseur (POSTE de Docteur Nicolas, 19 oct. 2026).
  const lastPointer = useRef<{ x: number; y: number } | null>(null);
  const newRelease = useRef(false);
  const viewRef = useRef(view);
  useEffect(() => {
    viewRef.current = view;
  }, [view]);
  useEffect(() => {
    let saved: PosteView | null = null;
    try {
      saved = readResume(window.sessionStorage.getItem(RESUME_KEY), Date.now());
      window.sessionStorage.removeItem(RESUME_KEY);
    } catch {
      // Stockage indisponible : la bannière repart au repos, l'agent renverra la prochaine vente.
    }
    if (saved) dispatch({ type: "restore", view: saved });
  }, []);
  useEffect(() => {
    if (!PAGE_RELEASE) return;
    const check = async () => {
      try {
        const response = await fetch("/api/sante", { cache: "no-store" });
        const body = (await response.json()) as { version?: string | null };
        if (body.version && body.version !== PAGE_RELEASE) newRelease.current = true;
      } catch {
        // Réseau coupé : on réessaiera au prochain tour.
      }
    };
    const id = setInterval(check, RELEASE_CHECK_MS);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    const id = setInterval(() => {
      const current = viewRef.current;
      if (!newRelease.current || servedRef.current || !canReloadNow(current, lastPointer.current !== null)) return;
      try {
        if (current.island.stage !== "idle" || current.entry) window.sessionStorage.setItem(RESUME_KEY, resumeSnapshot(current, Date.now()));
      } catch {
        // Stockage indisponible : on recharge quand même, la version à jour compte plus que la vente à l'écran.
      }
      window.location.reload();
    }, 5000);
    return () => clearInterval(id);
  }, []);

  // Le temps qui passe : scan → analyse, lignes cochées, pause « N conseils », fin de « Rien à ajouter » et de « Vente terminée ».
  // La fin demandée au serveur (voir finishNow plus bas).
  const [finishing, setFinishing] = useState<string | null>(null);
  const holdDone = island.stage === "done" && askServed && !(served?.id === entry?.id && served?.done);
  useEffect(() => {
    // La question « Qui a servi ? » tient l'écran de fin : il revient au repos après la réponse (voir plus bas).
    if (holdDone || (finishing && island.stage === "emailSent")) return;
    const delay = stageDelay(island.stage, Boolean(entry));
    if (delay === null) return;
    const id = setTimeout(() => {
      if (island.stage === "scan" || island.stage === "analyzing") dispatch({ type: "tick" });
      else if (island.stage === "ready") dispatch({ type: "expand" });
      else dispatch({ type: "settle" });
    }, delay);
    return () => clearTimeout(id);
  }, [island.stage, island.stepsDone, entry, holdDone, finishing]);

  // La question s'ouvre une fois par vente, avec la personne du comptoir choisie d'avance (quand le serveur la connaît).
  useEffect(() => {
    if (!askServed || !entry || served?.id === entry.id) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- ouverture de la question, une fois par vente
    setServed({ id: entry.id, chosen: entry.servedBy ?? null, done: false });
  }, [askServed, entry, served?.id]);
  const answerServed = useCallback((userId: string | null) => {
    if (!served || served.done || !entry || served.id !== entry.id) return;
    // Seul un changement part au serveur : la personne du comptoir est déjà celle de la vente.
    if (userId && userId !== entry.servedBy) word(servedWord(entry.id, userId));
    setServed({ ...served, chosen: userId ?? served.chosen, done: true });
  }, [served, entry, word]);
  // La question attend toujours un clic (fondateur, 21 oct. 2026 : elle se fermait seule au bout de 8 s, avant qu'on ait touché
  // son prénom). La vente suivante la remplace : elle ne bloque jamais le comptoir.
  useEffect(() => {
    if (island.stage !== "done" || !served?.done || served.id !== entry?.id) return;
    const id = setTimeout(() => dispatch({ type: "settle" }), SERVED_THANKS_MS);
    return () => clearTimeout(id);
  }, [island.stage, served, entry?.id]);

  // Le bonjour du robot reste jusqu'à « OK » (fondateur, 15 oct. 2026) ; un scan le remplace (le reducer l'efface), il ne bloque jamais une vente.

  // Une analyse sans réponse ne reste pas affichée indéfiniment (même délai que la bannière).
  useEffect(() => {
    if (!view.scanAt) return;
    const id = setTimeout(() => dispatch({ type: "timeout" }), SCAN_TIMEOUT_MS);
    return () => clearTimeout(id);
  }, [view.scanAt]);

  // La fin demandée au serveur : la carte de l'e-mail reste à l'écran jusqu'à « Bravo ! ». Elle se refermait avant, et la
  // bannière des conseils revenait une à deux secondes, le temps que le serveur termine la vente (POSTE5, 22 oct. 2026).
  const finishNow = useCallback((id: string) => {
    setFinishing(id);
    word(finishWord(id));
  }, [word]);
  useEffect(() => {
    if (!finishing) return;
    if (island.stage === "done" || entry?.id !== finishing) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- la fin est arrivée (ou une autre vente) : plus rien à tenir
      setFinishing(null);
      return;
    }
    // Le serveur n'a pas terminé la vente (réseau, refus) : on revient aux conseils, où « Terminer la vente » reste possible.
    const id = setTimeout(() => {
      setFinishing(null);
      dispatch({ type: "closeEmail" });
    }, FINISH_WAIT_MS);
    return () => clearTimeout(id);
  }, [finishing, island.stage, entry?.id]);

  // « Vente terminée » demande d'abord l'e-mail du bilan (s'il n'est pas déjà enregistré) ; envoyé, la vente se termine seule.
  const [finishAfterEmail, setFinishAfterEmail] = useState(false);
  // Le champ « Que demande le patient ? » ouvert dans la capsule au repos : elle reste ouverte tant qu'il l'est.
  const [asking, setAsking] = useState(false);
  // `?essai=question` (fondateur, 23 oct. 2026) : l'exemple de A à Z — la capsule s'ouvre, la question s'écrit lettre par
  // lettre, part, puis la vente suit comme au poste (conseil, Vendu au bip, LGPI, e-mail, « Qui a servi ? »). En boucle.
  const [demoTyped, setDemoTyped] = useState<string | undefined>(undefined);
  const [demoPeek, setDemoPeek] = useState(false);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("essai") !== "question") return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const at = (ms: number, run: () => void) => timers.push(setTimeout(run, ms));
    const play = () => {
      at(0, () => dispatch({ type: "host", command: { op: "init", look: 3, position: "haut-centre", postLabel: "Comptoir 6" }, now: wallClock() }));
      // La capsule ouverte, avec « Votre patient vous pose une question ? », puis le clic sur ce bouton.
      at(1200, () => setDemoPeek(true));
      at(3200, () => {
        setDemoTyped("");
        setAsking(true);
      });
      [...QUESTION_TEXT].forEach((_, index) => at(3800 + index * 70, () => setDemoTyped(QUESTION_TEXT.slice(0, index + 1))));
      const sent = 3800 + QUESTION_TEXT.length * 70 + 900;
      at(sent, () => {
        setDemoPeek(false);
        setAsking(false);
        setDemoTyped(undefined);
      });
      for (const step of QUESTION_SEQUENCE) at(sent + step.at, () => dispatch({ type: "host", command: step.command, now: wallClock() }));
      at(sent + 45000, play);
    };
    play();
    return () => timers.forEach(clearTimeout);
  }, []);
  const finish = () => {
    if (!entry) return;
    if (isAskEntry(entry.id)) {
      dispatch({ type: "host", command: { op: "remove", id: entry.id }, now: wallClock() });
      return;
    }
    if (!entry.emailSaved && !finishAfterEmail) {
      setFinishAfterEmail(true);
      dispatch({ type: "openEmail" });
      return;
    }
    setFinishAfterEmail(false);
    word(finishWord(entry.id));
  };
  useEffect(() => {
    if (!finishAfterEmail || !entry?.emailSaved) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- l'adresse est enregistrée : la vente se termine, une fois
    setFinishAfterEmail(false);
    finishNow(entry.id);
  }, [finishAfterEmail, entry?.emailSaved, entry?.id, finishNow]);
  // LGPI a validé la vente (« FIN Valider ») : l'e-mail du bilan est proposé, avec un compte à rebours ; sans réponse, la vente
  // se termine d'elle-même (fondateur, 16 oct. 2026). Le clavier N'EST PAS pris : le pharmacien confirme encore le règlement
  // dans LGPI avec Entrée. Il ne l'est qu'au clic dans l'île, qui arrête aussi le compte à rebours.
  const [autoClose, setAutoClose] = useState<{ id: string; until: number } | null>(null);
  const [clock, setClock] = useState(0);
  const validatedAt = view.validated?.id === entry?.id ? view.validated?.at : undefined;
  useEffect(() => {
    if (!entry || validatedAt === undefined) return;
    if (entry.emailSaved) {
      word(finishWord(entry.id));
      return;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- la validation dans LGPI ouvre l'étape de l'e-mail, une fois
    setFinishAfterEmail(true);
    dispatch({ type: "openEmail" });
    const now = Date.now();
    setClock(now);
    setAutoClose({ id: entry.id, until: now + VALIDATED_EMAIL_MS });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- une fois par validation
  }, [validatedAt]);
  useEffect(() => {
    if (!autoClose) return;
    const tick = setInterval(() => {
      const now = Date.now();
      setClock(now);
      if (now < autoClose.until) return;
      setAutoClose(null);
      setFinishAfterEmail(false);
      finishNow(autoClose.id);
    }, 250);
    return () => clearInterval(tick);
  }, [autoClose, finishNow]);
  const stopAutoClose = useCallback(() => setAutoClose(null), []);
  useEffect(() => {
    // Une autre vente (nouveau bip) : la demande de fin de la précédente est oubliée.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- suit la vente affichée
    setFinishAfterEmail(false);
    setAutoClose(null);
  }, [entry?.id]);

  // Le clavier n'est demandé que pour l'e-mail du patient ; il est rendu au logiciel de gestion dès qu'on en sort.
  // Pendant le compte à rebours d'une vente validée dans LGPI, le clavier reste au logiciel de gestion.
  const emailOpen = island.stage === "email" && !autoClose && !finishing;
  useEffect(() => {
    send({ type: "keyboard", on: emailOpen });
    if (!emailOpen) return;
    const id = setTimeout(() => document.getElementById("ile-email")?.focus(), 80);
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") dispatch({ type: "closeEmail" }); };
    window.addEventListener("keydown", onKey);
    return () => { clearTimeout(id); window.removeEventListener("keydown", onKey); };
  }, [emailOpen, send]);

  // La forme de l'île, envoyée à la fenêtre Windows à chaque changement (pendant les animations comprises).
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  useEffect(() => {
    let last: RegionRect[] = [];
    let frame = 0;
    let lastSent = 0;
    const measure = (time: number) => {
      frame = requestAnimationFrame(measure);
      if (time - lastSent < 33) return;
      // Seulement les blocs de premier niveau : Windows découpe la fenêtre en alternant (deux formes qui se chevauchent
      // s'annulent). Une rubrique <section> de la carte dépliée, comptée en plus de l'île qui la contient, trouait la
      // bannière à cet endroit — le logiciel de gestion apparaissait au travers (poste du 13 oct. 2026).
      const sections = root.current ? [...root.current.querySelectorAll("section")].filter((section) => !section.parentElement?.closest("section")) : [];
      const rects = regionRects(sections.map((section) => {
        const box = section.getBoundingClientRect();
        return { x: box.left, y: box.top, width: box.width, height: box.height, radius: parseFloat(getComputedStyle(section).borderTopLeftRadius) || 0 };
      }));
      if (sameRegion(rects, last)) return;
      last = rects;
      lastSent = time;
      send({ type: "region", rects });
    };
    frame = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(frame);
  }, [send]);

  // L'île repliée (fondateur, 15 oct. 2026 : « la bannière prend beaucoup trop de place quand il y a beaucoup de scans ») :
  // pendant la vente, seuls le robot et « N conseils suggérés » restent à l'écran ; les conseils se déploient d'un clic sur l'île
  // (plus au survol depuis le 21 oct. 2026) ; la bannière « mix » se replie d'un clic sur son haut, les anciennes quand la souris en sort.
  const [hovered, setHovered] = useState(false);
  // Le nouveau style par défaut ; l'ancien reste joignable pour comparer (aperçu).
  const aurore = useSyncExternalStore(noSubscribe, () => new URLSearchParams(window.location.search).get("style") !== "actuel", () => true);
  const foldTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openIsland = useCallback(() => {
    if (foldTimer.current) clearTimeout(foldTimer.current);
    foldTimer.current = null;
    setHovered(true);
  }, []);
  // La dernière position connue de la souris : au moment de replier, si l'île est (de nouveau) sous elle, on ne replie pas.
  const foldSoon = useCallback(() => {
    if (foldTimer.current) return;
    foldTimer.current = setTimeout(() => {
      foldTimer.current = null;
      const at = lastPointer.current;
      if (at && document.elementFromPoint(at.x, at.y)?.closest("[data-ile-root] section")) return;
      setHovered(false);
    }, FOLD_DELAY_MS);
  }, []);
  useEffect(() => () => { if (foldTimer.current) clearTimeout(foldTimer.current); }, []);
  // La bannière « mix » se referme d'un clic sur son haut, et seulement ainsi (fondateur, 21 oct. 2026) : ni en sortant la souris,
  // ni en cliquant ailleurs. Une nouvelle vente arrive repliée.
  const closeIsland = useCallback(() => {
    if (foldTimer.current) clearTimeout(foldTimer.current);
    foldTimer.current = null;
    setHovered(false);
  }, []);
  const entryId = entry?.id ?? null;
  const [openedFor, setOpenedFor] = useState<string | null>(entryId);
  if (openedFor !== entryId) {
    setOpenedFor(entryId);
    setHovered(false);
  }
  const folded = Boolean(entry) && island.stage === "advice" && !hovered && !finishAfterEmail;
  // La bannière « mix » (fondateur, 19 oct. 2026) ; l'ancienne reste joignable pour revenir en arrière : `?banniere=ancienne`.
  const mix = useSyncExternalStore(noSubscribe, () => new URLSearchParams(window.location.search).get("banniere") !== "ancienne", () => true);
  // La démo au comptoir montre chaque conseil sur sa ligne de la petite bannière, même pour une seule boîte (fondateur, 28 oct. 2026).
  // La bannière « cartes photo » et le scan en animation (fondateur, 29 oct. 2026) : la gélule par défaut, `?scan=croix` pour la
  // croix de pharmacie (par défaut depuis le 29 oct.), `?scan=lignes` pour les lignes cochées d'avant ; `?banniere=mix` pour la bannière mix d'avant.
  const cards = useSyncExternalStore(noSubscribe, () => !["mix", "ancienne"].includes(new URLSearchParams(window.location.search).get("banniere") ?? ""), () => true);
  const scanLook = useSyncExternalStore(noSubscribe, () => {
    const value = new URLSearchParams(window.location.search).get("scan");
    // La petite bannière blanche, retenue et mise en ligne (fondateur, 29 oct. 2026) ; `?scan=croix` pour la croix sur le verre
    // vert, `?scan=gelule` pour la gélule, `?scan=lignes` pour les lignes cochées d'avant.
    return value === "croix" ? "croix" : value === "gelule" ? "gelule" : value === "lignes" ? null : "blanc";
  }, () => "blanc" as const);
  // Les essais d'habillage (fondateur, 29 oct. 2026 : « des exemples d'amélioration présentés comme le poste ») : seulement
  // avec la vente d'exemple (`?essai=1&variante=a`), jamais sur un vrai poste. Le visuel seul change.
  const variante = useSyncExternalStore(noSubscribe, () => {
    const params = new URLSearchParams(window.location.search);
    const value = params.get("variante");
    return params.has("essai") && value && /^[a-f]$/.test(value) ? value : null;
  }, () => null);
  // Réduire la bannière à tout moment (fondateur, 29 oct. 2026) : le bouton « – Réduire » (A) ; depuis le 2 nov. 2026, la façon D
  // sur le poste : le même bouton, et la bannière se réduit seule au bout de 8 secondes sans survol, puis se rouvre au survol.
  // Les autres façons restent en essai (`?essai=1&reduire=a…e`, /robot-apercu/reduire).
  const reduce = useSyncExternalStore(noSubscribe, () => {
    const params = new URLSearchParams(window.location.search);
    const value = params.get("reduire");
    return params.has("essai") && value && /^[a-e]$/.test(value) ? (value as ReduceStyle) : "d";
  }, () => "d" as const);
  const everyAdvice = useSyncExternalStore(noSubscribe, () => new URLSearchParams(window.location.search).has("tous-les-conseils"), () => false);

  // « C'est un autre client ? » : la dernière boîte est arrivée plus de 30 secondes après la précédente (le serveur la marque).
  // « Non » range la question pour cette boîte ; « Oui » la sépare : elle ouvre une nouvelle vente, la précédente se termine.
  const [keptBox, setKeptBox] = useState<string | null>(null);
  const lateBox = entry && island.stage === "advice" ? (entry.boxes ?? []).find((box) => box.late) ?? null : null;
  const askOtherClient = lateBox !== null && lateBox.id !== keptBox && (entry?.boxes ?? []).length > 1;

  // La péremption lue dans le Datamatrix de la boîte bipée : une boîte périmée (à ne pas donner) ou qui périme dans le mois.
  // « Compris » range l'avertissement pour cette boîte.
  const [seenExpiry, setSeenExpiry] = useState<string[]>([]);
  const expiryBox = entry && island.stage !== "idle" && island.stage !== "done" ? ((entry.boxes ?? []).filter((box) => box.expiry && !seenExpiry.includes(`${box.id}:${box.expiry.on}`)).sort((a, b) => Number(b.expiry?.state === "expired") - Number(a.expiry?.state === "expired"))[0] ?? null) : null;

  // Le bonjour ne se montre qu'au repos (le reducer l'efface déjà à chaque scan ou vente).
  // Plus de message « Bonjour… » au démarrage (fondateur, 29 oct. 2026) : le poste reste sur sa capsule au repos.
  // « Objectif du jour atteint » (fondateur, 10 déc. 2026) : le bravo du robot, une fois, quand le score passe l'objectif.
  const [cheer, setCheer] = useState<string | null>(null);
  const lastScore = useRef<{ withAdvice: number; goal: number } | null>(null);
  const score = view.score ?? null;
  useEffect(() => {
    const before = lastScore.current;
    lastScore.current = score ? { withAdvice: score.withAdvice, goal: score.goal } : null;
    if (!score || !before || score.goal <= 0) return;
    if (before.withAdvice < before.goal && score.withAdvice >= score.goal) {
      setCheer(`Bravo, objectif du jour atteint ! ${score.withAdvice} vente${score.withAdvice > 1 ? "s" : ""} avec un conseil${score.of > 1 && score.rank > 0 ? `, ${rankText(score.rank)} de l'équipe` : ""}. On continue !`);
    }
  }, [score]);
  const greeting = island.stage === "idle" && !entry ? ((SHOW_GREETING ? view.greeting : null) ?? cheer) : null;
  const items = entry ? toAdvice(entry) : [];
  // Plus jamais l'ancienne capsule noire « Rien à ajouter » (fondateur, 7 déc. 2026 : « il faut complètement supprimer ») : une
  // vente sans conseil, sans question ni alerte, laisse la bannière au repos.
  useEffect(() => {
    if (!cards || !entry || entry.items.length > 0 || (entry.questions ?? []).length > 0 || entry.alerts.length > 0) return;
    if (island.stage !== "advice" && island.stage !== "ready") return;
    dispatch({ type: "host", command: { op: "remove", id: entry.id }, now: Date.now() });
  }, [cards, entry, island.stage]);
  // Les conseils déjà vendus (bipés, ou marqués « Vendu ») : la bannière repliée le montre d'elle-même.
  const soldCount = entry ? entry.items.filter((item) => item.outcome === "SOLD").length : 0;
  const questions = entry?.questions ?? [];
  const questionsOnly = Boolean(entry) && items.length === 0 && questions.length > 0 && island.stage === "advice";
  const mixOn = mix && Boolean(entry) && island.stage === "advice" && items.length > 0 && !finishAfterEmail;
  const showQuestions = (mixOn ? hovered : !folded) && Boolean(entry) && questions.length > 0 && (island.stage === "advice" || island.stage === "email");
  // Avant la réponse du serveur, la boîte est « en cours de lecture » : jamais un nom deviné.
  const drug = entry ? entry.items[0]?.drug || entry.subject : "lecture en cours…";
  const alert = entry && entry.alerts.length > 0 ? { title: T.readFirst, text: entry.alerts.join(" ") } : null;
  const islandProps: ComponentProps<typeof CounterIsland> & { look?: number | null } = {
    state: island,
    items,
    drug,
    ...(scanLook ? { scanLook } : {}),
    // La fin « compacte » (essai Fin 3, fondateur, 29 oct. 2026) avec la bannière en cartes : l'e-mail en une ligne, le compte
    // à rebours dedans, et « Qui a servi ? » dans le Bravo.
    compactEnd: cards,
    emailCountdown: cards && autoClose && autoClose.id === entry?.id ? { seconds: Math.max(0, Math.ceil((autoClose.until - clock) / 1000)), ratio: Math.max(0, Math.min(1, (autoClose.until - clock) / VALIDATED_EMAIL_MS)) } : null,
    served: cards && askServed && served && served.id === entry?.id && entry?.team ? { team: entry.team, chosen: served.chosen, done: served.done, onPick: (id: string) => answerServed(id) } : null,
    alert,
    alertItems: entry?.alerts ?? [],
    movable: true,
    adviceLinksOutside: true,
    // Au poste, les conseils arrivent en mode compact (un à la fois) : la bannière ne masque pas le logiciel de gestion.
    compactAdvice: true,
    // Vendu / Non vendu sans clic : un conseil bipé est vendu, un conseil non bipé est « non vendu » à la validation.
    autoOutcome: true,
    pills: [{ key: "poste", label: view.postLabel || "Comptoir", value: "Connecté", dot: C.accent }],
    score,
    // « Demander un conseil » sans scan (fondateur, 22 oct. 2026), DANS la capsule au repos depuis le 23 oct. (essai A) : la
    // question part vers l'agent (ou, dans l'aperçu `?essai=demande`, vers le serveur local) et les conseils arrivent comme après un bip.
    ask: !greeting ? (
      <AskBox
        light={scanLook === "blanc"}
        typed={demoTyped}
        open={asking}
        onOpen={() => setAsking(true)}
        onClose={() => setAsking(false)}
        onAsk={(text) => {
          setAsking(false);
          const essai = new URLSearchParams(window.location.search).get("essai") === "demande";
          // Les conseils en stock, comme après un bip (« mal de gorge, adulte ») : ce qui se faisait avant la réponse VIDAL.
          const showAdvice = () => {
            dispatch({ type: "host", command: { op: "scan" }, now: Date.now() });
            if (essai) {
              void askLocally(text).then((shown) => {
                if (shown) dispatch({ type: "host", command: { op: "show", entry: shown }, now: Date.now() });
                else dispatch({ type: "timeout" });
              });
            } else word(askWord(text));
          };
          // D'abord VIDAL : une question sur un médicament ou un produit cité y trouve sa réponse ; sinon, les conseils en stock.
          const question = text.replace(/\s+/g, " ").trim().slice(0, 300);
          setVidalQ({ question, loading: true });
          const reply: Promise<VidalReply> = essai
            ? fetch("/api/poste/question-essai", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question }) })
                .then((response) => response.json() as Promise<{ ok: boolean; kind?: "vidal" | "conseils"; answer?: string; sources?: string[]; error?: string }>)
                .then((data) => (data.ok ? { kind: data.kind ?? "vidal", answer: data.answer, sources: data.sources } : { kind: "vidal" as const, error: data.error ?? "VIDAL n'a pas pu répondre." }))
                .catch(() => ({ kind: "vidal" as const, error: "VIDAL n'a pas pu répondre." }))
            : new Promise<VidalReply>((resolve) => {
                const textWord = vidalQuestionWord(question);
                // Un logiciel de poste d'avant 0.10.36 ne connaît pas la question VIDAL : les conseils en stock, comme avant.
                const timer = setTimeout(() => {
                  questionsWaiting.current.delete(question);
                  resolve({ kind: "conseils" });
                }, 30_000);
                questionsWaiting.current.set(question, (value) => {
                  clearTimeout(timer);
                  resolve(value);
                });
                if (textWord) send({ type: "word", word: textWord });
              });
          // Les conseils en stock partent EN MÊME TEMPS (fondateur, 7 déc. 2026 : « la bannière avec la question et la bannière avec
          // le scan, tout doit être lié ») : la vente s'ouvre comme après un bip, le produit conseillé bipé ensuite passe en Vendu.
          showAdvice();
          void reply.then((value) => {
            if (value.kind === "conseils") setVidalQ(null);
            else setVidalQ((current) => (current && current.question === question ? { question, loading: false, answer: value.answer, sources: value.sources, error: value.error } : current));
          });
        }}
      />
    ) : undefined,
    holdPeek: (asking || demoPeek) && island.stage === "idle" && !entry,
    // Le robot de la marque, à jour, sur tous les postes (fondateur, 21 oct. 2026) ; la capsule au repos s'ouvre au clic.
    look: null,
    peekOnClick: true,
    onAnswer: (index, outcome) => {
      dispatch({ type: "answer", index, outcome });
      if (entry?.items[index]) word(answerWord(entry.id, entry.items[index], outcome));
    },
    onEmail: (value) => dispatch({ type: "typeEmail", value }),
    onCloseEmail: () => {
      setFinishAfterEmail(false);
      dispatch({ type: "closeEmail" });
    },
    onFinishWithoutEmail: finishAfterEmail
      ? () => {
          setFinishAfterEmail(false);
          if (entry) finishNow(entry.id);
        }
      : undefined,
    onSendEmail: () => {
      if (!entry) return;
      word(emailWord(entry.id, island.email));
      dispatch({ type: "sendEmail" });
    },
    onAddEmail: () => dispatch({ type: "openEmail" }),
    onFinish: finish,
    // Le bilan par QR code : seulement pour une vente (pas une demande du comptoir), et pour la vente encore à l'écran.
    bilanQr: bilanQr && entry && bilanQr.sale === entry.id && island.stage === "email" ? bilanQr : null,
    onShowBilanQr: entry && !entry.id.startsWith("demande-")
      ? () => {
          setBilanQr({ sale: entry.id, loading: true, url: "" });
          word(bilanQrWord(entry.id));
          // Un agent d'avant 0.10.33 ne répond pas : on le dit au lieu d'attendre.
          const sale = entry.id;
          setTimeout(() => setBilanQr((current) => (current && current.sale === sale && current.loading ? { ...current, loading: false, error: "Mettez PharmaBoost à jour sur ce poste pour le QR code." } : current)), 15_000);
        }
      : undefined,
    onCloseBilanQr: () => setBilanQr(null),
    // Les boîtes de la vente (agent récent seulement) : le patient en repose une, elle quitte la vente et la bannière.
    boxes: entry?.boxes ?? [],
    onRemoveBox: (lineId) => { if (entry) word(removeBoxWord(entry.id, lineId)); },
    onDismissAlert: () => dispatch({ type: "readAlert" }),
  };

  return (
    <>
      <style>{`${ISLAND_CSS}\n${aurore ? AURORE_CSS : ""}\nhtml,body{background:transparent!important;overflow:hidden;}${variante ? `\n${VARIANTES_CSS}` : ""}`}</style>
      <div
        ref={root}
        data-variante={variante ?? undefined}
        data-ile-root=""
        title="Glissez pour déplacer la bannière"
        data-ile-place={view.side}
        data-ile-style={aurore ? "aurore" : "actuel"}
        className={`flex ${ROOT_LAYOUT[view.side]} cursor-grab gap-2 select-none active:cursor-grabbing [&_button]:cursor-pointer [&_input]:cursor-text`}
        onPointerDown={(event) => {
          // Un geste dans l'île pendant le compte à rebours : le pharmacien s'en occupe, la vente ne se termine plus seule.
          if (autoClose) stopAutoClose();
          // Saisir l'île (hors bouton, champ ou liste qui défile) : la fenêtre Windows suit la souris tant que le bouton est tenu.
          if (event.button !== 0 || !isDragHandle(event.target)) return;
          drag.current = { x: event.screenX, y: event.screenY, moved: false };
          send({ type: "drag" });
        }}
        onPointerMove={(event) => {
          // Sur l'île (une de ses capsules) : déployée ; à côté (le reste de la fenêtre, transparent) : repliée bientôt.
          // Le bouton « Terminer la vente » et la question « C'est un autre client ? » ne déploient rien : la bannière ne bouge pas
          // sous la souris au moment de cliquer.
          lastPointer.current = { x: event.clientX, y: event.clientY };
          const target = event.target instanceof Element ? event.target : null;
          if (target?.closest("[data-ile-sans-deploiement]")) {
            if (foldTimer.current) clearTimeout(foldTimer.current);
            foldTimer.current = null;
          } else if (target?.closest("section")) {
            // Sur l'île : elle ne se déploie plus au survol, seulement au clic (fondateur, 21 oct. 2026) ; elle reste ouverte tant que la souris y est.
            if (foldTimer.current) clearTimeout(foldTimer.current);
            foldTimer.current = null;
          } else if (!mixOn) foldSoon();
          const start = drag.current;
          if (start && !start.moved && Math.hypot(event.screenX - start.x, event.screenY - start.y) > 4) start.moved = true;
        }}
        onPointerUp={(event) => {
          const start = drag.current;
          if (start && !start.moved && Math.hypot(event.screenX - start.x, event.screenY - start.y) > 4) start.moved = true;
        }}
        onPointerLeave={() => {
          // Sortie réelle de la fenêtre : la souris n'est plus sur l'île, on replie.
          lastPointer.current = null;
          if (!mixOn) foldSoon();
        }}
        onClickCapture={(event) => {
          // Un déplacement n'est pas un clic : le robot ne rit pas, aucune carte ne s'ouvre.
          if (drag.current?.moved) {
            event.stopPropagation();
            event.preventDefault();
          }
          drag.current = null;
        }}
      >
        {vidalQ ? (
          <FicheSource.Provider value={ficheLoader}>
            <VidalAnswerIsland
              state={vidalQ}
              width={STAGE_WIDTH.advice}
              advice={entry && island.stage === "advice" ? entry.items.map((item) => item.name) : null}
              onShowAdvice={() => setVidalQ(null)}
              onClose={() => setVidalQ(null)}
              onAgain={() => {
                setVidalQ(null);
                setAsking(true);
              }}
            />
          </FicheSource.Provider>
        ) : greeting ? (
          <IslandShell width={GREETING_WIDTH} tone="success" contentKey="bonjour" label="Bonjour du robot PharmaBoost">
            {/* Le même habit que « Bravo ! » en fin de vente : le robot en blouse qui saute, le titre doré, le texte bien lisible.
                Seul « OK » ferme le message. Jamais de champ, jamais de focus demandé : le clavier reste au logiciel de gestion. */}
            <div data-ile-bonjour="" className="flex w-full items-center gap-3 px-3 py-2.5 text-left">
              <span className="isl-cheer relative shrink-0">
                <Robot size={60} mood="happy" look={null} label="Le robot PharmaBoost" />
                <span className="isl-burst" aria-hidden="true">
                  {BURST_PIECES.map((piece, index) => (
                    <i key={index} style={{ "--a": `${piece.angle}deg`, "--d": `${piece.distance}px`, "--c": piece.color, animationDelay: `${piece.delay}ms` } as CSSProperties} />
                  ))}
                </span>
              </span>
              <span className="min-w-0 flex-1">
                <span className="isl-pop block text-[17px] leading-[22px] font-bold" style={{ color: C.challengeIcon }}>{greetingParts(greeting).title}</span>
                {greetingParts(greeting).body && <span className="mt-0.5 block text-[13.5px] leading-[19px] text-white">{greetingParts(greeting).body}</span>}
              </span>
              <button
                type="button"
                data-ile-bonjour-ok=""
                onClick={() => {
                  setCheer(null);
                  dispatch({ type: "dismissGreeting" });
                }}
                className="h-9 shrink-0 self-center rounded-xl px-4 text-[13.5px] font-bold transition-[filter] hover:brightness-110"
                style={{ background: C.accent, color: "#04261A" }}
              >
                OK
              </button>
            </div>
          </IslandShell>
        ) : mixOn && entry ? (
          <FicheSource.Provider value={ficheLoader}>
          <MixIsland
            key={entry.id}
            items={items}
            outcomes={island.outcomes}
            open={hovered}
            narrow={view.side === "gauche" || view.side === "droite"}
            look={null}
            aurore={aurore}
            onOpen={openIsland}
            onClose={closeIsland}
            onFinish={finish}
            onAnswer={islandProps.onAnswer}
            boxes={entry.boxes ?? []}
            everyAdvice={everyAdvice}
            cards={cards}
            enterFrom={scanLook ?? undefined}
            reduce={reduce ?? undefined}
            help={{
              log: helpLog.sale === entry.id ? helpLog.log : [],
              onAsk: (question, advice) => {
                const sale = entry.id;
                setHelpLog((current) => ({ sale, log: [...(current.sale === sale ? current.log : []), { advice: advice.name, question, answer: "" }].slice(-8) }));
                if (new URLSearchParams(window.location.search).has("essai")) {
                  void helpLocally(question, advice).then((result) => receiveHelp(sale, question, result.answer, result.error));
                } else {
                  const text = helpWord(sale, question, advice);
                  if (text) send({ type: "word", word: text });
                  else receiveHelp(sale, question, "", "Question illisible.");
                }
              },
            }}
          />
          </FicheSource.Provider>
        ) : folded && entry && (view.side === "gauche" || view.side === "droite") ? (
          <IslandShell width={SIDE_FOLDED_WIDTH} tone="accent" contentKey="replie-cote" label="Conseils de la vente (cliquez pour les voir)">
            {/* Debout contre le bord de l'écran : tout est empilé, rien n'est coupé. */}
            <div className="flex w-full flex-col items-center gap-1.5 px-2 pt-2.5 pb-2 text-center">
              <button type="button" data-ile-replie="" onClick={openIsland} className="flex flex-col items-center gap-1">
                <Robot size={aurore ? 36 : 40} mood={items.length > 0 ? "happy" : "idle"} look={null} label="Le robot PharmaBoost" />
                {aurore && items.length > 0 && <span className="aur-dot" aria-hidden="true" />}
                <span className={aurore ? "block text-[13.5px] leading-[17px] font-semibold text-[#ECFFF6]" : "block text-[14px] leading-[17px] font-bold"} style={aurore ? undefined : { color: items.length > 0 ? C.accent : "#FFFFFF" }}>{foldedLabel(items.length)}</span>
                {soldCount > 0 ? (
                  <span data-ile-vendus="" className="block text-[11.5px] leading-[14px] font-bold" style={{ color: aurore ? "#E8FF9C" : C.accent }}>✓ {soldLabel(soldCount)}</span>
                ) : (
                  <span className={aurore ? "block text-[9.5px] leading-[13px] font-semibold tracking-[0.14em] text-[#9FCBBB]/70 uppercase" : "block text-[11px] leading-[14px] text-white/55"}>Survolez pour voir</span>
                )}
              </button>
              <button
                type="button"
                data-ile-client-suivant=""
                data-ile-sans-deploiement=""
                onClick={finish}
                className={aurore ? "aur-btn mt-0.5 h-8 w-full rounded-full text-[12px] font-semibold" : "mt-0.5 h-8 w-full rounded-xl text-[12px] font-bold transition-[filter] hover:brightness-110"}
                style={aurore ? undefined : { background: C.accent, color: "#04261A" }}
              >
                Terminer la vente
              </button>
            </div>
          </IslandShell>
        ) : folded && entry ? (
          <IslandShell width={FOLDED_WIDTH} tone="accent" contentKey="replie" label="Conseils de la vente (cliquez pour les voir)">
            <div className="flex w-full items-center gap-2 py-1.5 pr-1.5 pl-2">
              <button type="button" data-ile-replie="" onClick={openIsland} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
                <Robot size={aurore ? 30 : 34} mood={items.length > 0 ? "happy" : "idle"} look={null} label="Le robot PharmaBoost" />
                {aurore ? (
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 whitespace-nowrap text-[13.5px] leading-[18px] font-semibold tracking-[-0.01em] text-[#ECFFF6]">
                      {items.length > 0 && <span className="aur-dot shrink-0" aria-hidden="true" />}
                      {foldedLabel(items.length)}
                    </span>
                    {soldCount > 0 ? (
                      <span data-ile-vendus="" className="block whitespace-nowrap text-[11.5px] leading-[14px] font-bold text-[#E8FF9C]">✓ {soldLabel(soldCount)} · cliquez pour voir</span>
                    ) : (
                      <span className="block whitespace-nowrap text-[9.5px] leading-[14px] font-semibold tracking-[0.16em] text-[#9FCBBB]/70 uppercase">Survolez pour voir</span>
                    )}
                  </span>
                ) : (
                  <span className="min-w-0 flex-1">
                    <span className="block whitespace-nowrap text-[14px] leading-[18px] font-bold" style={{ color: items.length > 0 ? C.accent : "#FFFFFF" }}>{foldedLabel(items.length)}</span>
                    <span className="block whitespace-nowrap text-[11.5px] leading-[15px] text-white/55">{soldCount > 0 ? `✓ ${soldLabel(soldCount)} · passez la souris` : "Passez la souris pour voir"}</span>
                  </span>
                )}
              </button>
              {/* « Terminer la vente » (fondateur, 16 oct. 2026) : l'e-mail du bilan est proposé (facultatif), puis le client suivant. Les
                  conseils non bipés y passent en « Non vendu ». */}
              <button
                type="button"
                data-ile-client-suivant=""
                data-ile-sans-deploiement=""
                onClick={finish}
                className={aurore ? "aur-btn h-8 shrink-0 rounded-full px-3 text-[12px] font-semibold" : "h-8 shrink-0 rounded-xl px-2.5 text-[12px] font-bold transition-[filter] hover:brightness-110"}
                style={aurore ? undefined : { background: C.accent, color: "#04261A" }}
              >
                {aurore ? "Terminer la vente →" : "Terminer la vente"}
              </button>
            </div>
          </IslandShell>
        ) : (
          !questionsOnly && <CounterIsland {...islandProps} />
        )}

        {autoClose && autoClose.id === entry?.id && !cards && (
          <IslandShell width={STAGE_WIDTH.email} tone="success" contentKey={`valide-${autoClose.id}`} label="Vente validée dans LGPI">
            {/* LGPI a validé la vente : la bannière se termine seule à la fin du compte à rebours, sauf si le pharmacien clique. */}
            <div data-ile-validee="" className="px-3 py-1.5 text-left">
              <p className="flex items-baseline justify-between gap-2 text-[12px] leading-[16px]">
                <span className="font-bold" style={{ color: aurore ? "#E8FF9C" : C.accent }}>✓ Vente validée</span>
                <span className="text-white/60">fin dans {Math.max(0, Math.ceil((autoClose.until - clock) / 1000))} s</span>
              </p>
              <span className="mt-1 block h-1 overflow-hidden rounded-full bg-white/10">
                <span className="block h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, ((autoClose.until - clock) / VALIDATED_EMAIL_MS) * 100))}%`, background: aurore ? "#E8FF9C" : C.accent, transition: "width 250ms linear" }} />
              </span>
            </div>
          </IslandShell>
        )}

        {expiryBox?.expiry && (
          <IslandShell width={view.side === "gauche" || view.side === "droite" ? 240 : FOLDED_WIDTH + 30} tone={expiryBox.expiry.state === "expired" ? "danger" : "warning"} contentKey={`peremption-${expiryBox.id}-${expiryBox.expiry.on}`} label={expiryBox.expiry.state === "expired" ? "Boîte périmée" : "Boîte qui périme bientôt"}>
            <div data-ile-peremption={expiryBox.expiry.state} data-ile-sans-deploiement="" className="flex items-center gap-3 px-3.5 py-2.5 text-left">
              <span className="min-w-0 flex-1">
                <span className={`block text-[14px] leading-[18px] font-bold ${expiryBox.expiry.state === "expired" ? "text-[#FF8A80]" : "text-[#FFE2B0]"}`}>
                  {expiryBox.expiry.state === "expired" ? "Boîte périmée" : `Périme le ${frenchDay(expiryBox.expiry.on)}`}
                </span>
                <span className="mt-0.5 block truncate text-[12px] leading-[16px] text-white/75">
                  « {expiryBox.name} »{expiryBox.expiry.state === "expired" ? ` · depuis le ${frenchDay(expiryBox.expiry.on)}` : ""}
                </span>
                <span className="block text-[12px] leading-[16px] text-white/55">{expiryBox.expiry.state === "expired" ? "Prenez-en une autre en rayon." : "Vérifiez qu'elle couvre le traitement."}</span>
              </span>
              <button
                type="button"
                onClick={() => setSeenExpiry((list) => [...list, `${expiryBox.id}:${expiryBox.expiry?.on}`])}
                className={aurore ? "aur-btn h-8 shrink-0 rounded-full px-3 text-[12px] font-semibold" : "h-8 shrink-0 rounded-xl bg-white/10 px-3 text-[12px] font-semibold text-white hover:bg-white/15"}
              >
                Compris
              </button>
            </div>
          </IslandShell>
        )}

        {askOtherClient && entry && lateBox && (
          <IslandShell width={view.side === "gauche" || view.side === "droite" ? 240 : FOLDED_WIDTH + 30} tone="warning" contentKey={`autre-${lateBox.id}`} label="C'est un autre client ?">
            <div data-ile-autre-client="" data-ile-sans-deploiement="" className="px-3.5 py-2.5 text-left">
              <p className="truncate text-[12px] leading-[16px] text-white/70">« {lateBox.name} » ajouté à cette vente</p>
              <p className="mt-0.5 text-[14px] leading-[18px] font-bold text-[#FFE2B0]">C&apos;est un autre client ?</p>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  data-ile-autre-client-oui=""
                  onClick={() => word(splitBoxWord(entry.id, lateBox.id))}
                  className={aurore ? "aur-btn h-8 flex-1 rounded-full text-[12.5px] font-semibold" : "h-8 flex-1 rounded-xl text-[12.5px] font-bold transition-[filter] hover:brightness-110"}
                  style={aurore ? undefined : { background: C.accent, color: "#04261A" }}
                >
                  Oui, nouveau client
                </button>
                <button type="button" onClick={() => setKeptBox(lateBox.id)} className={aurore ? "h-8 rounded-full px-3 text-[12.5px] font-semibold text-white/70 hover:text-white" : "h-8 rounded-xl bg-white/10 px-3 text-[12.5px] font-semibold text-white hover:bg-white/15"}>
                  Non
                </button>
              </div>
            </div>
          </IslandShell>
        )}

        {showQuestions && entry && (
          <IslandQuestions
            questions={questions}
            contentKey={`q-${entry.signature}`}
            robot={questionsOnly ? <Robot size={30} mood="curious" look={null} label="Le robot PharmaBoost" /> : undefined}
            guidance={entry.guidance}
            onChoose={(node, choice) => word(questionWord(entry.id, node, choice))}
            footer={
              questionsOnly ? (
                <button type="button" onClick={finish} className="mt-2 h-8 w-full rounded-xl text-[12.5px] font-bold" style={{ background: C.accent, color: "#04261A" }}>
                  {T.finish}
                </button>
              ) : undefined
            }
          />
        )}

        {island.stage === "email" && entry?.emailError && (
          <IslandShell width={STAGE_WIDTH.email} tone="warning" contentKey={`err-${entry.emailError}`} label="Adresse refusée">
            <p className="px-4 py-2.5 text-[12.5px] leading-[18px] text-[#FFE2B0]">{entry.emailError}</p>
          </IslandShell>
        )}

        {askServed && served && served.id === entry?.id && entry.team && !cards && (
          <IslandShell width={view.side === "gauche" || view.side === "droite" ? 280 : 380} tone="success" contentKey={`servi-${entry.id}-${served.done ? "ok" : "q"}`} label="Qui a servi ce patient ?">
            {served.done ? (
              <p data-ile-servi-ok="" className="flex items-center gap-2 px-4 py-3 text-[13px] font-semibold text-white">
                <span className="inline-flex size-6 items-center justify-center rounded-full text-[12px] font-extrabold" style={{ background: "#E8FF9C", color: "#0F2F2A" }}>✓</span>
                {`Vente comptée pour ${entry.team.find((member) => member.id === served.chosen)?.name ?? "le comptoir"}`.replace(/\.?$/, ".")}
              </p>
            ) : (
              // Compacte (fondateur, 22 oct. 2026 : « la bannière prend beaucoup trop de place ») : une ligne de titre, des pastilles
              // serrées sur trois colonnes (deux sur le côté), aucune phrase d'explication.
              <div data-ile-servi="" data-ile-sans-deploiement="" className="px-3 pt-2 pb-2.5 text-left">
                <p className="text-[13px] leading-[17px] font-bold text-white">Qui a servi ce patient ?</p>
                <div className={`mt-1.5 grid gap-1 ${view.side === "gauche" || view.side === "droite" ? "grid-cols-2" : "grid-cols-3"}`}>
                  {entry.team.map((member) => {
                    const chosen = served.chosen === member.id;
                    return (
                      <button
                        key={member.id}
                        type="button"
                        data-ile-servi-personne={member.id}
                        aria-pressed={chosen}
                        onClick={() => answerServed(member.id)}
                        title={member.id === entry.servedBy ? "Ce comptoir" : undefined}
                        className="flex min-w-0 items-center rounded-lg border px-2 py-1 text-left transition-colors"
                        style={{ background: chosen ? "rgba(232,255,156,0.12)" : "rgba(255,255,255,0.05)", borderColor: chosen ? "#E8FF9C" : member.id === entry.servedBy ? "rgba(159,203,187,0.45)" : "transparent" }}
                      >
                        <span className="min-w-0 truncate text-[11.5px] leading-[15px] font-bold text-white">{member.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </IslandShell>
        )}

        {/* Le décompte « 1 vendu · 0 non vendu · 0 sans réponse » n'est plus montré (fondateur, 22 oct. 2026 : « Bravo ! » suffit) ;
            seul un vrai problème (bilan non envoyé…) garde sa capsule. */}
        {island.stage === "done" && view.done?.warning && (view.done.lines.length > 0 || view.done.badge) && (
          <IslandShell width={STAGE_WIDTH.done} tone={view.done.warning ? "warning" : "success"} contentKey={`done-${view.done.id}`} label="Résultat de la vente">
            <div className="space-y-0.5 px-4 py-2.5 text-[12.5px] leading-[18px] text-white/80">
              {view.done.lines.map((line) => <p key={line}>{line}</p>)}
              {view.done.badge && <p className="font-semibold" style={{ color: C.challengeIcon }}>★ {view.done.badge}</p>}
            </div>
          </IslandShell>
        )}
      </div>
    </>
  );
}

const isAskEntry = (id: string) => id.startsWith("demande-");

/** L'essai de l'Aide dans l'aperçu : la question part au serveur local (jamais en production). */
async function helpLocally(question: string, advice: HelpAdvice): Promise<{ answer: string; error?: string }> {
  try {
    const response = await fetch("/api/poste/aide-essai", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question, conseil: advice }) });
    const body = (await response.json().catch(() => null)) as { ok?: boolean; answer?: string; error?: string } | null;
    return body?.ok && body.answer ? { answer: body.answer } : { answer: "", error: body?.error ?? "L'aide n'a pas pu répondre." };
  } catch {
    return { answer: "", error: "L'aide n'a pas pu répondre (réseau)." };
  }
}
const wallClock = () => Date.now();

/** L'essai dans l'aperçu : la demande part au serveur local (jamais en production), qui répond avec la vente toute prête. */
async function askLocally(text: string): Promise<HostEntry | null> {
  try {
    const response = await fetch("/api/poste/demande-essai", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ texte: text }) });
    const body = (await response.json().catch(() => null)) as { ok?: boolean; entry?: HostEntry } | null;
    return body?.ok && body.entry ? body.entry : null;
  } catch {
    return null;
  }
}

const ASK_EXAMPLES = ["Doliprane 1000 pendant la grossesse ?", "Ibuprofène 400 avec Kardégic 75 ?", "Smecta pour un enfant de 4 ans, quelle dose ?", "Mal de gorge, adulte"];

/**
 * Dans la capsule au repos (fondateur, 23 oct. 2026, essai A) : « Votre patient vous pose une question ? », puis un champ pour
 * écrire ce que le patient demande. Le clavier n'est pris qu'au clic.
 */
function AskBox({ open, onOpen, onClose, onAsk, typed, light = false }: { open: boolean; onOpen: () => void; onClose: () => void; onAsk: (text: string) => void; typed?: string; /** Le visuel de la bannière blanche (fondateur, 29 oct. 2026). */ light?: boolean }) {
  const [text, setText] = useState("");
  const submit = (value: string) => {
    const clean = value.replace(/\s+/g, " ").trim();
    if (clean.length < 2) return;
    setText("");
    onAsk(clean.slice(0, 300));
  };
  if (!open)
    return (
      <button type="button" data-ile-demander="" data-ile-sans-deploiement="" onClick={onOpen} className="flex w-full items-center justify-between rounded-2xl px-4 py-3 text-left transition-[filter] hover:brightness-105" style={light ? { background: "#0E8A7B", color: "#FFFFFF" } : { background: "#E8FF9C", color: "#04261A" }}>
        <span className="text-[14px] font-bold">Votre patient vous pose une question ?</span>
        <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
      </button>
    );
  return (
    <form
      data-ile-demande=""
      data-ile-sans-deploiement=""
      onSubmit={(event) => {
        event.preventDefault();
        submit(text);
      }}
      className={light ? "w-full rounded-2xl bg-[#E4F6EE] p-2.5 text-left ring-1 ring-[#BFE6D4]" : "w-full rounded-2xl bg-white/[0.07] p-2.5 text-left"}
    >
      <p className={light ? "text-[13px] font-bold text-[#0F2B26]" : "text-[13px] font-bold text-white"}>Que demande le patient ?</p>
      <div className="mt-2 flex gap-1.5">
        {/* Le champ prend le clavier seulement parce que le pharmacien vient de cliquer pour écrire. */}
        <input autoFocus={typed === undefined} value={typed ?? text} onChange={(event) => setText(event.target.value)} maxLength={300} placeholder="Ex. : mal de gorge, adulte" className={light ? "h-9 min-w-0 flex-1 rounded-full border border-[#CFE3DA] bg-white px-3 text-[13px] text-[#0F2F2A] outline-none focus:border-[#0E8A7B]" : "h-9 min-w-0 flex-1 rounded-lg bg-white px-3 text-[13px] text-[#0F2F2A] outline-none"} />
        <button type="submit" className={light ? "h-9 shrink-0 rounded-full px-3.5 text-[12.5px] font-bold" : "h-9 shrink-0 rounded-lg px-3 text-[12.5px] font-bold"} style={light ? { background: "#0E8A7B", color: "#FFFFFF" } : { background: "#E8FF9C", color: "#04261A" }}>
          Chercher
        </button>
      </div>
      <div className="mt-2 flex flex-wrap gap-1">
        {ASK_EXAMPLES.map((example) => (
          <button key={example} type="button" onClick={() => submit(example)} className={light ? "rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0F2B26] ring-1 ring-[#CFE3DA] hover:ring-[#0E8A7B]" : "rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white/85 hover:bg-white/20"}>
            {example}
          </button>
        ))}
        <button type="button" onClick={onClose} className={light ? "ml-auto px-1 text-[11px] font-semibold text-[#5B6B66] hover:text-[#0F2B26]" : "ml-auto px-1 text-[11px] font-semibold text-white/60 hover:text-white"}>
          Fermer
        </button>
      </div>
    </form>
  );
}

/**
 * Les essais d'habillage de la bannière en cartes, joués sur la vente d'exemple (`/robot-apercu/variantes-poste`). Seule
 * l'apparence change : contenu, étapes et règles restent ceux de la bannière en ligne.
 */
const VARIANTES_CSS = `
[data-variante=a] [data-ile-cartes] span:has(> [data-ile-mix-photo]),[data-variante=a] [data-ile-cartes] [data-ile-mix-initiales]{width:62px!important;height:62px!important;border-radius:14px}
[data-variante=a] [data-ile-cartes] .line-clamp-2{font-size:15.5px;line-height:20px}
[data-variante=a] [data-ile-cartes] [data-ile-mix-ligne] > span:last-child > span:first-child{font-size:18px}
[data-variante=b] [data-ile-cartes]::before{content:"✚  Conseils PharmaBoost";display:block;margin:-6px -6px 6px;padding:7px 14px;border-radius:16px 16px 0 0;background:linear-gradient(90deg,#0E7C5A,#14A374);color:#fff;font-weight:800;font-size:11.5px;letter-spacing:.12em;text-transform:uppercase}
[data-variante=c] .crd-frame.crd-frame{background:linear-gradient(160deg,#0E7C5A,#0A5C46)!important}
[data-variante=c] .crd-frame.crd-frame > div:first-child{opacity:.25;mix-blend-mode:screen}
[data-variante=c] section.crd-light.crd-light{box-shadow:0 0 0 1px #0A5C46,0 20px 44px -14px rgba(10,92,70,.65)!important}
[data-variante=d] [data-ile-cartes]{background:#F1FAF6!important}
[data-variante=d] [data-ile-cartes] [data-ile-mix-ligne]{position:relative;margin:5px 0;background:#fff;box-shadow:0 1px 0 rgba(15,43,38,.05),0 8px 18px -12px rgba(15,43,38,.45)}
[data-variante=d] [data-ile-cartes] [data-ile-mix-ligne]::before{content:"";position:absolute;left:0;top:12px;bottom:12px;width:4px;border-radius:4px;background:#14A374}
[data-variante=e] [data-ile-cartes] [data-ile-mix-repere]{font-size:12.5px;gap:6px}
[data-variante=e] [data-ile-cartes] [data-ile-mix-repere] > span{padding:2px 8px;border-radius:999px}
[data-variante=e] [data-ile-cartes] .whitespace-nowrap.rounded-md{font-size:13px;padding:3px 9px}
[data-variante=f] section.crd-light.crd-light{box-shadow:0 0 0 1.5px #3DBF8E,0 0 0 6px rgba(61,191,142,.18),0 22px 46px -14px rgba(14,124,90,.6)!important;animation:var-halo 2.6s ease-in-out infinite}
@keyframes var-halo{0%,100%{box-shadow:0 0 0 1.5px #3DBF8E,0 0 0 4px rgba(61,191,142,.12),0 22px 46px -14px rgba(14,124,90,.6)}50%{box-shadow:0 0 0 1.5px #3DBF8E,0 0 0 10px rgba(61,191,142,.22),0 22px 46px -14px rgba(14,124,90,.6)}}
@media (prefers-reduced-motion:reduce){[data-variante=f] section.crd-light.crd-light{animation:none}}
`;
