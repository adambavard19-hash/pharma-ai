import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { prisma } from "@/server/db/client";
import { getEnv } from "@/config/env";
import { getAIProvider } from "@/server/ai/registry";
import { ADVICE_RULES, type AdviceRule } from "@/core/ai/engines/advice";
import { supportsLowEffort } from "@/core/ai/providers/anthropic-robot";
import { PRODUCT_CATEGORY_LABELS } from "@/config/catalog";
import type { ProductCategoryCode } from "@/core/ai/types";
import {
  EQUIVALENT_SCHEMA,
  EQUIVALENT_SYSTEM,
  EQUIVALENT_TOOL,
  KEYWORDS_SCHEMA,
  KEYWORDS_SYSTEM,
  KEYWORDS_TOOL,
  equivalentPool,
  keywordsPrompt,
  parseKeywords,
  equivalentPrompt,
  parseEquivalents,
  vidalUsage,
  type EquivalentCandidate,
  type EquivalentTarget,
} from "@/core/vidal/equivalents";
import { findVidalProducts, vidalCatalog, vidalConfigured, vidalSheet } from "@/server/vidal/facts";
import { loadCentralAdvice } from "./central-advice";
import { sharedCatalog } from "./vidal-proposals";

/**
 * Les équivalents des conseils — la partie serveur (le domaine : `core/vidal/equivalents.ts`).
 *
 * Pour chaque conseil EN LIGNE (association commune validée, ou conseil déclenché par un médicament validé) : les produits
 * des stocks qui pourraient répondre au même besoin, leur fiche VIDAL, puis le modèle retient les vrais équivalents. Ils
 * attendent dans Console › Conseils › Équivalents ; validés, chaque pharmacie propose celui qu'elle a en stock et qui lui
 * rapporte le plus (associations.ts, matching.ts).
 */

const NONE = "aucun";
/** La recherche faite sur TOUT le catalogue VIDAL (Donna, 2 déc. 2026) : elle remplace l'ancienne, faite sur les seuls stocks. */
const CATALOG_DONE = "aucun-catalogue";
const isMarker = (ean: string) => ean === NONE || ean === CATALOG_DONE;
const CALL_TIMEOUT_MS = 60_000;

export type EquivalentSearchReport = { searched: number; found: number; remaining: number; errors: string[] };

/** Les conseils en ligne aujourd'hui, et leur besoin en clair. */
async function onlineTargets(includeOffline = false): Promise<EquivalentTarget[]> {
  const [central, associations] = await Promise.all([
    loadCentralAdvice(),
    prisma.centralAssociation.findMany({ where: { status: includeOffline ? { not: "REMOVED" } : "VALIDATED" }, select: { id: true, triggerLabel: true, adviceEan: true, adviceLabel: true, sentence: true } }),
  ]);
  const removed = new Set(includeOffline ? [] : central.removed);
  const edited = new Map(central.custom.map((rule) => [rule.key, rule]));
  const codeKeys = new Set(ADVICE_RULES.map((rule) => rule.key));
  const rules: AdviceRule[] = [...ADVICE_RULES.filter((rule) => !removed.has(rule.key)).map((rule) => edited.get(rule.key) ?? rule), ...central.custom.filter((rule) => !codeKeys.has(rule.key))];
  const fromRules: EquivalentTarget[] = rules
    // Une routine a plusieurs étapes de produits différents : ses équivalents se cherchent étape par étape, pas ici.
    .filter((rule) => !rule.routine && rule.matchingTags.length > 0)
    .map((rule) => ({
      key: `rule:${rule.key}`,
      label: rule.title,
      need: [rule.title, rule.clinicalContext].filter(Boolean).join(" — ").slice(0, 600),
      category: rule.category,
      tags: rule.matchingTags,
      preferWords: (rule.productPrefer ?? []).map((pattern) => pattern.replace(/\\[a-z]|[^\p{L}\s]/gu, " ")),
      referenceEan: null,
      referenceName: null,
    }));
  const fromAssociations: EquivalentTarget[] = associations.map((row) => ({
    key: `association:${row.id}`,
    label: `${row.triggerLabel} → ${row.adviceLabel}`,
    need: `Quand « ${row.triggerLabel} » est délivré, la pharmacienne conseille « ${row.adviceLabel} »${row.sentence ? ` : ${row.sentence}` : ""}`.slice(0, 600),
    category: null,
    tags: [],
    preferWords: [row.adviceLabel],
    referenceEan: row.adviceEan,
    referenceName: row.adviceLabel,
  }));
  return [...fromAssociations, ...fromRules];
}

