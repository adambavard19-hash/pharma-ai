/**
 * PharmaBoost Connect — l'agent installé sur le serveur de l'officine.
 *
 * Il ne fait que trois choses, et les dit :
 *   1. lire l'export de stock que le logiciel de gestion (LGO) écrit dans un
 *      dossier (CSV, Excel ou PDF d'inventaire), et l'envoyer à PharmaBoost dès
 *      qu'il change ;
 *   2. surveiller, si on le lui indique, le dossier où le LGO range les
 *      ordonnances scannées, et envoyer chaque nouveau scan ;
 *   3. donner signe de vie toutes les minutes, avec ce qu'il constate — un
 *      dossier vide, un export refusé — pour que PharmaBoost l'affiche au
 *      titulaire sans qu'on ait à ouvrir le serveur.
 *
 * Aucune dépendance : Node.js seul. Aucune écriture dans le LGO. Rien n'est
 * envoyé d'autre que le fichier d'export et les scans.
 *
 *   node pharmaboost-connect.js --appairer 123456 --serveur https://pharmaboost.app --lgo lgpi \
 *        --export "C:\\PharmaBoost\\Export" --scans "C:\\PharmaBoost\\Ordonnances"
 *   node pharmaboost-connect.js            (tourne avec la configuration enregistrée)
 *
 * Sur un POSTE DE CAISSE (mode « poste ») : il écoute la douchette et envoie
 * chaque code-barres de boîte au comptoir PharmaBoost, sans rien changer au
 * LGO. Voir douchette.ts.
 *   node pharmaboost-connect.js --poste 123456 --serveur https://pharmaboost.app
 *   node pharmaboost-connect.js --test-douchette   (affiche les bips, n'envoie rien)
 *   node pharmaboost-connect.js --ouvrir-espace    (lie le navigateur de ce PC à ce poste, voir space-link.ts)
 *   node pharmaboost-connect.js --test-bonjour     (montre le bonjour du robot dans l'île, sans témoin ni serveur)
 *
 * Installé par PharmaBoost-Installation-<jeton>.exe (double-clic, sans terminal),
 * l'installateur relie le poste avec le jeton du nom de fichier :
 *   node pharmaboost-connect.js --installer "PharmaBoost-Installation-<jeton>.exe"
 */
import { createHash } from "node:crypto";
import { startDouchette } from "./douchette";
import { SaleValidationWatch } from "./sale-validation";
import { showToast } from "./toast";
import { UPDATE_CHECK_EVERY_MS, canUpdateNow, isInstalledAgent, selfUpdate } from "./self-update";
import { refreshAppIcon } from "./app-icon";
import { DEFAULT_NOTICE_SECONDS, NoticeCenter, POSITIONS, buildDoneInfo, buildHostEntry, cachedImage, fetchImage, imageSource, type HostAction, type HostEntry, type NoticeBody, type NoticePosition } from "./notice-center";
import { createScanQueue } from "./scan-queue";
import { INSTALLER_EXIT, resolveInstallCode } from "./installer";
import { stateForFailure, writeStatus, type PostState } from "./status";
import { CrossSourceDedupe, compileRobotPattern, dryRunRobotFile, startRobotJournal, type RobotConfig } from "./robot";
import { startLgpiJournal, type LgpiRobotConfig } from "./robot-lgpi";
import { isSpaceLinked, markSpaceLinked, openInBrowser, shouldOpenSpaceAtStartup, spaceUrl } from "./space-link";
import { saleAdviceUrl } from "./sale-link";
import { GREETING_STARTUP_WINDOW_MS, cleanFirstName, greetedToday, greetingText, markGreeted, shouldGreet } from "./greeting";
import { appendFileSync, existsSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { hostname } from "node:os";
import { basename, dirname, extname, join } from "node:path";

const VERSION = "0.10.37";
const CONFIG_PATH = process.env.PHARMABOOST_CONNECT_CONFIG ?? join(process.cwd(), "pharmaboost-connect.json");
const LOG_PATH = join(dirname(CONFIG_PATH), "pharmaboost-connect.log");
const LOG_MAX_BYTES = 2 * 1024 * 1024;
/** Un fichier modifié il y a moins de dix secondes peut être encore en cours d'écriture. */
const SETTLE_MS = 10_000;
/** Le dossier d'export est regardé toutes les trente secondes : un nouvel export part dans la minute. */
const CHECK_MS = 30_000;

/** Dossiers proposés quand rien n'est indiqué : les mêmes que ceux de l'installateur. */
const DEFAULT_EXPORT = process.platform === "win32" ? "C:\\PharmaBoost\\Export" : join(process.cwd(), "export");
const DEFAULT_SCANS = process.platform === "win32" ? "C:\\PharmaBoost\\Ordonnances" : null;

type Config = {
  serverUrl: string;
  agentKey: string;
  /** « serveur » (export de stock, scans) ou « poste » (douchette de caisse). */
  role?: "serveur" | "poste";
  lgo: string;
  exportPath: string | null;
  scansPath: string | null;
  intervalSeconds: number;
  /** Empreinte du dernier export envoyé, pour ne pas renvoyer l'identique. */
  lastExportHash?: string;
  /** Scans déjà envoyés (nom + taille), pour ne jamais envoyer deux fois. */
  sentScans?: string[];
  /** Pour l'icône près de l'horloge : l'officine et le nom du poste, tels que PharmaBoost les connaît. */
  pharmacyName?: string;
  postLabel?: string;
  /**
   * Le robot de dispensation. Absent : sur Windows, le journal de LGPI est suivi tout seul (voir robot-lgpi.ts) — il ne
   * dit rien tant qu'aucune demande au robot n'y passe. « aucun » l'éteint ; un fichier + une expression (robot.ts) reste possible.
   */
  robot?: RobotConfig | LgpiRobotConfig | { kind: "aucun" };
  /** La fenêtre d'avis : où elle se pose (« milieu-droite » par défaut) et combien de secondes elle reste avant de se ranger. */
  affichage?: { position?: NoticePosition; secondes?: number; ancienne?: boolean; fenetre?: "ile" | "banniere" | "classique"; miseAJourAuto?: boolean };
};

/** Ce que l'agent constate et que PharmaBoost doit montrer ; vide quand tout va bien. */
let notice: string | null = null;

function log(message: string): void {
  const line = `${new Date().toISOString()} ${message}`;
  console.log(line);
  try {
    mkdirSync(dirname(LOG_PATH), { recursive: true });
    if (existsSync(LOG_PATH) && statSync(LOG_PATH).size > LOG_MAX_BYTES) renameSync(LOG_PATH, `${LOG_PATH}.1`);
    appendFileSync(LOG_PATH, `${line}\n`);
  } catch {
    // Le journal est une commodité : sans lui, l'agent continue.
  }
}

function setNotice(value: string | null): void {
  if (value !== notice) log(value ? `À signaler : ${value}` : "Plus rien à signaler.");
  notice = value;
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function readConfig(): Config | null {
  if (!existsSync(CONFIG_PATH)) return null;
  return JSON.parse(readFileSync(CONFIG_PATH, "utf8")) as Config;
}

function writeConfig(config: Config): void {
  mkdirSync(dirname(CONFIG_PATH), { recursive: true });
  writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2));
}

async function api(config: Pick<Config, "serverUrl" | "agentKey">, path: string, init: RequestInit): Promise<Response> {
  return fetch(`${config.serverUrl.replace(/\/$/, "")}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${config.agentKey}`, "X-Agent-Version": VERSION, ...(init.headers ?? {}) },
  });
}

/**
 * L'appairage d'un POSTE DE CAISSE : le code à six chiffres donné par
 * PharmaBoost (Stock → Connecter mon logiciel → Postes de caisse) devient la
 * clé de ce poste, une seule fois. Le poste n'envoie que les bips de la
 * douchette et un signe de vie par minute.
 */
async function pairPost(): Promise<void> {
  const paired = await requestPostPairing(arg("poste") ?? "", arg("serveur") ?? "https://pharmaboost.app", arg("lgo") ?? "lgpi");
  log(`Poste ${paired.postLabel || hostname()} relié à ${paired.pharmacyName || "l'officine"}. Configuration écrite dans ${CONFIG_PATH}.`);
}

/** Le serveur a répondu non (code expiré ou inconnu) ou n'a pas pu être joint : l'installateur Windows ne dit pas la même chose dans les deux cas. */
class PairingError extends Error {
  constructor(message: string, readonly kind: "refused" | "unreachable") {
    super(message);
    this.name = "PairingError";
  }
}

