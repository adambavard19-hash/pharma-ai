import "server-only";
import { alertsOf, alertsRequest, buildSheet, feedSize, hitsOf, marketPackagesOf, packageIdsOf, packageOf, rankHits, type VidalAlert, type VidalHit, type VidalMarketItem, type VidalPackage, type VidalSheet } from "@/core/vidal/sheet";
import { vidalConfigured, vidalGet, vidalPost } from "./client";

/**
 * Les faits VIDAL dont PharmaBoost a besoin : trouver un produit (nom, EAN, CIP), lire sa fiche, analyser une liste de
 * produits (interactions). Une lecture qui échoue rend `null` ou une liste vide : jamais une donnée inventée.
 */

export { vidalConfigured };

const CODE = /^\d{7,13}$/;

/** Les produits VIDAL d'un nom ou d'un code (EAN, CIP13, CIP7). Médicaments ET parapharmacie. */
export async function findVidalProducts(text: string, limit = 8): Promise<VidalHit[]> {
  const query = text.replace(/\s+/g, " ").trim().slice(0, 80);
  if (query.length < 2) return [];
  if (CODE.test(query.replace(/\s/g, ""))) return hitsOf(await vidalGet(`/rest/api/search?code=${query.replace(/\s/g, "")}`)).slice(0, limit);
  const encoded = encodeURIComponent(query);
  const [drugs, all] = await Promise.all([
    vidalGet(`/rest/api/products?q=${encoded}`).then(hitsOf, () => []),
    vidalGet(`/rest/api/search?q=${encoded}`).then(hitsOf, () => []),
  ]);
  const seen = new Set<string>();
  return rankHits(query, [...drugs, ...all].filter((hit) => !seen.has(hit.vidalId) && seen.add(hit.vidalId))).slice(0, limit);
}

/** La fiche VIDAL d'un produit. La fiche texte (notice VIDAL) est lue pour la parapharmacie, ou sur demande. */
export async function vidalSheet(vidalId: string, options: { withDocument?: boolean } = {}): Promise<VidalSheet | null> {
  if (!/^\d+$/.test(vidalId)) return null;
  const base = `/rest/api/product/${vidalId}`;
  const optional = (path: string) => vidalGet(path).catch(() => null);
  const product = await vidalGet(base);
  const isDrug = /<vidal:itemType[^>]*>VIDAL</.test(product);
  const [atc, classification, routes, indications, contraindications, sideEffects, foodInteractions, document] = await Promise.all([
    optional(`${base}/atc-classification`),
    optional(`${base}/vidal-classification`),
    optional(`${base}/routes`),
    optional(`${base}/indications`),
    optional(`${base}/contraindications`),
    isDrug ? optional(`${base}/side-effects`) : Promise.resolve(null),
    optional(`${base}/food-interactions`),
    !isDrug || options.withDocument ? optional(`${base}/documents/opt`) : Promise.resolve(null),
  ]);
  return buildSheet({ product, atc, classification, routes, indications, contraindications, sideEffects, foodInteractions, document });
}

/** Les alertes VIDAL d'une liste de produits, pris ensemble (interactions, redondances…). Aucune donnée de patient. */
export async function vidalAlerts(vidalIds: string[]): Promise<VidalAlert[]> {
  const ids = [...new Set(vidalIds.filter((id) => /^\d+$/.test(id)))].slice(0, 20);
  if (ids.length < 2) return [];
  return alertsOf(await vidalPost("/rest/api/alerts", alertsRequest(ids)));
}

/**
 * Tout le catalogue VIDAL pour un mot (« magnésium ») : les conditionnements COMMERCIALISÉS, SANS ORDONNANCE, avec un
 * code-barres, sans doublon. Chaque fiche de conditionnement est lue (mise en cache une semaine), quelques-unes à la fois.
 */
export async function vidalCatalog(query: string, max = 300): Promise<VidalPackage[]> {
  const q = query.replace(/\s+/g, " ").trim().slice(0, 60);
  if (q.length < 3) return [];
  const ids = packageIdsOf(await vidalGet(`/rest/api/search?q=${encodeURIComponent(q)}`)).slice(0, max);
  const out: VidalPackage[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      while (next < ids.length) {
        const id = ids[next++];
        const pkg = await vidalGet(`/rest/api/package/${id}`).then(packageOf, () => null);
        if (pkg && pkg.ean && pkg.available && pkg.withoutPrescription) out.push(pkg);
      }
    }),
  );
  return out;
}

const MARKET_PAGE = 100;
const MARKET_PAGES = 20;

/**
 * TOUT le marché VIDAL pour un mot (« magnésium », « Pranarôm », « antiparasitaire chien ») : médicaments conseil,
 * compléments, parapharmacie, vétérinaire — commercialisés, avec code-barres, sans doublon (fondateur, 4 déc. 2026). Les pages
 * de 100 se lisent quatre à la fois, jusqu'à 2 000 produits. `withoutPrescription` : seulement ce qui se vend sans ordonnance.
 */
export async function vidalMarket(query: string, options: { withoutPrescription?: boolean; firstPageOnly?: boolean } = {}): Promise<VidalMarketItem[]> {
  const q = query.replace(/\s+/g, " ").trim().slice(0, 60);
  if (q.length < 3) return [];
  const page = (n: number) => vidalGet(`/rest/api/packages?q=${encodeURIComponent(q)}&page-size=${MARKET_PAGE}&start-page=${n}`);
  const byEan = new Map<string, VidalMarketItem>();
  const keep = (xml: string) => {
    for (const item of marketPackagesOf(xml)) if (!byEan.has(item.ean) && (!options.withoutPrescription || item.withoutPrescription)) byEan.set(item.ean, item);
  };
  const first = await page(1);
  keep(first);
  if (options.firstPageOnly || feedSize(first) < MARKET_PAGE) return [...byEan.values()];
  for (let start = 2; start <= MARKET_PAGES; start += 4) {
    const pages = await Promise.all(Array.from({ length: 4 }, (_, i) => start + i).filter((n) => n <= MARKET_PAGES).map((n) => page(n).catch(() => "")));
    for (const xml of pages) if (xml) keep(xml);
    if (pages.some((xml) => !xml || feedSize(xml) < MARKET_PAGE)) break;
  }
  return [...byEan.values()];
}