async function vidalSummary(ean: string): Promise<string | null> {
  const hit = (await findVidalProducts(ean, 1).catch(() => []))[0];
  if (!hit) return null;
  const sheet = await vidalSheet(hit.vidalId).catch(() => null);
  return sheet ? vidalUsage(sheet.monograph, sheet.composition) : null;
}

/** De petits lots en parallèle : VIDAL est interrogé produit par produit. */
async function mapLimited<T, R>(items: T[], limit: number, run: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;
        out[index] = await run(items[index], index);
      }
    }),
  );
  return out;
}

export async function searchEquivalents(options: { maxTargets?: number; targetKey?: string } = {}): Promise<EquivalentSearchReport | { error: string }> {
  if (!vidalConfigured()) return { error: "VIDAL n'est pas branché sur ce serveur." };
  const ai = getAIProvider();
  const apiKey = getEnv().ANTHROPIC_API_KEY;
  if (ai.info.capability !== "LIVE" || !ai.info.id.startsWith("anthropic:") || !apiKey) return { error: "Le modèle Anthropic n'est pas disponible sur ce serveur." };
  const model = ai.info.id.slice("anthropic:".length);
  const client = new Anthropic({ apiKey, timeout: CALL_TIMEOUT_MS, maxRetries: 1 });

  const [targets, searched] = await Promise.all([onlineTargets(Boolean(options.targetKey)), prisma.adviceEquivalent.findMany({ where: { ean: CATALOG_DONE }, select: { targetKey: true } })]);
  const done = new Set(searched.map((row) => row.targetKey));
  const queue = options.targetKey ? targets.filter((t) => t.key === options.targetKey) : targets.filter((t) => !done.has(t.key));
  const batch = queue.slice(0, Math.max(1, Math.min(options.maxTargets ?? 4, 10)));
  const report: EquivalentSearchReport = { searched: 0, found: 0, remaining: Math.max(0, queue.length - batch.length), errors: [] };
  if (batch.length === 0) return report;
  const catalog = await sharedCatalog();

  for (const target of batch) {
    try {
      report.found += await searchOneTarget(target, catalog, client, model);
      report.searched += 1;
    } catch (error) {
      report.errors.push(`${target.label} : ${error instanceof Error ? error.message : "erreur"}`);
    }
  }
  return report;
}