async function requestPostPairing(code: string, serverUrl: string, lgo: string): Promise<{ pharmacyName: string; postLabel: string }> {
  let response: Response;
  try {
    response = await fetch(`${serverUrl.replace(/\/$/, "")}/api/agent/pair`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, role: "poste", hostname: hostname(), version: VERSION }),
    });
  } catch (error) {
    throw new PairingError(`PharmaBoost est injoignable (${error instanceof Error ? error.message : String(error)}).`, "unreachable");
  }
  const body = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string; agentKey?: string; pharmacyName?: string; postLabel?: string };
  if (!response.ok || !body.ok || !body.agentKey) {
    throw new PairingError(body.error ?? `Appairage refusé (HTTP ${response.status}).`, response.status >= 500 ? "unreachable" : "refused");
  }
  const pharmacyName = body.pharmacyName ?? "";
  const postLabel = body.postLabel ?? "";
  writeConfig({ serverUrl, agentKey: body.agentKey, role: "poste", lgo, exportPath: null, scansPath: null, intervalSeconds: 300, pharmacyName, postLabel });
  return { pharmacyName, postLabel };
}

/**
 * Le dernier geste de l'installateur Windows (PharmaBoost-Installation-<jeton>.exe) :
 * relier ce poste. Le jeton vient du nom du fichier téléchargé, ou d'un code
 * saisi (`--code`) quand le fichier a été renommé. Le résultat est un code de
 * sortie (voir installer.ts) : l'installateur écrit lui-même le message.
 */
async function installFromInstaller(): Promise<number> {
  const code = resolveInstallCode({ fileName: arg("installer"), typed: arg("code") });
  if (!code) {
    log("Installation : aucun code d'installation dans le nom du fichier, et aucun code saisi.");
    return INSTALLER_EXIT.noCode;
  }
  try {
    const paired = await requestPostPairing(code, arg("serveur") ?? "https://pharmaboost.app", arg("lgo") ?? "lgpi");
    log(`Installation : poste ${paired.postLabel || hostname()} relié à ${paired.pharmacyName || "l'officine"}.`);
    return INSTALLER_EXIT.ok;
  } catch (error) {
    log(`Installation : ${error instanceof Error ? error.message : String(error)}`);
    return error instanceof PairingError && error.kind === "unreachable" ? INSTALLER_EXIT.unreachable : INSTALLER_EXIT.refused;
  }
}

async function sendScan(config: Config, code: string, scannedAt: string, expiresOn?: string | null): Promise<void> {
  // Le client suivant est bipé pendant le compte à rebours de la vente validée dans LGPI : elle se termine d'abord, pour que
  // ce bip ouvre bien une nouvelle vente.
  if (validatedSale) await finishValidated(validatedSale);
  const response = await api(config, "/api/agent/scans", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    // La péremption de la boîte (Datamatrix) part avec le bip : le serveur prévient si la boîte est périmée.
    body: JSON.stringify({ code, post: hostname(), scannedAt, ...(expiresOn ? { expiresOn } : {}) }),
  });
  const body = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string; drugName?: string; reference?: string; lineCount?: number; prescriptionId?: string; adviceSold?: boolean };
  if (response.status === 401) throw new Error("clé du poste révoquée");
  if (response.status === 422) {
    log(`Bip ignoré (${code}) : ${body.error ?? "code inconnu"}`);
    return;
  }
  if (!response.ok || !body.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
  log(`Bip ${code} → ${body.drugName ?? "?"} (${body.reference ?? "?"}, ${body.lineCount ?? "?"} ligne(s))${body.adviceSold ? " : conseil de la vente, passé en Vendu" : ""}.`);
  lastScanAt = Date.now();
  // Un conseil bipé : la bannière revient à la vente, où il passe en « Vendu » ; aucune analyse n'est relancée.
  if (body.adviceSold) notices.adviceScanned();
  // La fenêtre d'avis se prépare pendant que le serveur analyse : le conseil n'attend pas sa compilation.
  notices.warmUp();
  if (body.prescriptionId) watchPrescription(body.prescriptionId);
}

/** La vente que LGPI a validée et que la bannière termine après son compte à rebours (e-mail du bilan). */
let validatedSale: string | null = null;
/** Au-delà, l'agent termine lui-même une vente validée que la bannière n'a pas terminée (île ancienne, plantage). */
const VALIDATED_FALLBACK_MS = 90_000;

/**
 * La validation d'une vente se lit en DEUX signaux (vente coupée en cinq sur POSTE3 le 16 oct. 2026 : la ligne du journal
 * revient aussi pendant une vente sur ordonnance) :
 *  1. la ligne « … par type de facturation - ok » du journal de LGPI (robot-lgpi.ts, isSaleValidatedLine) ;
 *  2. PUIS, dans la minute, l'écran de facturation de LGPI qui se ferme (le titre de sa fenêtre perd « (Facturation »,
 *     lu par le crochet de la douchette).
 * Un seul des deux ne termine rien. Sans titre lisible, la fin automatique ne se fait jamais : « Terminer la vente » et la
 * minute sans bip restent.
 */
const validation = new SaleValidationWatch(() => onSaleValidated());
const onValidationLine = (at: number) => validation.line(at);
const onLgpiBilling = (open: boolean | null, at: number) => validation.billingState(open, at);

/**
 * LGPI a validé une vente sur ce poste (« FIN Valider ») : c'est la fin de la vente PharmaBoost ouverte. La bannière propose
 * l'e-mail du bilan avec un compte à rebours, puis la termine ; sans île, l'agent la termine tout de suite.
 */
function onSaleValidated(): void {
  // La vente LGPI est vraiment validée (journal PUIS écran de facturation fermé) : la suivante repart d'une liste vide. La seule
  // ligne du journal ne suffit pas — elle revient pendant la saisie d'une ordonnance, et vidait la liste en pleine vente.
  resetLgpiLines?.();
  const saleId = watched?.prescriptionId;
  const config = activeConfig;
  if (!saleId || !config) return;
  log(`LGPI a validé la vente : fin de la vente PharmaBoost ${saleId}.`);
  validatedSale = saleId;
  if (!notices.saleValidated(saleId)) {
    void finishValidated(saleId);
    return;
  }
  setTimeout(() => { if (validatedSale === saleId) void finishValidated(saleId); }, VALIDATED_FALLBACK_MS);
}

/**
 * Une ligne supprimée dans LGPI (touche Suppr) : la boîte quitte aussi la vente PharmaBoost ouverte, ou le conseil bipé
 * repasse « À proposer » (diagnostic de POSTE5, 16 oct. 2026). Le serveur ne retire que ce qui correspond à ce code.
 */
function onLgpiLineRemoved(code: string, _at: number, info?: { line: number; known: number }): void {
  const saleId = watched?.prescriptionId;
  const config = activeConfig;
  if (!saleId || !config) return;
  void (async () => {
    try {
      const result = await postJson<{ ok: boolean; action?: string; remaining?: number; error?: string }>(config, "/api/agent/conseil/retirer-code", { prescription: saleId, code, line: info?.line ?? null, known: info?.known ?? null });
      log(
        result.body?.ok
          ? result.body.action === "advice_undone"
            ? "Ligne supprimée dans LGPI : le conseil repasse « À proposer »."
            : `Ligne supprimée dans LGPI : la boîte quitte la vente (${result.body.remaining ?? "?"} restante(s)).`
          : `Ligne supprimée dans LGPI : rien à retirer (${result.body?.error ?? `HTTP ${result.status}`}).`,
      );
      if (result.body?.ok) {
        if (watched) watched.lastChange = Date.now();
        await refreshNow(config, {});
      }
    } catch (error) {
      log(`Ligne supprimée dans LGPI : ${error instanceof Error ? error.message : String(error)}`);
    }
  })();
}

/** La vente abandonnée dans LGPI : la vente PharmaBoost ouverte est annulée, la bannière se ferme. */
function onLgpiSaleAbandoned(): void {
  const saleId = watched?.prescriptionId;
  const config = activeConfig;
  if (!saleId || !config) return;
  void (async () => {
    try {
      const result = await postJson<{ ok: boolean; error?: string }>(config, "/api/agent/conseil/abandon", { prescription: saleId });
      log(result.body?.ok ? `Vente abandonnée dans LGPI : la vente PharmaBoost ${saleId} est annulée.` : `Vente abandonnée dans LGPI : ${result.body?.error ?? `HTTP ${result.status}`}.`);
      if (result.body?.ok) {
        if (validatedSale === saleId) validatedSale = null;
        notices.remove(saleId);
        if (watched?.prescriptionId === saleId) watched = null;
      }
    } catch (error) {
      log(`Vente abandonnée dans LGPI : ${error instanceof Error ? error.message : String(error)}`);
    }
  })();
}

/** La remise à zéro de la liste des lignes de la vente LGPI (robot-lgpi.ts) : seulement à la vraie fin d'une vente. */
let resetLgpiLines: (() => void) | null = null;
/** Un passage de douchette : la ligne qu'il ajoute à la vente LGPI (pour savoir quelle boîte une suppression désigne). */
let noteLgpiScan: ((code: string, at: number) => void) | null = null;

