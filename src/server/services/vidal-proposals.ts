import "server-only";
import { prisma } from "@/server/db/client";
import type { TenantScope } from "@/server/db/tenant";
import type { CatalogProduct } from "@/core/ai/types";
import { ADVICE_RULES } from "@/core/ai/engines/advice";
import { robotDrugKey, robotProductKey, selectRobotCandidates, type RobotDrug } from "@/core/ai/robot-suggestion";
import type { RobotSuggester } from "@/core/ai/providers/anthropic-robot";
import { VIDAL_PROPOSAL_SYSTEM, blocksProposal, coveredByRules, paraWarnings, vidalContext } from "@/core/vidal/proposals";
import { loadCatalogSnapshot } from "./catalog";
import { getRobotSuggester } from "./robot-suggestions";
import { findVidalProducts, vidalAlerts, vidalConfigured, vidalSheet } from "@/server/vidal/facts";

/**
 * La préparation des associations à partir de VIDAL — la partie serveur (le domaine : `core/vidal/proposals.ts`).
 *
 * Pour chaque famille de médicaments (code ATC) que les pharmacies ont en stock et qu'aucun conseil ne couvre encore :
 *  1. la fiche VIDAL du médicament (indications, effets indésirables, voies) ;
 *  2. les produits plausibles, pris dans le stock RÉEL des pharmacies (la liste fermée du robot) ;
 *  3. le modèle choisit 0 à 2 produits, avec une raison qui cite VIDAL ;
 *  4. VIDAL vérifie chaque produit choisi avec le médicament : une contre-indication, une association déconseillée ou une
 *     redondance l'écarte ;
 *  5. la proposition attend dans Console › Conseils (« Proposés par le robot ») : rien ne va au comptoir sans Adam ou Donna.
 *
 * Bornée à quelques médicaments par passage (le temps d'une requête) ; on relance pour continuer.
 */

export type VidalProposalReport = {
  drugsConsidered: number;
  asked: number;
  created: number;
  droppedBySafety: string[];
  notInVidal: string[];
  remaining: number;
  errors: string[];
};

const MAX_PHARMACIES_KEPT = 30;

type MergedProduct = CatalogProduct & { pharmacyIds: string[] };

/** Le stock de toutes les vraies pharmacies (pas la démonstration), un produit par code-barres. */
export async function sharedCatalog(): Promise<MergedProduct[]> {
  const pharmacies = await prisma.pharmacy.findMany({ where: { isDemo: false }, select: { id: true, organizationId: true } });
  const byKey = new Map<string, MergedProduct>();
  for (const pharmacy of pharmacies) {
    const scope = { pharmacyId: pharmacy.id, organizationId: pharmacy.organizationId, userId: "vidal-proposals" } as TenantScope;
    for (const product of await loadCatalogSnapshot(scope)) {
      if (!product.isActive || product.stockQuantity <= 0) continue;
      const key = robotProductKey(product);
      const known = byKey.get(key);
      if (known) {
        known.stockQuantity += product.stockQuantity;
        if (!known.pharmacyIds.includes(pharmacy.id)) known.pharmacyIds.push(pharmacy.id);
      } else byKey.set(key, { ...product, pharmacyIds: [pharmacy.id] });
    }
  }
  return [...byKey.values()];
}

/** Les familles de médicaments à préparer : connues dans les stocks, avec un code ATC, sans conseil ni proposition. */
async function drugsToPrepare(): Promise<{ drug: RobotDrug; name: string }[]> {
  const [classified, existing] = await Promise.all([
    prisma.drugClassification.findMany({ where: { atcCode: { not: null } }, select: { key: true, substance: true, atcCode: true, therapeuticClass: true }, orderBy: { updatedAt: "desc" }, take: 5000 }),
    prisma.robotRuleProposal.findMany({ select: { drugKey: true }, distinct: ["drugKey"] }),
  ]);
  const done = new Set(existing.map((row) => row.drugKey));
  const out: { drug: RobotDrug; name: string }[] = [];
  const seen = new Set<string>();
  for (const row of classified) {
    const atcCode = row.atcCode!.trim().toUpperCase();
    // Un code ATC complet (7 caractères) : une famille vague donnerait des propositions vagues.
    if (atcCode.length < 7 || coveredByRules(atcCode, ADVICE_RULES)) continue;
    const drugKey = robotDrugKey({ atcCode, therapeuticClass: row.therapeuticClass });
    if (!drugKey || done.has(drugKey) || seen.has(drugKey)) continue;
    seen.add(drugKey);
    out.push({ name: row.key, drug: { lineIndex: 0, drugName: row.key, drugKey, atcCode, therapeuticClass: row.therapeuticClass, substances: row.substance ? [row.substance] : [] } });
  }
  return out;
}

/**
 * Un nom de stock (« FERVEX ADULTES, GRANULES POUR SOLUTION BUVABLE EN SACHET ») dans VIDAL : le nom avant la virgule, puis
 * le seul premier mot. Seul un médicament dont le nom commence par ce mot est retenu : jamais un homonyme approximatif.
 */
async function findDrugInVidal(name: string) {
  const head = name.split(",")[0].trim();
  const first = head.split(/\s+/)[0] ?? "";
  for (const query of [head, first]) {
    if (query.length < 3) continue;
    const hit = (await findVidalProducts(query, 1))[0];
    if (hit && hit.name.toUpperCase().startsWith(first.toUpperCase())) return hit;
  }
  return undefined;
}