/** Les équivalents d'UN conseil : mots-clés, produits des stocks, fiches VIDAL, tri par le modèle. Rend le nombre ajouté. */
async function searchOneTarget(target: EquivalentTarget, catalog: Awaited<ReturnType<typeof sharedCatalog>>, client: Anthropic, model: string): Promise<number> {
  let count = 0;
  const keywordResponse = (await client.messages.create({
    model,
    max_tokens: 1024,
    system: KEYWORDS_SYSTEM,
    messages: [{ role: "user", content: keywordsPrompt(target) }],
    tools: [{ name: KEYWORDS_TOOL, description: "Enregistre les mots à chercher dans les noms de produits.", input_schema: KEYWORDS_SCHEMA as never }],
    tool_choice: { type: "auto" },
    ...(supportsLowEffort(model) ? { output_config: { effort: "low" } } : {}),
  } as never)) as { content: { type: string; name?: string; input?: unknown }[] };
  const keywords = parseKeywords(keywordResponse.content.find((b) => b.type === "tool_use" && b.name === KEYWORDS_TOOL)?.input);
  const pool = equivalentPool(target, catalog, undefined, keywords);
  // 1) Les produits des stocks, avec leur fiche VIDAL ; 2) TOUT le catalogue VIDAL pour les mots du modèle (commercialisé,
  // sans ordonnance, avec un code-barres) : une pharmacie qui a un autre produit le retrouvera par son code (Donna, 2 déc. 2026).
  const fromStock: Omit<EquivalentCandidate, "shortId">[] = await mapLimited(pool, 6, async (product) => ({
    ean: product.ean!,
    name: product.name,
    brand: product.brand,
    category: PRODUCT_CATEGORY_LABELS[product.category as ProductCategoryCode] ?? product.category,
    tags: product.matchingTags.slice(0, 8),
    vidal: await vidalSummary(product.ean!),
  }));
  const known = new Set([...fromStock.map((c) => c.ean), ...(target.referenceEan ? [target.referenceEan] : [])]);
  const fromCatalog: Omit<EquivalentCandidate, "shortId">[] = [];
  for (const word of keywords.slice(0, 5)) {
    for (const pkg of await vidalCatalog(word).catch(() => [])) {
      if (!pkg.ean || known.has(pkg.ean)) continue;
      known.add(pkg.ean);
      fromCatalog.push({ ean: pkg.ean, name: pkg.name, brand: pkg.company, category: pkg.itemType === "VIDAL" ? "Médicament sans ordonnance" : "Catalogue VIDAL", tags: [], vidal: null });
    }
  }
  const candidates: EquivalentCandidate[] = [...fromStock, ...fromCatalog].slice(0, 600).map((c, index) => ({ ...c, shortId: `E${String(index + 1).padStart(3, "0")}` }));
  const found: { candidate: EquivalentCandidate; reason: string }[] = [];
  for (let start = 0; start < candidates.length; start += 150) {
    const chunk = candidates.slice(start, start + 150);
    const response = await client.messages.create({
      model,
      max_tokens: 8192,
      system: EQUIVALENT_SYSTEM,
      messages: [{ role: "user", content: equivalentPrompt(target, chunk) }],
      tools: [{ name: EQUIVALENT_TOOL, description: "Enregistre les vrais équivalents choisis dans la liste.", input_schema: EQUIVALENT_SCHEMA as never }],
      tool_choice: { type: "auto" },
      ...(supportsLowEffort(model) ? { output_config: { effort: "low" } } : {}),
    } as never);
    const block = (response as { content: { type: string; name?: string; input?: unknown }[] }).content.find((b) => b.type === "tool_use" && b.name === EQUIVALENT_TOOL);
    if (!block) throw new Error("le modèle n'a pas répondu");
    found.push(...parseEquivalents(block.input, chunk));
  }
  for (const { candidate, reason } of found) {
    const created = await prisma.adviceEquivalent
      .create({ data: { targetKey: target.key, targetLabel: target.label.slice(0, 200), ean: candidate.ean, label: candidate.name.slice(0, 200), brand: candidate.brand, reason } })
      .then(() => true, () => false);
    if (created) count += 1;
  }
  // Le conseil est noté « cherché » : on ne le recherche pas à chaque passage (on peut relancer depuis la console).
  await prisma.adviceEquivalent.upsert({
    where: { targetKey_ean: { targetKey: target.key, ean: CATALOG_DONE } },
    create: { targetKey: target.key, targetLabel: target.label.slice(0, 200), ean: CATALOG_DONE, label: "", reason: `${found.length} équivalent(s) sur ${candidates.length} produits comparés`, status: "REMOVED" },
    update: { reason: `${found.length} équivalent(s) sur ${candidates.length} produits comparés`, createdAt: new Date() },
  });
  return count;
}

function anthropicClient(): { client: Anthropic; model: string } | { error: string } {
  const ai = getAIProvider();
  const apiKey = getEnv().ANTHROPIC_API_KEY;
  if (ai.info.capability !== "LIVE" || !ai.info.id.startsWith("anthropic:") || !apiKey) return { error: "Le modèle Anthropic n'est pas disponible sur ce serveur." };
  return { client: new Anthropic({ apiKey, timeout: CALL_TIMEOUT_MS, maxRetries: 1 }), model: ai.info.id.slice("anthropic:".length) };
}

// ---------------------------------------------------------------- Les suggestions du robot (Donna, 2 déc. 2026)

type RobotRow = { id: string; drugLabel: string; productName: string; productBrand: string | null; productEan: string | null; productCategory: string; productTags: string[]; reason: string };

/** Une suggestion du robot vue comme un conseil dont on cherche les équivalents : « robot:<id> ». */
export function robotTarget(row: RobotRow): EquivalentTarget {
  return {
    key: `robot:${row.id}`,
    label: `${row.drugLabel.replace(/,.*$/, "").trim()} → ${row.productName}`,
    need: row.reason,
    category: row.productCategory,
    tags: row.productTags,
    preferWords: [row.productName, row.productBrand ?? ""].filter(Boolean),
    referenceEan: row.productEan,
    referenceName: row.productName,
  };
}