/** Termine une vente validée dans LGPI, une seule fois. */
async function finishValidated(saleId: string): Promise<void> {
  if (validatedSale !== saleId) return;
  validatedSale = null;
  if (watched?.prescriptionId !== saleId) return;
  await handleAction({ kind: "finish", saleId });
}

/** Le dernier bip envoyé au serveur : on ne remplace jamais l'agent dans les secondes qui suivent (voir self-update.ts). */
let lastScanAt: number | null = null;

/**
 * Mise à jour automatique : toutes les deux minutes, l'agent demande à PharmaBoost s'il existe une version plus récente ;
 * si oui et si personne n'est en train de vendre, il la pose et s'arrête — l'icône le relance aussitôt. Plus jamais
 * « quitter puis rouvrir PharmaBoost » après une publication.
 */
let nextUpdateCheck = Date.now() + 45_000;
/** La nouvelle version est posée sur le disque mais une vente était en cours : on redémarre au premier moment calme. */
let restartWhenIdle = false;
async function checkForUpdate(config: Config, scans: { size: number }): Promise<void> {
  // Une vente restée ouverte sans rien faire depuis dix minutes (« Vente terminée » oublié) ne bloque pas la mise à jour.
  const sessionActive = () => watched !== null && Date.now() - watched.lastChange < SESSION_IDLE_MS;
  const idle = () => canUpdateNow({ watching: sessionActive(), queuedScans: scans.size, lastScanAt, pendingNotices: sessionActive() ? notices.ids().length : 0, now: Date.now() });
  const restart = () => {
    log("Mise à jour automatique : redémarrage de l'agent.");
    notices.stop();
    process.exit(0);
  };
  if (restartWhenIdle && idle()) restart();
  if (Date.now() < nextUpdateCheck) return;
  nextUpdateCheck = Date.now() + UPDATE_CHECK_EVERY_MS;
  const agentPath = process.argv[1];
  if (!isInstalledAgent(agentPath, CONFIG_PATH) || config.affichage?.miseAJourAuto === false) return;
  const result = await selfUpdate({ serverUrl: config.serverUrl, agentPath });
  if (result.status === "failed") log(`Mise à jour automatique impossible : ${result.detail}`);
  if (result.status !== "updated") return;
  log(`Mise à jour automatique : ${result.detail}.`);
  if (idle()) restart();
  // Une vente est en cours : le nouveau fichier est en place, l'agent actuel continue, et s'arrêtera au premier moment calme.
  restartWhenIdle = true;
  log("Elle prendra effet dès qu'aucune vente n'est en cours.");
}

/** Les photos des produits conseillés, gardées à côté de la configuration. */
const IMAGES_DIR = join(dirname(CONFIG_PATH), "avis-images");

/**
 * Le centre d'avis : la fenêtre de la vente, ouverte du premier bip à « Vente terminée », mise à jour sur
 * place, qui ne reprend jamais le clavier (sauf le champ e-mail du patient, sur un clic). La bannière est la fenêtre du poste ; si elle ne démarre pas, l'ancienne fenêtre prend le relais.
 */
const notices = new NoticeCenter({
  configDir: dirname(CONFIG_PATH),
  log: (message) => log(message),
  legacyShow: (content) => showToast(dirname(CONFIG_PATH), content, log),
  onAction: (action) => { void handleAction(action); },
});

/** Applique les réglages du poste (durée, endroit) ; une valeur inconnue est ignorée, jamais une panne. */
function applyDisplayPreferences(config: Config): void {
  const wanted = config.affichage;
  notices.configure({
    seconds: typeof wanted?.secondes === "number" ? wanted.secondes : DEFAULT_NOTICE_SECONDS,
    // Sans réglage du poste, chaque fenêtre garde sa place par défaut : la bannière en haut à droite, l'ancienne fenêtre à mi-hauteur.
    ...(wanted?.position && (POSITIONS as readonly string[]).includes(wanted.position) ? { position: wanted.position } : {}),
    legacy: wanted?.ancienne === true,
    // L'île par défaut ; « banniere » (GDI+) ou « classique » restent possibles en une ligne de configuration.
    window: wanted?.fenetre === "classique" ? ("classique" as const) : wanted?.fenetre === "banniere" ? ("banniere" as const) : ("ile" as const),
    serverUrl: config.serverUrl,
    postLabel: config.postLabel ?? "",
  });
}
/** Une vente reste suivie, fenêtre ouverte, jusqu'à « Vente terminée » — avec un plafond de trois heures si on l'oublie. */
const SESSION_MAX_MS = 3 * 60 * 60_000;
/** Sans rien de nouveau depuis dix minutes, la vente n'empêche plus la mise à jour de l'agent. */
const SESSION_IDLE_MS = 10 * 60_000;
/** Sans rien de nouveau depuis trois minutes, on interroge le serveur moins souvent. */
const SESSION_CALM_MS = 3 * 60_000;

/** La vente que ce poste vient d'ouvrir ou de compléter, dont la fenêtre est ouverte. */
let watched: { prescriptionId: string; since: number; lastChange: number; shownSignature: string | null; body: NoticeBody | null; images: Map<string, string> } | null = null;
/** La configuration en cours, pour les gestes du pharmacien dans la fenêtre. */
let activeConfig: Config | null = null;

function watchPrescription(prescriptionId: string): void {
  const same = watched?.prescriptionId === prescriptionId;
  if (watched && !same) notices.forget(watched.prescriptionId);
  const now = Date.now();
  watched = { prescriptionId, since: same ? watched!.since : now, lastChange: now, shownSignature: same ? watched!.shownSignature : null, body: same ? watched!.body : null, images: same ? watched!.images : new Map() };
}

/**
 * L'avis de comptoir : dès que l'analyse de la vente bipée est prête, la fenêtre s'ouvre par-dessus le LGO et y reste, mise à
 * jour à chaque changement (un bip de plus, une réponse), jusqu'à « Vente terminée ». Une fois par état : sans changement
 * d'empreinte, rien n'est redessiné.
 */
async function pollNotice(config: Config): Promise<void> {
  await dropClosedNotices(config);
  // La vente suivie, tenue en local : « Vente terminée » peut l'effacer pendant qu'on attend le serveur (l'erreur « Cannot read
  // properties of null » du fichier de suivi de POSTE5, 22 oct. 2026).
  const current = watched;
  if (!current) return;
  const saleId = current.prescriptionId;
  if (Date.now() - current.since > SESSION_MAX_MS) { notices.remove(saleId); if (watched === current) watched = null; return; }
  const response = await api(config, `/api/agent/conseil?prescription=${encodeURIComponent(saleId)}`, { method: "GET" });
  if (response.status === 404) { if (watched === current) watched = null; return; }
  if (!response.ok) return;
  const body = (await response.json()) as NoticeBody;
  if (!body.ok || watched !== current) return;
  if (body.state === "CLOSED") { notices.remove(saleId); watched = null; return; }
  if (body.state !== "READY" || body.signature === current.shownSignature) return;
  current.shownSignature = body.signature;
  current.lastChange = Date.now();
  applyDisplayPreferences(config);
  await showBody(config, saleId, body, {});
  log(`Avis affiché : ${body.subject} — ${body.alerts.length} alerte(s), ${(body.items ?? []).length || body.advice.length} conseil(s).`);
}

/** Dessine la vente à partir de la réponse du serveur ; les photos déjà connues tout de suite, les autres ensuite, sur place. */
async function showBody(config: Config, prescriptionId: string, body: NoticeBody, extras: { emailError?: string; problem?: string }): Promise<void> {
  const current = watched?.prescriptionId === prescriptionId ? watched : null;
  if (current) current.body = body;
  const known = current ? current.images : new Map<string, string>();
  const missing: { imageUrl: string; source: string }[] = [];
  for (const item of body.items ?? []) {
    const source = imageSource(item.imageUrl, config.serverUrl);
    if (!item.imageUrl || !source || known.has(item.imageUrl)) continue;
    const hit = cachedImage(IMAGES_DIR, source);
    if (hit) known.set(item.imageUrl, hit);
    else missing.push({ imageUrl: item.imageUrl, source });
  }
  notices.show(buildHostEntry({ prescriptionId, serverUrl: config.serverUrl, body, images: known, ...extras }));
  if (missing.length > 0) void completeImages(config, prescriptionId, body, known, missing);
}