export async function prepareVidalProposals(options: { maxDrugs?: number; suggester?: RobotSuggester | null } = {}): Promise<VidalProposalReport | { error: string }> {
  if (!vidalConfigured()) return { error: "VIDAL n'est pas branché sur ce serveur." };
  const suggester = options.suggester === undefined ? getRobotSuggester() : options.suggester;
  if (!suggester) return { error: "Le modèle Anthropic n'est pas disponible sur ce serveur." };

  const [queue, catalog] = await Promise.all([drugsToPrepare(), sharedCatalog()]);
  const batch = queue.slice(0, Math.max(1, Math.min(options.maxDrugs ?? 6, 20)));
  const report: VidalProposalReport = { drugsConsidered: batch.length, asked: 0, created: 0, droppedBySafety: [], notInVidal: [], remaining: Math.max(0, queue.length - batch.length), errors: [] };

  for (const { drug, name } of batch) {
    try {
      const hit = await findDrugInVidal(name);
      const sheet = hit ? await vidalSheet(hit.vidalId) : null;
      // Rien sans VIDAL : la proposition repose sur sa fiche, jamais sur la mémoire du modèle.
      if (!sheet || sheet.kind !== "MEDICAMENT") {
        report.notInVidal.push(name);
        await markDone(drug, `Introuvable dans VIDAL : ${name}`);
        continue;
      }
      // VIDAL précise la famille : son code ATC prime sur la classification du stock.
      // Le code le plus précis l'emporte : VIDAL donne parfois une famille large (Fervex : « R05X »), qui, validée, vaudrait
      // pour tous les médicaments du rhume.
      const vidalAtc = sheet.atc?.code ?? null;
      const vidalDrug: RobotDrug = { ...drug, drugName: sheet.name, atcCode: vidalAtc && vidalAtc.length >= (drug.atcCode ?? "").length ? vidalAtc : drug.atcCode };
      const candidates = selectRobotCandidates({ catalog, drug: vidalDrug });
      if (candidates.length === 0) {
        await markDone(drug, "Aucun produit plausible dans les stocks");
        continue;
      }
      report.asked += 1;
      const response = await suggester.suggest({ drug: vidalDrug, candidates, system: VIDAL_PROPOSAL_SYSTEM, context: vidalContext(sheet) });
      if (!response.answered) {
        report.errors.push(`${sheet.name} : ${response.warnings.join(" ")}`);
        continue;
      }
      if (response.choices.length === 0) await markDone(drug, "Le modèle n'a rien trouvé d'utile");
      for (const choice of response.choices) {
        const candidate = candidates.find((c) => c.shortId === choice.shortId);
        if (!candidate) continue;
        const product = catalog.find((p) => robotProductKey(p) === candidate.productKey);
        // VIDAL vérifie le produit avec le médicament (s'il le connaît) : contre-indication, association déconseillée, redondance.
        const productHit = candidate.ean ? (await findVidalProducts(candidate.ean, 1))[0] : undefined;
        let note: string | null = null;
        if (productHit) {
          const alerts = await vidalAlerts([sheet.vidalId, productHit.vidalId]);
          const blocking = alerts.find(blocksProposal);
          if (blocking) {
            report.droppedBySafety.push(`${sheet.name} + ${candidate.name} : ${blocking.title}`);
            continue;
          }
          const productSheet = await vidalSheet(productHit.vidalId).catch(() => null);
          note = paraWarnings(productSheet?.monograph ?? null);
        }
        const reason = note ? `${choice.reason} · Fiche VIDAL du produit : ${note}`.slice(0, 300) : choice.reason;
        const created = await prisma.robotRuleProposal
          .create({
            data: {
              drugKey: drug.drugKey,
              drugLabel: sheet.name.slice(0, 200),
              atcCode: vidalDrug.atcCode,
              therapeuticClass: sheet.classes.at(-1) ?? drug.therapeuticClass,
              substance: sheet.composition?.slice(0, 200) ?? (drug.substances.join(", ").slice(0, 200) || null),
              productKey: candidate.productKey,
              productName: candidate.name.slice(0, 200),
              productBrand: candidate.brand,
              productEan: candidate.ean,
              productCategory: candidate.category,
              productTags: candidate.tags,
              need: choice.need,
              reason,
              counterScript: choice.counterScript,
              pharmacyIds: (product?.pharmacyIds ?? []).slice(0, MAX_PHARMACIES_KEPT),
              occurrences: product?.pharmacyIds.length ?? 1,
              providerId: `vidal+${response.providerId}`,
              model: response.model,
            },
          })
          .then(() => true, () => false);
        if (created) report.created += 1;
      }
    } catch (error) {
      report.errors.push(`${name} : ${error instanceof Error ? error.message : "erreur"}`);
    }
  }
  return report;
}

/**
 * Une famille sans proposition est notée, pour ne pas la redemander à chaque passage : une ligne REFUSÉE sans produit
 * (clé « aucun »), invisible dans la console (elle ne montre que les propositions avec un produit).
 */
async function markDone(drug: RobotDrug, why: string): Promise<void> {
  await prisma.robotRuleProposal
    .create({
      data: {
        drugKey: drug.drugKey,
        drugLabel: drug.drugName.slice(0, 200),
        atcCode: drug.atcCode,
        therapeuticClass: drug.therapeuticClass,
        productKey: "aucun",
        productName: "",
        productCategory: "AUTRE",
        need: "AUCUN",
        reason: why.slice(0, 300),
        counterScript: "",
        status: "REFUSED",
        providerId: "vidal",
      },
    })
    .catch(() => undefined);
}