const ROBOT_FIELDS = { id: true, drugLabel: true, productName: true, productBrand: true, productEan: true, productCategory: true, productTags: true, reason: true } as const;

/**
 * « Chercher les produits similaires avec VIDAL » sur une suggestion du robot : Donna coche ceux qu'elle garde. Validée, la
 * suggestion emporte ses équivalents cochés (`carryEquivalents`) : chaque pharmacie propose celui qu'elle a en stock.
 */
export async function searchRobotEquivalents(proposalId: string): Promise<{ found: number } | { error: string }> {
  if (!vidalConfigured()) return { error: "VIDAL n'est pas branché sur ce serveur." };
  const ai = anthropicClient();
  if ("error" in ai) return ai;
  const row = await prisma.robotRuleProposal.findUnique({ where: { id: proposalId }, select: ROBOT_FIELDS });
  if (!row) return { error: "Suggestion introuvable." };
  return { found: await searchOneTarget(robotTarget(row), await sharedCatalog(), ai.client, ai.model) };
}

/** Toutes les suggestions en attente sans recherche d'équivalents, quelques-unes par appel (le script de nuit boucle). */
export async function searchPendingRobotEquivalents(max = 5): Promise<{ searched: number; found: number; remaining: number; errors: string[] } | { error: string }> {
  if (!vidalConfigured()) return { error: "VIDAL n'est pas branché sur ce serveur." };
  const ai = anthropicClient();
  if ("error" in ai) return ai;
  const [rows, done] = await Promise.all([
    prisma.robotRuleProposal.findMany({ where: { status: "PENDING" }, orderBy: [{ occurrences: "desc" }, { createdAt: "asc" }], select: ROBOT_FIELDS, take: 2000 }),
    prisma.adviceEquivalent.findMany({ where: { ean: CATALOG_DONE, targetKey: { startsWith: "robot:" } }, select: { targetKey: true } }),
  ]);
  const seen = new Set(done.map((row) => row.targetKey));
  const queue = rows.filter((row) => !seen.has(`robot:${row.id}`));
  const batch = queue.slice(0, max);
  const report = { searched: 0, found: 0, remaining: Math.max(0, queue.length - batch.length), errors: [] as string[] };
  if (batch.length === 0) return report;
  const catalog = await sharedCatalog();
  for (const row of batch) {
    try {
      report.found += await searchOneTarget(robotTarget(row), catalog, ai.client, ai.model);
      report.searched += 1;
    } catch (error) {
      report.errors.push(`${row.drugLabel} : ${error instanceof Error ? error.message : "erreur"}`);
    }
  }
  return report;
}

/**
 * À la validation d'une suggestion : ses équivalents non écartés suivent le conseil créé, CHACUN AVEC SON ÉTAT. Un équivalent
 * que personne n'a relu reste « à relire » (Donna, 15 déc. 2026 : rien de proposé par l'IA ne se valide tout seul — c'est ainsi
 * qu'un ACCU-CHEK MOBILE, « équivalent » jamais relu, aurait pu passer au comptoir).
 */
export async function carryEquivalents(fromKey: string, toKey: string, toLabel: string, decidedByName: string): Promise<number> {
  const rows = await prisma.adviceEquivalent.findMany({ where: { targetKey: fromKey, ean: { notIn: [NONE, CATALOG_DONE] }, status: { not: "REMOVED" } } });
  let count = 0;
  for (const row of rows) {
    const reviewed = row.status === "VALIDATED";
    const state = reviewed ? { status: "VALIDATED" as const, decidedAt: row.decidedAt ?? new Date(), decidedByName: row.decidedByName ?? decidedByName } : { status: "ACTIVE" as const, decidedAt: null, decidedByName: null };
    await prisma.adviceEquivalent.upsert({
      where: { targetKey_ean: { targetKey: toKey, ean: row.ean } },
      create: { targetKey: toKey, targetLabel: toLabel.slice(0, 200), ean: row.ean, label: row.label, brand: row.brand, reason: row.reason, ...state },
      update: state,
    });
    count += 1;
  }
  return count;
}