/** Télécharge les photos manquantes, puis remet à jour la fenêtre : jamais un retard ni une erreur pour l'avis. */
async function completeImages(config: Config, prescriptionId: string, body: NoticeBody, known: Map<string, string>, missing: { imageUrl: string; source: string }[]): Promise<void> {
  let added = 0;
  for (const { imageUrl, source } of missing) {
    const path = await fetchImage(source, config.serverUrl, IMAGES_DIR);
    if (path) { known.set(imageUrl, path); added += 1; }
  }
  // La vente a pu changer pendant le téléchargement : on ne redessine que si c'est encore la même.
  if (added > 0 && watched?.prescriptionId === prescriptionId && watched.body === body) notices.show(buildHostEntry({ prescriptionId, serverUrl: config.serverUrl, body, images: known }));
}

/** Rafraîchit la fenêtre depuis le serveur tout de suite (après un geste), sans attendre le prochain tour. */
async function refreshNow(config: Config, extras: { emailError?: string; problem?: string } = {}): Promise<void> {
  if (!watched) return;
  const prescriptionId = watched.prescriptionId;
  const response = await api(config, `/api/agent/conseil?prescription=${encodeURIComponent(prescriptionId)}`, { method: "GET" });
  if (!response.ok) return;
  const body = (await response.json()) as NoticeBody;
  if (!body.ok || body.state !== "READY" || watched?.prescriptionId !== prescriptionId) return;
  watched.shownSignature = body.signature;
  watched.lastChange = Date.now();
  await showBody(config, prescriptionId, body, extras);
}

async function postJson<T>(config: Config, path: string, payload: Record<string, unknown>): Promise<{ status: number; body: T | null }> {
  const response = await api(config, path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  return { status: response.status, body: (await response.json().catch(() => null)) as T | null };
}

type FinishBody = { ok: boolean; error?: string; proposed: number; sold: number; notSold: number; unanswered: number; soldToday: number | null; report: "SENT" | "SIMULATED" | "FAILED" | "NONE" };

/**
 * Ce que le pharmacien fait dans la fenêtre part au serveur. Rien n'est supposé : si le serveur refuse ou ne répond pas,
 * la fenêtre est redessinée d'après ce que le serveur sait vraiment, avec une ligne qui le dit.
 */
async function handleAction(action: HostAction): Promise<void> {
  const config = activeConfig;
  if (config && action.kind === "open_space") {
    if (await openSpace(config, "à la demande")) markSpaceLinked(dirname(CONFIG_PATH), config.agentKey);
    return;
  }
  if (config && action.kind === "open_sale") {
    // Un conseil de l'île, lu en entier : la page de la vente dans le navigateur du PC. L'adresse est réécrite à partir
    // du serveur de l'agent ; une autre adresse n'ouvre rien.
    const url = saleAdviceUrl(config.serverUrl, action.url);
    if (!url) log("Conseil : adresse refusée (autre serveur ou autre page) — rien n'est ouvert.");
    else log(openInBrowser(url) ? "Conseil : page de la vente ouverte dans le navigateur de ce PC." : "Conseil : le navigateur n'a pas pu être lancé.");
    return;
  }
  if (config && action.kind === "ask") {
    // « Demander un conseil » sur la bannière, sans scan : le serveur répond comme pour une vente bipée, montrée telle quelle.
    try {
      const result = await postJson<{ ok: boolean; id?: string; notice?: NoticeBody; error?: string }>(config, "/api/agent/demande", { texte: action.text });
      if (result.body?.ok && result.body.id && result.body.notice) {
        log(`Demande du comptoir : ${result.body.notice.items?.length ?? 0} conseil(s).`);
        await showBody(config, result.body.id, result.body.notice, {});
      } else log(`Demande du comptoir refusée : ${result.body?.error ?? `HTTP ${result.status}`}.`);
    } catch (error) {
      log(`Demande du comptoir impossible : ${error instanceof Error ? error.message : String(error)}.`);
    }
    return;
  }
  if (config && action.kind === "help") {
    // « Aide » : la question part au serveur, la réponse revient dans l'onglet Aide de l'île.
    try {
      const result = await postJson<{ ok: boolean; answer?: string; error?: string }>(config, "/api/agent/aide", { question: action.question, conseil: action.advice, vente: action.saleId });
      if (result.body?.ok && result.body.answer) notices.help(action.saleId, action.question, result.body.answer);
      else notices.help(action.saleId, action.question, "", result.body?.error ?? "L'aide n'a pas pu répondre.");
    } catch (error) {
      notices.help(action.saleId, action.question, "", "L'aide n'a pas pu répondre (réseau).");
      log(`Aide impossible : ${error instanceof Error ? error.message : String(error)}.`);
    }
    return;
  }
  if (config && action.kind === "question") {
    // La question libre, bannière au repos (fondateur, 7 déc. 2026) : la réponse lue dans VIDAL par le serveur.
    try {
      const result = await postJson<{ ok: boolean; kind?: string; answer?: string; sources?: string[]; error?: string }>(config, "/api/agent/question", { question: action.text });
      if (result.body?.ok) notices.vidal(action.text, { kind: result.body.kind, answer: result.body.answer, sources: result.body.sources });
      else notices.vidal(action.text, { error: result.body?.error ?? "VIDAL n'a pas pu répondre." });
    } catch (error) {
      notices.vidal(action.text, { error: "VIDAL n'a pas pu répondre (réseau)." });
      log(`Question VIDAL impossible : ${error instanceof Error ? error.message : String(error)}.`);
    }
    return;
  }
  if (config && action.kind === "fiche") {
    // La fiche VIDAL d'un produit cliqué sur l'île (fondateur, 7 déc. 2026) : seul le nom du produit part au serveur.
    try {
      const result = await postJson<{ ok: boolean; fiche?: unknown; error?: string }>(config, "/api/agent/fiche", { nom: action.name });
      if (result.body?.ok && result.body.fiche) notices.fiche(action.saleId, action.name, result.body.fiche);
      else notices.fiche(action.saleId, action.name, null, result.body?.error ?? "Fiche VIDAL indisponible.");
    } catch (error) {
      notices.fiche(action.saleId, action.name, null, "Fiche VIDAL indisponible (réseau).");
      log(`Fiche VIDAL impossible : ${error instanceof Error ? error.message : String(error)}.`);
    }
    return;
  }
  if (config && action.kind === "bilan_qr") {
    // Le bilan par QR code (fondateur, 5 nov. 2026) : le serveur chiffre le bilan et rend le lien, que l'île montre en QR code.
    try {
      const result = await postJson<{ ok: boolean; url?: string; error?: string }>(config, "/api/agent/conseil/bilan-qr", { prescription: action.saleId });
      if (result.body?.ok && result.body.url) notices.bilan(action.saleId, result.body.url);
      else notices.bilan(action.saleId, "", result.body?.error ?? "Le bilan n'a pas pu être préparé.");
    } catch (error) {
      notices.bilan(action.saleId, "", "Le bilan n'a pas pu être préparé (réseau).");
      log(`Bilan QR impossible : ${error instanceof Error ? error.message : String(error)}.`);
    }
    return;
  }
  if (!config || action.kind === "view" || action.kind === "open_space" || action.kind === "open_sale" || action.kind === "ask" || action.kind === "help" || action.kind === "bilan_qr" || action.kind === "fiche" || action.kind === "question") return;
  if (watched) watched.lastChange = Date.now();
  try {
    if (action.kind === "sold" || action.kind === "not_sold" || action.kind === "undo") {
      const outcome = action.kind === "sold" ? "SOLD" : action.kind === "not_sold" ? "NOT_SOLD" : "NONE";
      const result = await postJson<{ ok: boolean; error?: string }>(config, "/api/agent/conseil/decision", { prescription: action.saleId, recommendation: action.adviceId, outcome });
      log(`Conseil ${action.adviceId} → ${outcome} : ${result.body?.ok ? "enregistré" : (result.body?.error ?? `HTTP ${result.status}`)}.`);
      await refreshNow(config, result.body?.ok ? {} : { problem: result.body?.error ?? "La réponse n'a pas pu être enregistrée." });
    } else if (action.kind === "answer") {
      const result = await postJson<{ ok: boolean; error?: string }>(config, "/api/agent/conseil/question", { prescription: action.saleId, node: action.node, choice: action.choice });
      log(`Question ${action.node} → ${action.choice} : ${result.body?.ok ? "enregistré" : (result.body?.error ?? `HTTP ${result.status}`)}.`);
      await refreshNow(config, result.body?.ok ? {} : { problem: result.body?.error ?? "La réponse n'a pas pu être enregistrée." });
    } else if (action.kind === "email" || action.kind === "email_remove") {
      const email = action.kind === "email" ? action.email : null;
      const result = await postJson<{ ok: boolean; error?: string }>(config, "/api/agent/conseil/email", { prescription: action.saleId, email, consent: email !== null });
      log(email ? `E-mail du patient : ${result.body?.ok ? "enregistré (avec son accord)" : (result.body?.error ?? `HTTP ${result.status}`)}.` : "E-mail du patient retiré.");
      await refreshNow(config, result.body?.ok ? {} : { emailError: result.body?.error ?? "L'adresse n'a pas pu être enregistrée." });
    } else if (action.kind === "served") {
      // La vente est peut-être déjà terminée : l'attribution vaut quand même, et la fenêtre n'a rien à redessiner.
      const result = await postJson<{ ok: boolean; error?: string }>(config, "/api/agent/conseil/servi", { prescription: action.saleId, user: action.userId });
      log(`Vente attribuée (qui a servi) : ${result.body?.ok ? "enregistré" : (result.body?.error ?? `HTTP ${result.status}`)}.`);
    } else if (action.kind === "remove_line") {
      const result = await postJson<{ ok: boolean; remaining?: number; error?: string }>(config, "/api/agent/conseil/retirer", { prescription: action.saleId, line: action.lineId });
      log(`Boîte retirée de la vente : ${result.body?.ok ? `${result.body.remaining ?? "?"} restante(s)` : (result.body?.error ?? `HTTP ${result.status}`)}.`);
      await refreshNow(config, result.body?.ok ? {} : { problem: result.body?.error ?? "La boîte n'a pas pu être retirée." });
    } else if (action.kind === "split_line") {
      // « C'est un autre client ? » : la boîte ouvre une nouvelle vente, la précédente se termine ; la fenêtre suit la nouvelle.
      const result = await postJson<{ ok: boolean; prescriptionId?: string; reference?: string; error?: string }>(config, "/api/agent/conseil/separer", { prescription: action.saleId, line: action.lineId });
      log(`Boîte séparée (client suivant) : ${result.body?.ok ? `nouvelle vente ${result.body.reference ?? "?"}` : (result.body?.error ?? `HTTP ${result.status}`)}.`);
      if (result.body?.ok && result.body.prescriptionId) {
        notices.remove(action.saleId);
        watchPrescription(result.body.prescriptionId);
        await pollNotice(config);
      } else {
        await refreshNow(config, { problem: result.body?.error ?? "La boîte n'a pas pu être séparée." });
      }
    } else if (action.kind === "finish") {
      if (validatedSale === action.saleId) validatedSale = null;
      const emailWasSaved = watched?.body?.followUp?.emailSaved === true;
      const result = await postJson<FinishBody>(config, "/api/agent/conseil/terminer", { prescription: action.saleId });
      if (result.body?.ok) {
        log(`Vente terminée : ${result.body.sold} vendu(s), ${result.body.notSold} non vendu(s), ${result.body.unanswered} sans réponse ; bilan : ${result.body.report}.`);
        notices.done(buildDoneInfo({ saleId: action.saleId, result: result.body, emailWasSaved }));
        if (watched?.prescriptionId === action.saleId) watched = null;
      } else {
        log(`Vente terminée impossible : ${result.body?.error ?? `HTTP ${result.status}`}.`);
        await refreshNow(config, { problem: "La fin de la vente n'a pas pu être enregistrée. Réessayez dans un instant." });
      }
    }
  } catch (error) {
    log(`Action ${action.kind} : ${error instanceof Error ? error.message : String(error)}`);
    await refreshNow(config, { problem: "Pas de connexion à PharmaBoost : ce geste n'a pas été enregistré." }).catch(() => undefined);
  }
}

let lastClosedCheck = 0;

/**
 * Les conseils rangés près de l'horloge ne doivent pas survivre à leur vente : toutes les trente secondes, on
 * demande au serveur si elles sont encore ouvertes, et on retire celles qui ne le sont plus.
 */
async function dropClosedNotices(config: Config): Promise<void> {
  if (Date.now() - lastClosedCheck < 30_000) return;
  lastClosedCheck = Date.now();
  for (const id of notices.ids()) {
    if (watched?.prescriptionId === id) continue;
    const response = await api(config, `/api/agent/conseil?prescription=${encodeURIComponent(id)}`, { method: "GET" });
    if (response.status === 404) { notices.remove(id); continue; }
    if (!response.ok) continue;
    const state = ((await response.json().catch(() => ({}))) as { state?: string }).state;
    if (state === "CLOSED") notices.remove(id);
  }
}

/**
 * Le signe de vie du poste rapporte aussi ses réglages : le dossier d'export
 * du stock que PharmaBoost lui a confié, et une éventuelle demande de mise à
 * jour immédiate (« Mettre à jour maintenant » dans PharmaBoost). Il dit aussi
 * la fenêtre réellement affichée (île, bannière, ancienne fenêtre, notification) :
 * le navigateur lié à ce poste ne dessine pas un second robot seulement si la
 * fenêtre du poste en dessine un. En retour : le robot de la personne connectée, et son prénom (le bonjour du matin).
 */
async function postHeartbeat(config: Config): Promise<{ exportPath: string | null; syncRequestedAt: string | null; robotLook: number | null; firstName: string; postLabel: string | null; score: unknown }> {
  const response = await api(config, "/api/agent/heartbeat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ version: VERSION, hostname: hostname(), notice, fenetre: notices.displayedWindow() }),
  });
  if (response.status === 401) throw new Error("clé du poste révoquée");
  // Un serveur en panne (502, 503) n'est pas un signe de vie : l'icône du poste doit dire « hors ligne », pas « relié ».
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const body = (await response.json().catch(() => ({}))) as { exportPath?: string | null; syncRequestedAt?: string | null; robotLook?: number | null; firstName?: unknown; postLabel?: unknown; score?: unknown };
  const postLabel = typeof body.postLabel === "string" ? body.postLabel.replace(/[\r\n]+/g, " ").trim().slice(0, 60) || null : null;
  return { exportPath: body.exportPath ?? null, syncRequestedAt: body.syncRequestedAt ?? null, robotLook: typeof body.robotLook === "number" ? body.robotLook : null, firstName: cleanFirstName(body.firstName), postLabel, score: body.score && typeof body.score === "object" ? body.score : null };
}

