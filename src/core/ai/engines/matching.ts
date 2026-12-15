import type { AdviceOpportunityResult, CatalogProduct } from "../types";
import { matchesAny } from "./product-name";

/**
 * Appariement catalogue (étape E).
 *
 * On ne cherche des produits QU'APRÈS avoir établi qu'un conseil est pertinent.
 * Ce module ne juge pas de la pertinence clinique : il restreint le catalogue
 * aux références plausibles pour une opportunité donnée. Le classement est
 * ensuite l'affaire du moteur de score.
 */

const norm = (value: string) => value.toLowerCase().trim();

function tokenize(values: string[]): Set<string> {
  return new Set(
    values
      .flatMap((v) => norm(v).split(/[\s,;/'()]+/))
      .filter((token) => token.length > 2),
  );
}

export type MatchCandidate = {
  product: CatalogProduct;
  /** Nombre d'étiquettes de l'opportunité retrouvées sur le produit. */
  tagHits: number;
  categoryMatch: boolean;
  /** Le nom correspond à une formule que la règle préfère. */
  preferred: boolean;
};

export function findCandidateProducts(params: {
  opportunity: AdviceOpportunityResult;
  catalog: CatalogProduct[];
  /** Inclure les produits en rupture (signalés, mais non retenus par défaut). */
  includeOutOfStock?: boolean;
}): MatchCandidate[] {
  const { opportunity, catalog, includeOutOfStock = false } = params;

  const opportunityTokens = tokenize(opportunity.matchingTags);

  const candidates: MatchCandidate[] = [];

  for (const product of catalog) {
    if (!product.isActive) continue;

    // Une pharmacie, un stock. Qu'une officine sœur ait la référence en rayon
    // est une information pour le pharmacien, jamais une raison de la
    // proposer ici : le patient repart avec ce que CETTE officine peut lui
    // remettre aujourd'hui.
    const available = product.stockQuantity > 0;
    if (!available && !includeOutOfStock) continue;

    const productTokens = tokenize([
      product.name,
      product.subCategory ?? "",
      product.description ?? "",
      ...product.matchingTags,
      ...product.commercialClaims,
    ]);

    let tagHits = 0;
    for (const token of opportunityTokens) {
      if (productTokens.has(token)) tagHits += 1;
    }

    const categoryMatch = product.category === opportunity.category;

    // Un équivalent validé par Adam ou Donna répond au besoin, quel que soit son nom ou son rayon.
    if (product.ean && opportunity.equivalentEans?.includes(product.ean)) {
      // Une étape de routine garde son geste : parmi les produits validés de la routine, seul celui qui nettoie va à « Nettoyer ».
      if (opportunity.routine && tagHits === 0) continue;
      candidates.push({ product, tagHits: Math.max(1, tagHits), categoryMatch: true, preferred: true });
      continue;
    }

    // Une référence sans lien de catégorie ni d'étiquette n'est pas candidate.
    if (!categoryMatch && tagHits === 0) continue;
    // Une étape de routine nomme un geste précis (nettoyer, protéger) : la
    // catégorie seule ne suffit pas, une crème n'est pas un écran solaire.
    if (opportunity.routine && tagHits === 0) continue;

    // La règle peut écarter une formule par son nom (un bain de bouche
    // alcoolisé après un corticoïde inhalé), sauf si le nom la sauve
    // explicitement (« sans alcool »).
    if (matchesAny(opportunity.productExclude, product.name) && !matchesAny(opportunity.productPrefer, product.name)) continue;

    candidates.push({ product, tagHits, categoryMatch, preferred: matchesAny(opportunity.productPrefer, product.name) });
  }

  // TOUTES les candidates passent au score : aucune coupe ici. Une coupe
  // (autrefois les 20 premières, triées par stock) écartait avant le score et
  // le départage une référence équivalente plus rentable, ou non remboursée,
  // parce qu'elle avait moins de boîtes en rayon — la disponibilité passait
  // alors devant la marge, et « meilleure marge parmi les 20 équivalentes »
  // était faux (vrai stock local, amoxicilline : LACTIBIANE DLR, 10,43 € HT,
  // 7 boîtes, coupée au profit de LACTIBIANE TOLERANCE, 9,75 € HT, 14 boîtes).
  // Elle pouvait aussi couper une référence plus sûre : le niveau d'appariement
  // ne dit rien des précautions. Le plafond d'affichage vient après le choix
  // (pipeline.ts). L'ordre ci-dessous ne fait que rendre le résultat stable.
  return candidates.sort((a, b) => {
    if (a.categoryMatch !== b.categoryMatch) return a.categoryMatch ? -1 : 1;
    if (b.tagHits !== a.tagHits) return b.tagHits - a.tagHits;
    if (a.preferred !== b.preferred) return a.preferred ? -1 : 1;
    return b.product.stockQuantity - a.product.stockQuantity;
  });
}

/** Recherche libre dans le catalogue, pour l'ajout manuel d'un conseil. */
export function searchCatalog(
  catalog: CatalogProduct[],
  query: string,
  limit = 20,
): CatalogProduct[] {
  const q = norm(query);
  if (!q) return catalog.slice(0, limit);

  return catalog
    .filter((product) => {
      const haystack = [
        product.name,
        product.brand ?? "",
        product.reference,
        product.ean ?? "",
        product.subCategory ?? "",
        ...product.matchingTags,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    })
    .slice(0, limit);
}