/** Les équivalents déjà trouvés pour des suggestions (« robot:<id> »), et si la recherche a eu lieu. */
export async function equivalentsByTarget(targetKeys: string[]): Promise<Map<string, { searched: boolean; items: { id: string; label: string; brand: string | null; reason: string; kept: boolean }[] }>> {
  const out = new Map<string, { searched: boolean; items: { id: string; label: string; brand: string | null; reason: string; kept: boolean }[] }>();
  if (targetKeys.length === 0) return out;
  const rows = await prisma.adviceEquivalent.findMany({ where: { targetKey: { in: targetKeys } }, orderBy: { label: "asc" } });
  for (const row of rows) {
    const entry = out.get(row.targetKey) ?? { searched: false, items: [] };
    if (isMarker(row.ean)) entry.searched = true;
    else entry.items.push({ id: row.id, label: row.label, brand: row.brand, reason: row.reason, kept: row.status !== "REMOVED" });
    out.set(row.targetKey, entry);
  }
  return out;
}

// ---------------------------------------------------------------- Ce que lit l'analyse

/** Les équivalents VALIDÉS des conseils déclenchés par un médicament : clé de la règle → codes-barres. */
export async function loadRuleEquivalents(): Promise<Record<string, string[]>> {
  const rows = await prisma.adviceEquivalent.findMany({ where: { status: "VALIDATED", targetKey: { startsWith: "rule:" } }, select: { targetKey: true, ean: true } });
  const out: Record<string, string[]> = {};
  for (const row of rows) (out[row.targetKey.slice("rule:".length)] ??= []).push(row.ean);
  return out;
}

// ---------------------------------------------------------------- La console

export type EquivalentGroupView = {
  targetKey: string;
  targetLabel: string;
  items: { id: string; label: string; brand: string | null; ean: string; reason: string; status: "ACTIVE" | "VALIDATED" | "REMOVED"; decidedByName: string | null }[];
};

export async function listEquivalentGroups(): Promise<{ groups: EquivalentGroupView[]; searchedTargets: number }> {
  const rows = await prisma.adviceEquivalent.findMany({ orderBy: [{ targetLabel: "asc" }, { label: "asc" }], take: 5000 });
  const groups = new Map<string, EquivalentGroupView>();
  let searchedTargets = 0;
  for (const row of rows) {
    if (isMarker(row.ean)) {
      searchedTargets += 1;
      continue;
    }
    const group = groups.get(row.targetKey) ?? { targetKey: row.targetKey, targetLabel: row.targetLabel, items: [] };
    group.items.push({ id: row.id, label: row.label, brand: row.brand, ean: row.ean, reason: row.reason, status: row.status, decidedByName: row.decidedByName });
    groups.set(row.targetKey, group);
  }
  return { groups: [...groups.values()], searchedTargets };
}

export async function decideEquivalents(admin: { fullName: string }, ids: string[], decision: "VALIDATED" | "REMOVED" | "ACTIVE"): Promise<number> {
  const result = await prisma.adviceEquivalent.updateMany({
    where: { id: { in: ids }, ean: { notIn: [NONE, CATALOG_DONE] } },
    data: decision === "ACTIVE" ? { status: "ACTIVE", decidedAt: null, decidedByName: null } : { status: decision, decidedAt: new Date(), decidedByName: admin.fullName },
  });
  return result.count;
}

// ---------------------------------------------------------------- Les produits précis d'un conseil

/**
 * « Produits proposés au comptoir » (Donna, 15 déc. 2026) : la pharmacienne choisit UN produit précis pour un conseil déclenché
 * par un médicament. Il est validé à son nom : au comptoir, le conseil ne propose que ces produits-là.
 */
export async function addRuleProduct(admin: { fullName: string }, ruleKey: string, ruleTitle: string, product: { ean: string; name: string; brand: string | null }): Promise<void> {
  const state = { status: "VALIDATED" as const, decidedAt: new Date(), decidedByName: admin.fullName };
  await prisma.adviceEquivalent.upsert({
    where: { targetKey_ean: { targetKey: `rule:${ruleKey}`, ean: product.ean } },
    create: { targetKey: `rule:${ruleKey}`, targetLabel: ruleTitle.slice(0, 200), ean: product.ean, label: product.name.slice(0, 200), brand: product.brand, reason: `Choisi par ${admin.fullName}`, ...state },
    update: state,
  });
}