/**
 * « Ouvrir mon espace PharmaBoost » (voir space-link.ts) : PharmaBoost donne un lien à usage unique (10 minutes) pour CE
 * poste, ouvert aussitôt dans le navigateur par défaut du PC. Le navigateur est alors lié au poste : la personne qui s'y
 * connecte prend le comptoir, sans rien choisir. Vrai si le navigateur a été lancé.
 */
async function openSpace(config: Config, why: string): Promise<boolean> {
  try {
    const response = await api(config, "/api/agent/espace", { method: "POST" });
    const body = (await response.json().catch(() => ({}))) as { ok?: boolean; jeton?: unknown; error?: string };
    if (!response.ok || !body.ok) {
      log(`Espace PharmaBoost (${why}) : lien refusé (${body.error ?? `HTTP ${response.status}`}).`);
      return false;
    }
    const url = spaceUrl(config.serverUrl, body.jeton);
    if (!url) {
      log(`Espace PharmaBoost (${why}) : adresse refusée (serveur non sûr ou jeton illisible) — rien n'est ouvert.`);
      return false;
    }
    const opened = openInBrowser(url);
    log(opened ? `Espace PharmaBoost (${why}) : ouvert dans le navigateur de ce PC.` : `Espace PharmaBoost (${why}) : le navigateur n'a pas pu être lancé.`);
    return opened;
  } catch (error) {
    log(`Espace PharmaBoost (${why}) : ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
}

/** Le poste de caisse : écouter la douchette, envoyer chaque bip, donner signe de vie, et relire l'export de stock si on le lui a confié. */
async function runPost(config: Config): Promise<void> {
  log(`PharmaBoost Connect ${VERSION} — poste de caisse ${hostname()} — journal : ${LOG_PATH}`);
  // La bannière apparaît dès l'ouverture de Windows (l'agent démarre à l'ouverture de session) : « En attente de scan… ».
  applyDisplayPreferences(config);
  notices.warmUp();
  // Les bips en file, vidangés un par un et dans l'ordre. Ceux qui n'ont pas pu
  // partir (coupure Internet) attendent en tête et repartent au tour suivant.
  // La vidange est monofil (voir scan-queue.ts) : un bip lu pendant un envoi en
  // vol, ou un tour de la boucle qui tombe pendant l'envoi, ne renvoie jamais la
  // même boîte deux fois — le serveur compterait « 2 × » et baisserait le stock
  // deux fois. `config` est relue à chaque envoi : le poste la met à jour.
  const scans = createScanQueue((scan) => sendScan(config, scan.code, scan.scannedAt, scan.expiresOn));
  // Douchette et robot annoncent parfois la même boîte : elle ne compte qu'une fois (voir robot.ts).
  const dedupe = new CrossSourceDedupe();
  const accept = (source: "douchette" | "robot") => (code: string, at: number, expiresOn?: string | null) => {
    if (dedupe.isDuplicate(code, source, at)) {
      log(`${source === "robot" ? "Robot" : "Bip"} ${code} ignoré : déjà annoncé à l'instant par ${source === "robot" ? "la douchette" : "le robot"}.`);
      return;
    }
    // Un passage de douchette ajoute une ligne à la vente LGPI : l'agent la note, pour qu'une suppression sache quelle boîte elle retire.
    if (source === "douchette") noteLgpiScan?.(code, at);
    // La bannière réagit au bip tout de suite : « Scan détecté ! Analyse en cours… », avant même la réponse du serveur.
    notices.scanning();
    scans.push({ code, scannedAt: new Date(at).toISOString(), ...(expiresOn ? { expiresOn } : {}) });
    scans.flush().catch((error) => log(`Bip en attente : ${error instanceof Error ? error.message : String(error)}`));
  };
  startDouchette(dirname(CONFIG_PATH), { onScan: accept("douchette"), onStatus: (message) => log(message), onLgpiBilling });
  const lgpiSale = { onSaleValidated: onValidationLine, onLineRemoved: onLgpiLineRemoved, onSaleAbandoned: onLgpiSaleAbandoned, onSaleLinesReady: (lines: { reset: () => void; scanned: (code: string, at: number) => void }) => {
    resetLgpiLines = lines.reset;
    noteLgpiScan = lines.scanned;
  } };
  const robotHandlers = { onScan: accept("robot"), onStatus: (message: string) => log(message), ...lgpiSale };
  const robot = config.robot ?? (process.platform === "win32" ? ({ kind: "lgpi" } as const) : undefined);
  if (robot?.kind === "journal") startRobotJournal(robot, robotHandlers);
  else if (robot?.kind === "lgpi") startLgpiJournal(robot, robotHandlers);
  // La validation des ventes se lit dans le journal de LGPI même quand le robot est suivi autrement (ou pas du tout).
  if (process.platform === "win32" && robot?.kind !== "lgpi") startLgpiJournal({ kind: "lgpi" }, { onScan: () => undefined, onStatus: () => undefined, ...lgpiSale });
  // Le nouveau logo sur l'icône du logiciel, une fois, pour les postes installés avant lui.
  if (process.platform === "win32" && isInstalledAgent(process.argv[1], CONFIG_PATH)) void refreshAppIcon({ serverUrl: config.serverUrl, installDir: dirname(CONFIG_PATH), log });
  let lastHeartbeat = 0;
  let lastStockCheck = 0;
  let spaceAttempts = 0;
  // Le bonjour du robot (greeting.ts) : une fois par jour, au démarrage, dès que l'île est prête et qu'aucune vente n'est en cours.
  const startedAt = Date.now();
  let heartbeatOk = false;
  let firstName = "";
  let greetingDone = false;
  let handledSyncRequest: string | null = null;
  let forceSync = false;
  // L'état que l'icône près de l'horloge affiche : écrit à chaque signe de vie, réussi ou non.
  const reportState = (etat: PostState) =>
    writeStatus(CONFIG_PATH, { etat, at: new Date().toISOString(), version: VERSION, poste: config.postLabel || hostname(), officine: config.pharmacyName ?? null, notice });
  for (;;) {
    try {
      activeConfig = config;
      if (scans.size > 0) await scans.flush();
      await pollNotice(config);
      await checkForUpdate(config, scans);
      if (Date.now() - lastHeartbeat > 60_000) {
        let settings: Awaited<ReturnType<typeof postHeartbeat>>;
        try {
          settings = await postHeartbeat(config);
        } catch (error) {
          reportState(stateForFailure(error));
          // Nouvel essai dans 15 secondes plutôt qu'à chaque tour de boucle : une coupure ne remplit pas le journal.
          lastHeartbeat = Date.now() - 45_000;
          throw error;
        }
        reportState("ok");
        lastHeartbeat = Date.now();
        // Au démarrage (et donc après une mise à jour automatique), une fois par PC : le navigateur se lie à ce poste.
        // Jamais pendant une vente : rien ne s'ouvre par-dessus le logiciel de gestion devant un patient.
        const saleInProgress = !canUpdateNow({ watching: watched !== null, queuedScans: scans.size, lastScanAt, pendingNotices: notices.ids().length, now: Date.now() });
        if (shouldOpenSpaceAtStartup({ platform: process.platform, linked: isSpaceLinked(dirname(CONFIG_PATH), config.agentKey), saleInProgress, attempts: spaceAttempts })) {
          spaceAttempts += 1;
          if (await openSpace(config, "démarrage")) {
            markSpaceLinked(dirname(CONFIG_PATH), config.agentKey);
            spaceAttempts = Number.POSITIVE_INFINITY;
          }
        }
        // Le robot de la personne connectée à ce comptoir (couleur, accessoire), le même que dans son espace PharmaBoost ;
        // personne : le robot de la marque.
        notices.setRobotLook(settings.robotLook);
        // Le score du jour (barre d'objectif, rang) : la bannière le vérifie et l'affiche au repos.
        notices.setScore(settings.score);
        // Le nom du poste suit celui de PharmaBoost (le titulaire le renomme dans Paramètres) : retenu et montré par la bannière.
        if (settings.postLabel && settings.postLabel !== (config.postLabel ?? "")) {
          config = { ...config, postLabel: settings.postLabel };
          writeConfig(config);
          notices.setPostLabel(settings.postLabel);
          log(`Nom du poste : ${settings.postLabel}`);
        }
        heartbeatOk = true;
        firstName = settings.firstName;
        if (settings.exportPath !== (config.exportPath ?? null)) {
          config = { ...config, exportPath: settings.exportPath };
          writeConfig(config);
          log(settings.exportPath ? `Export de stock à surveiller : ${settings.exportPath}` : "Ce poste n'envoie plus de stock.");
          lastStockCheck = 0;
        }
        if (settings.syncRequestedAt && settings.syncRequestedAt !== handledSyncRequest) {
          handledSyncRequest = settings.syncRequestedAt;
          forceSync = true;
          lastStockCheck = 0;
        }
      }
      if (!greetingDone) {
        const configDir = dirname(CONFIG_PATH);
        if (greetedToday(configDir) || Date.now() - startedAt > GREETING_STARTUP_WINDOW_MS) greetingDone = true;
        else {
          const saleInProgress = !canUpdateNow({ watching: watched !== null, queuedScans: scans.size, lastScanAt, pendingNotices: notices.ids().length, now: Date.now() });
          if (shouldGreet({ greetedToday: false, islandReady: notices.canGreet(), saleInProgress, heartbeatOk, sinceStartMs: Date.now() - startedAt }) && notices.greet(greetingText(firstName))) {
            markGreeted(configDir);
            greetingDone = true;
            log(`Bonjour du robot montré dans l'île${firstName ? " (avec le prénom)" : ""}.`);
          }
        }
      }
      if (config.exportPath && Date.now() - lastStockCheck > CHECK_MS) {
        config = await syncStock(config, forceSync);
        forceSync = false;
        lastStockCheck = Date.now();
      }
    } catch (error) {
      log(`Erreur : ${error instanceof Error ? error.message : String(error)}`);
    }
    // Juste après un bip, tant que le conseil n'est pas arrivé : on redemande vite (le serveur attend lui-même le calme et analyse).
    // Aussi quelques secondes après une boîte ajoutée à une vente déjà affichée : la bannière se met à jour aussitôt.
    const waitingAdvice = watched !== null && ((watched.shownSignature === null && Date.now() - watched.since < 20_000) || Date.now() - watched.lastChange < 6_000);
    await new Promise((resolve) => setTimeout(resolve, watched ? (waitingAdvice ? 700 : Date.now() - watched.lastChange > SESSION_CALM_MS ? 8000 : 2000) : 3000));
  }
}

