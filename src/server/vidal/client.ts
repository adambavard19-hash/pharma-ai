import "server-only";
import { getEnv } from "@/config/env";

/**
 * Le client de l'API VIDAL (contrat éditeur, 1er déc. 2026). Lecture seule, côté serveur seulement : les clés ne quittent
 * jamais le serveur. Sans clés, `vidalConfigured()` est faux et rien n'est appelé — le reste de PharmaBoost marche comme avant.
 *
 * Les lectures (GET) passent par le cache de données de Next (une semaine : la base VIDAL change au plus chaque jour, et
 * une fiche se relit souvent au comptoir) et par une petite mémoire du processus. L'analyse d'une liste de produits (POST)
 * n'est jamais mise en cache côté Next : elle reste en mémoire quelques minutes.
 *
 * AUCUNE donnée de patient n'est jamais envoyée : ni nom, ni âge, ni sexe — seulement des identifiants de produits VIDAL.
 */

const BASE = "https://api.vidal.fr";
const TIMEOUT_MS = 8_000;
const WEEK_S = 7 * 24 * 3600;
const MEMORY_TTL_MS = 10 * 60 * 1000;
const MEMORY_MAX = 500;

export class VidalError extends Error {}

export function vidalConfigured(): boolean {
  const env = getEnv();
  return Boolean(env.VIDAL_APP_ID && env.VIDAL_APP_KEY);
}

const memory = new Map<string, { at: number; body: string }>();

function remember(key: string, body: string): void {
  if (memory.size >= MEMORY_MAX) memory.delete(memory.keys().next().value as string);
  memory.set(key, { at: Date.now(), body });
}

function recall(key: string): string | null {
  const hit = memory.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > MEMORY_TTL_MS) {
    memory.delete(key);
    return null;
  }
  return hit.body;
}

function withKeys(path: string): string {
  const env = getEnv();
  if (!env.VIDAL_APP_ID || !env.VIDAL_APP_KEY) throw new VidalError("VIDAL n'est pas configuré.");
  if (!path.startsWith("/rest/api/")) throw new VidalError(`Chemin VIDAL refusé : ${path}`);
  const sep = path.includes("?") ? "&" : "?";
  return `${BASE}${path}${sep}app_id=${encodeURIComponent(env.VIDAL_APP_ID)}&app_key=${encodeURIComponent(env.VIDAL_APP_KEY)}`;
}

async function call(path: string, init: RequestInit & { next?: { revalidate: number } }): Promise<string> {
  const response = await fetch(withKeys(path), { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  // 204 : aucun résultat (un code-barres que VIDAL ne connaît pas). Un flux vide, pas une erreur.
  if (response.status === 204) return '<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom"></feed>';
  const body = await response.text();
  // VIDAL répond une page HTML « Oops » (statut 200 parfois) quand la requête est mal formée.
  if (!response.ok || !body.trimStart().startsWith("<?xml")) throw new VidalError(`VIDAL ${response.status} sur ${path.split("?")[0]}`);
  return body;
}

/** Une lecture VIDAL (flux Atom XML). */
export async function vidalGet(path: string): Promise<string> {
  const cached = recall(path);
  if (cached) return cached;
  const body = await call(path, { method: "GET", next: { revalidate: WEEK_S } });
  remember(path, body);
  return body;
}

/** Un envoi XML (analyse d'une liste de produits). */
export async function vidalPost(path: string, xml: string): Promise<string> {
  const key = `POST ${path} ${xml}`;
  const cached = recall(key);
  if (cached) return cached;
  const body = await call(path, { method: "POST", headers: { "Content-Type": "text/xml; charset=utf-8" }, body: xml, cache: "no-store" });
  remember(key, body);
  return body;
}