/**
 * Essai du branchement robot, sans rien envoyer ni rien écrire :
 *   --test-robot "<fichier>" --motif "article=(\\d{13})"
 * Lit la fin du fichier et affiche les codes produit que l'expression y trouve.
 */
function testRobot(): void {
  const path = arg("test-robot") ?? "";
  const result = dryRunRobotFile(path, arg("motif") ?? "");
  if (!result.ok) {
    console.log(result.error);
    process.exitCode = 1;
    return;
  }
  console.log(`${result.lines} ligne(s) lue(s), ${result.codes.length} code(s) produit trouvé(s).`);
  for (const code of result.codes.slice(0, 50)) console.log(`  ${code}`);
  if (result.codes.length === 0) console.log("Aucun code : l'expression ne correspond à rien, ou le fichier ne contient pas encore de dispensation.");
}

/** Branche le robot sur ce poste : --robot "<fichier>" --motif "<expression>". Écrit la configuration ; relancer l'icône PharmaBoost ensuite. */
function enableRobot(): void {
  const config = readConfig();
  if (!config || config.role !== "poste") {
    console.log("Ce poste n'est pas encore relié à PharmaBoost.");
    process.exitCode = 1;
    return;
  }
  const path = arg("robot") ?? "";
  const pattern = arg("motif") ?? "";
  const compiled = compileRobotPattern(pattern);
  if (!path || !compiled.ok) {
    console.log(!path ? "Indiquez le fichier à lire." : (compiled as { error: string }).error);
    process.exitCode = 1;
    return;
  }
  writeConfig({ ...config, robot: { kind: "journal", path, pattern } });
  console.log(`Robot branché : ${path}. Quittez PharmaBoost (icône près de l'horloge) puis relancez-le.`);
}

/** Allume ou éteint le suivi du robot par le journal de LGPI : --robot-lgpi / --robot-aucun. Relancer l'icône PharmaBoost ensuite. */
function setRobotLgpi(on: boolean): void {
  const config = readConfig();
  if (!config || config.role !== "poste") {
    console.log("Ce poste n'est pas encore relié à PharmaBoost.");
    process.exitCode = 1;
    return;
  }
  writeConfig({ ...config, robot: on ? { kind: "lgpi" } : { kind: "aucun" } });
  console.log(on ? "Suivi du robot (journal de LGPI) allumé." : "Suivi du robot éteint.");
  console.log("Quittez PharmaBoost (icône près de l'horloge) puis relancez-le.");
}

/** La vente d'exemple des essais d'affichage (aucune donnée réelle). */
const SAMPLE_ENTRY: HostEntry = {
  id: "essai",
  reference: "ESSAI",
  label: "Médicament détecté",
  subject: "DOLIPRANE 1000 mg · AMOXICILLINE 1 g",
  url: "https://pharmaboost.app/vente/nouvelle",
  signature: "essai",
  quiet: false,
  emailSaved: false,
  emailError: "",
  alerts: [],
  notes: [],
  questions: [{ node: "why", text: "Pourquoi le patient prend-il DOLIPRANE 1000 mg ?", multi: true, choices: [{ key: "FEVER", label: "Fièvre", selected: false }, { key: "HEADACHE", label: "Mal de tête", selected: false }, { key: "PAIN", label: "Douleur localisée", selected: true }, { key: "OTHER", label: "Autre raison", selected: false }] }],
  guidance: [],
  items: [
    { id: "essai-1", drug: "AMOXICILLINE 1 g", challenge: "Challenge Ultra-Levure", shortDate: "30/11/2026", outcome: "NONE", name: "ULTRA-LEVURE 200 mg 30 gélules", price: "8,90 €", reason: "Protéger la flore pendant l'antibiotique", availability: "IN_STOCK", quantity: "12", image: "" },
    { id: "essai-2", drug: "DOLIPRANE 1000 mg", challenge: "", shortDate: "", outcome: "NONE", name: "SÉRUM PHYSIOLOGIQUE 30 unidoses", price: "5,90 €", reason: "", availability: "LOW_STOCK", quantity: "3", image: "" },
  ],
};

/**
 * Essai de l'affichage : une vente d'exemple, sans bip ni serveur. Elle reste 75 secondes à l'écran ; les boutons
 * « Vendu » / « Non vendu » y changent d'aspect, mais rien n'est envoyé nulle part.
 */
function testAffichage(): void {
  let config: Config | null = null;
  try { config = readConfig(); } catch { /* sans configuration lisible, l'essai garde les réglages par défaut */ }
  if (config) applyDisplayPreferences(config);
  const entry: HostEntry = { ...SAMPLE_ENTRY, url: `${config?.serverUrl.replace(/\/$/, "") ?? "https://pharmaboost.app"}/vente/nouvelle` };
  notices.show(entry);
  console.log("La bannière PharmaBoost doit apparaître en haut à droite de l'écran, avec une vente d'exemple (déplaçable à la souris).");
  console.log("Elle reste ouverte : essayez « Vendu », « Non vendu », les petits boutons du haut (verrouiller, réduire, masquer). Rien n'est envoyé.");
  setTimeout(() => { notices.stop(); process.exit(0); }, 75_000);
}

/**
 * Essai de l'île (WebView2) sur ce poste, sans bip ni vente réelle : prépare le kit, ouvre l'île en haut de l'écran,
 * joue un scan, une vente d'exemple avec deux conseils, puis « Vente terminée ». Tout ce qui se passe s'écrit ici (et
 * dans le journal) ; si l'île ne peut pas tourner, on voit pourquoi et la bannière GDI+ prend sa place. Rien n'est envoyé.
 */
function testIle(): void {
  let config: Config | null = null;
  try { config = readConfig(); } catch { /* sans configuration, l'essai prend pharmaboost.app */ }
  if (config) applyDisplayPreferences(config);
  notices.configure({ window: "ile", serverUrl: arg("serveur") ?? config?.serverUrl ?? "https://pharmaboost.app" });
  log(`Essai de l'île — PharmaBoost Connect ${VERSION}, Windows ${process.arch}. Fenêtre demandée : île.`);
  notices.warmUp();
  setTimeout(() => { log(`Fenêtre en service : ${notices.currentWindow()}. Scan d'exemple…`); notices.scanning(); }, 6000);
  setTimeout(() => notices.show({ ...SAMPLE_ENTRY, url: `${config?.serverUrl.replace(/\/$/, "") ?? "https://pharmaboost.app"}/vente/nouvelle` }), 9000);
  setTimeout(() => {
    log(`Fenêtre en service : ${notices.currentWindow()}. « Vente terminée » d'exemple…`);
    notices.done({ id: "essai", title: "Vente terminée — résultats enregistrés", lines: ["1 vendu · 1 non vendu · 0 sans réponse", "✓ Bilan envoyé au patient."], badge: "3e conseil vendu aujourd'hui", warning: false });
  }, 40_000);
  setTimeout(() => { log(`Fin de l'essai. Fenêtre en service : ${notices.currentWindow()}.`); notices.stop(); process.exit(0); }, 60_000);
}

/**
 * Essai du bonjour du robot (greeting.ts) : ouvre l'île, et dès qu'elle est prête lui fait dire bonjour — sans regarder ni
 * écrire le témoin du jour, sans serveur. `--prenom Léa` pour voir le message avec un prénom. Rien n'est envoyé.
 */
function testBonjour(): void {
  let config: Config | null = null;
  try { config = readConfig(); } catch { /* sans configuration, l'essai prend pharmaboost.app */ }
  if (config) applyDisplayPreferences(config);
  notices.configure({ window: "ile", serverUrl: arg("serveur") ?? config?.serverUrl ?? "https://pharmaboost.app" });
  log(`Essai du bonjour — PharmaBoost Connect ${VERSION}. Fenêtre demandée : île.`);
  notices.warmUp();
  const started = Date.now();
  const timer = setInterval(() => {
    if (notices.greet(greetingText(arg("prenom") ?? ""))) {
      clearInterval(timer);
      log("Bonjour envoyé à l'île : il doit rester une dizaine de secondes, puis l'île revient au repos (un clic le ferme).");
    } else if (Date.now() - started > 60_000) {
      clearInterval(timer);
      log(`L'île n'est pas prête après une minute (fenêtre en service : ${notices.currentWindow()}) : le bonjour n'est pas montré ailleurs.`);
    }
  }, 500);
  setTimeout(() => { notices.stop(); process.exit(0); }, 80_000);
}

/** Refait la liaison du navigateur de ce PC à la main (assistance) : --ouvrir-espace. Même chose que le menu de l'icône. */
async function openSpaceFromCommand(): Promise<number> {
  const config = readConfig();
  if (!config || config.role !== "poste") {
    console.log("Ce poste n'est pas encore relié à PharmaBoost.");
    return 1;
  }
  const opened = await openSpace(config, "commande");
  if (opened) markSpaceLinked(dirname(CONFIG_PATH), config.agentKey);
  return opened ? 0 : 1;
}

/** Essai sans rien envoyer : chaque bip lu s'affiche à l'écran. Pour vérifier une installation. */
function testDouchette(): void {
  console.log("Passez une boîte à la douchette. Chaque code lu s'affiche ci-dessous. Ctrl+C pour arrêter.");
  startDouchette(dirname(CONFIG_PATH), {
    onScan: (code, _at, expiresOn) => console.log(`${new Date().toLocaleTimeString("fr-FR")}  BIP  ${code}${expiresOn ? `  (péremption ${expiresOn.split("-").reverse().join("/")})` : ""}`),
    onStatus: (message) => console.log(`  ${message}`),
  });
}

/** L'appairage : le code à six chiffres donné par PharmaBoost devient une clé, une seule fois. */
async function pair(): Promise<void> {
  const code = arg("appairer");
  const serverUrl = arg("serveur") ?? "https://pharmaboost.app";
  const lgo = arg("lgo") ?? "autre";
  const exportPath = arg("export") ?? DEFAULT_EXPORT;
  const scansPath = arg("scans") ?? DEFAULT_SCANS;
  for (const dir of [exportPath, scansPath]) {
    if (dir) {
      try {
        mkdirSync(dir, { recursive: true });
      } catch {
        // Un dossier impossible à créer sera signalé à la première synchronisation.
      }
    }
  }
  const response = await fetch(`${serverUrl.replace(/\/$/, "")}/api/agent/pair`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, lgo, hostname: hostname(), version: VERSION, exportPath, scansPath }),
  });
  const body = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string; agentKey?: string; intervalSeconds?: number; pharmacyName?: string };
  if (!response.ok || !body.ok || !body.agentKey) throw new Error(body.error ?? `Appairage refusé (HTTP ${response.status}).`);
  writeConfig({ serverUrl, agentKey: body.agentKey, lgo, exportPath, scansPath, intervalSeconds: body.intervalSeconds ?? 300 });
  log(`Appairé avec ${body.pharmacyName ?? "l'officine"}. Configuration écrite dans ${CONFIG_PATH}. Export surveillé : ${exportPath}${scansPath ? ` — scans : ${scansPath}` : ""}.`);
}

type ExportFile = { path: string; mtime: number; size: number };

/** Le fichier d'export le plus récent du dossier (CSV, TXT, Excel ou PDF). */
function latestExport(dir: string): ExportFile | null {
  if (!existsSync(dir)) return null;
  const st = statSync(dir);
  if (st.isFile()) return { path: dir, mtime: st.mtimeMs, size: st.size };
  const files = readdirSync(dir)
    .filter((name) => /\.(csv|txt|xlsx|xls|pdf)$/i.test(name) && !name.startsWith("~$"))
    .map((name) => {
      const s = statSync(join(dir, name));
      return { path: join(dir, name), mtime: s.mtimeMs, size: s.size };
    })
    .sort((a, b) => b.mtime - a.mtime);
  return files[0] ?? null;
}

/** Ce qui distingue un export d'un autre sans le lire : chemin, date, taille. */
let lastStamp: string | null = null;

async function syncStock(config: Config, force: boolean): Promise<Config> {
  if (!config.exportPath) return config;
  if (!existsSync(config.exportPath)) {
    setNotice(`Le dossier d'export ${config.exportPath} n'existe pas sur ${hostname()}.`);
    return config;
  }
  const file = latestExport(config.exportPath);
  if (!file) {
    setNotice(`Aucun export dans ${config.exportPath}. Enregistrez-y l'édition de stock de votre logiciel.`);
    return config;
  }
  if (Date.now() - file.mtime < SETTLE_MS) return config;
  const stamp = `${file.path}:${file.mtime}:${file.size}`;
  if (!force && stamp === lastStamp) return config;
  lastStamp = stamp;

  const bytes = readFileSync(file.path);
  const hash = createHash("sha256").update(bytes).digest("hex");
  if (hash === config.lastExportHash) {
    if (notice?.startsWith("Aucun export") || notice?.startsWith("Le dossier")) setNotice(null);
    return config;
  }

  const form = new FormData();
  form.set("file", new Blob([bytes]), basename(file.path));
  const response = await api(config, "/api/agent/stock", { method: "POST", body: form });
  const body = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string; lines?: number; created?: number; updated?: number };
  if (!response.ok || !body.ok) {
    setNotice(`Export refusé (${basename(file.path)}) : ${body.error ?? `HTTP ${response.status}`}`);
    return config;
  }
  setNotice(null);
  log(`Stock synchronisé : ${body.lines ?? "?"} ligne(s), ${body.created ?? 0} créée(s), ${body.updated ?? 0} mise(s) à jour (${basename(file.path)}).`);
  return { ...config, lastExportHash: hash };
}

async function syncScans(config: Config): Promise<Config> {
  if (!config.scansPath || !existsSync(config.scansPath)) return config;
  const sent = new Set(config.sentScans ?? []);
  const files = readdirSync(config.scansPath)
    .filter((name) => /\.(pdf|jpe?g|png|webp)$/i.test(name))
    .map((name) => ({ path: join(config.scansPath as string, name), stat: statSync(join(config.scansPath as string, name)) }))
    // Un scan qui vient d'être écrit peut être encore en cours : on attend qu'il ait dix secondes.
    .filter(({ stat }) => Date.now() - stat.mtimeMs > SETTLE_MS)
    .sort((a, b) => a.stat.mtimeMs - b.stat.mtimeMs);
  let next = config;
  for (const { path, stat } of files) {
    const key = `${basename(path)}:${stat.size}`;
    if (sent.has(key)) continue;
    const mime = { ".pdf": "application/pdf", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" }[extname(path).toLowerCase()] ?? "application/octet-stream";
    const form = new FormData();
    form.set("file", new Blob([readFileSync(path)], { type: mime }), basename(path));
    const response = await api(config, "/api/agent/prescriptions", { method: "POST", body: form });
    const body = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string; reference?: string; lines?: number };
    if (!response.ok || !body.ok) {
      log(`Scan refusé (${basename(path)}) : ${body.error ?? `HTTP ${response.status}`}`);
      continue;
    }
    sent.add(key);
    next = { ...next, sentScans: [...sent].slice(-2000) };
    writeConfig(next);
    log(`Ordonnance envoyée : ${basename(path)} → ${body.reference ?? "?"} (${body.lines ?? 0} ligne(s) lue(s)).`);
  }
  return next;
}

async function heartbeat(config: Config): Promise<Config> {
  const response = await api(config, "/api/agent/heartbeat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ version: VERSION, hostname: hostname(), exportPath: config.exportPath, scansPath: config.scansPath, notice }),
  });
  const body = (await response.json().catch(() => ({}))) as { ok?: boolean; intervalSeconds?: number; exportPath?: string | null; scansPath?: string | null };
  if (!response.ok || !body.ok) {
    log(`Signe de vie refusé (HTTP ${response.status}) : la clé est-elle révoquée ?`);
    return config;
  }
  // Les réglages peuvent être modifiés depuis PharmaBoost ; l'agent les suit.
  const updated: Config = {
    ...config,
    intervalSeconds: body.intervalSeconds ?? config.intervalSeconds,
    exportPath: body.exportPath ?? config.exportPath,
    scansPath: body.scansPath ?? config.scansPath,
  };
  if (JSON.stringify(updated) !== JSON.stringify(config)) writeConfig(updated);
  return updated;
}

async function run(): Promise<void> {
  let config = readConfig();
  if (!config) throw new Error(`Aucune configuration (${CONFIG_PATH}). Lancez d'abord : --appairer CODE --serveur URL --lgo LGO --export DOSSIER (serveur) ou --poste CODE --serveur URL (poste de caisse)`);
  if (config.role === "poste") return runPost(config);
  log(`PharmaBoost Connect ${VERSION} — ${config.lgo} — export : ${config.exportPath ?? "non configuré"} — scans : ${config.scansPath ?? "non configurés"} — journal : ${LOG_PATH}`);
  let lastHeartbeat = 0;
  let lastCheck = 0;
  let lastFullCheck = 0;
  for (;;) {
    try {
      if (Date.now() - lastCheck > CHECK_MS) {
        const force = Date.now() - lastFullCheck > config.intervalSeconds * 1000;
        const before = config.lastExportHash;
        config = await syncStock(config, force);
        if (config.lastExportHash !== before) writeConfig(config);
        lastCheck = Date.now();
        if (force) lastFullCheck = Date.now();
      }
      if (Date.now() - lastHeartbeat > 60_000) {
        config = await heartbeat(config);
        lastHeartbeat = Date.now();
      }
      config = await syncScans(config);
    } catch (error) {
      log(`Erreur : ${error instanceof Error ? error.message : String(error)}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
}

if (arg("appairer")) {
  pair().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
} else if (process.argv.includes("--test-robot")) {
  testRobot();
} else if (process.argv.includes("--robot")) {
  enableRobot();
} else if (process.argv.includes("--robot-lgpi")) {
  setRobotLgpi(true);
} else if (process.argv.includes("--robot-aucun")) {
  setRobotLgpi(false);
} else if (process.argv.includes("--installer")) {
  installFromInstaller().then((code) => { process.exitCode = code; });
} else if (arg("poste")) {
  pairPost().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
} else if (process.argv.includes("--test-douchette")) {
  testDouchette();
} else if (process.argv.includes("--test-affichage")) {
  testAffichage();
} else if (process.argv.includes("--test-ile")) {
  testIle();
} else if (process.argv.includes("--test-bonjour")) {
  testBonjour();
} else if (process.argv.includes("--ouvrir-espace")) {
  openSpaceFromCommand().then((code) => { process.exitCode = code; });
} else if (process.argv.includes("--version")) {
  console.log(VERSION);
} else {
  run().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
}
