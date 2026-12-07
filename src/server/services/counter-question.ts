import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { getAIProvider } from "@/server/ai/registry";
import { getEnv } from "@/config/env";
import { vidalAlerts, vidalConfigured, vidalSheet } from "@/server/vidal/facts";
import { findByName } from "@/server/vidal/banner-fiche";
import { ficheOf, type BannerFiche } from "@/core/vidal/fiche";

/**
 * La question libre du pharmacien, bannière au repos (fondateur, 7 déc. 2026 : « il clique sur la bannière, il tape la question,
 * et il a la réponse grâce à VIDAL »).
 *
 * 1. Le modèle relève les médicaments, marques ou substances cités (rien d'autre).
 * 2. Leur fiche VIDAL est lue, et les alertes VIDAL quand il y en a plusieurs (interactions).
 * 3. Le modèle répond SEULEMENT avec ces textes VIDAL : ce que VIDAL ne dit pas, il le dit, il n'invente rien.
 * Aucun produit cité (« mal de gorge, adulte ») : ce n'est pas une question pour VIDAL, la bannière montre les conseils en stock.
 * Rien du patient ne part : la question écrite seulement.
 */

export const QUESTION_MAX = 300;
const FAST_MODEL = "claude-haiku-5-5";

export type CounterQuestionResult =
  | { ok: true; kind: "vidal"; answer: string; sources: string[] }
  | { ok: true; kind: "conseils" }
  | { ok: false; error: string };

const EXTRACT = [
  "Tu lis une question posée par un pharmacien d'officine, en France.",
  "Relève les médicaments, marques de produits de santé ou substances actives cités, tels qu'écrits, avec leur dosage s'il est écrit (« Ibuprofène 400 » → « Ibuprofène 400 mg »).",
  "Pas les symptômes, pas les maladies, pas les situations (grossesse, enfant…).",
  'Réponds UNIQUEMENT en JSON : {"produits": ["…"]} — au plus 3, liste vide s\'il n\'y en a aucun.',
].join("\n");

const ANSWER = [
  "Tu aides un pharmacien d'officine, en France, au comptoir, pendant qu'un patient attend.",
  "Tu réponds UNIQUEMENT à partir des extraits VIDAL fournis. Rien d'autre : ni tes connaissances, ni une autre source.",
  "Si les extraits ne permettent pas de répondre, dis exactement ce que VIDAL ne précise pas et renvoie au RCP complet ou au médecin.",
  "Réponds en français, en 3 phrases courtes au plus (60 mots en tout), directement (oui / non / avec prudence d'abord), sans titre ni liste.",
  "Reprends les chiffres de VIDAL tels quels (doses, âges, délais). N'invente jamais une posologie, une contre-indication ni une interaction.",
].join("\n");

function textOf(response: Anthropic.Message): string {
  return response.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join(" ").trim();
}

function excerpt(fiche: BannerFiche & { otherDose?: boolean }): string {
  const cut = (text: string | null, max: number) => (text ? text.replace(/\s+/g, " ").slice(0, max) : "non précisé");
  return [
    `### ${fiche.name}${fiche.otherDose ? " (dosage différent de celui demandé)" : ""} — ${fiche.kindLabel}`,
    `Ce que c'est : ${cut(fiche.what, 200)}`,
    `Indications : ${cut(fiche.indications.join(" ; "), 600)}`,
    `Posologie / mode d'emploi : ${cut(fiche.howTo, 1200)}`,
    `Contre-indications : ${cut(fiche.contraindications.join(" ; "), 800)}`,
    `Grossesse / allaitement : ${cut(fiche.pregnancy, 2500)}`,
    `Précautions : ${cut(fiche.precautions, 900)}`,
    `Effets indésirables : ${cut(fiche.sideEffects.join(" ; "), 400)}`,
  ].join("\n");
}

export async function answerCounterQuestion(params: { question: string; pharmacyIsDemo?: boolean }): Promise<CounterQuestionResult> {
  const question = params.question.replace(/\s+/g, " ").trim().slice(0, QUESTION_MAX);
  if (question.length < 2) return { ok: false, error: "Question vide." };
  const ai = getAIProvider({ demo: Boolean(params.pharmacyIsDemo) });
  const apiKey = getEnv().ANTHROPIC_API_KEY;
  if (!vidalConfigured() || ai.info.capability !== "LIVE" || !ai.info.id.startsWith("anthropic:") || !apiKey) return { ok: false, error: "La réponse VIDAL n'est pas disponible pour le moment." };
  // Un modèle rapide (fondateur, 7 déc. 2026 : « beaucoup trop lent, le pharmacien n'a pas le temps d'attendre ») : il ne fait
  // que relever des noms puis reformuler des extraits VIDAL, pas besoin du plus lourd.
  const model = FAST_MODEL;
  const client = new Anthropic({ apiKey, timeout: 15_000, maxRetries: 1 });
  try {
    const extracted = textOf(await client.messages.create({ model, max_tokens: 200, thinking: { type: "disabled" }, system: EXTRACT, messages: [{ role: "user", content: question }] }));
    const json = extracted.match(/\{[\s\S]*\}/)?.[0];
    const names = (json ? ((JSON.parse(json) as { produits?: unknown }).produits ?? []) : []) as unknown[];
    const wanted = names.filter((name): name is string => typeof name === "string" && name.trim().length >= 2).map((name) => name.trim().slice(0, 80)).slice(0, 3);
    if (wanted.length === 0) return { ok: true, kind: "conseils" };
    // Le dosage écrit juste après le nom (« Ibuprofène 400 ») reste attaché au produit, même si le modèle l'a laissé de côté.
    const fold = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const folded = fold(question);
    for (const [index, name] of wanted.entries()) {
      if (/\d/.test(name)) continue;
      const at = folded.indexOf(fold(name));
      const dose = at >= 0 ? folded.slice(at + name.length).match(/^\s*(\d+(?:[.,]\d+)?)\s?(mg|g)?\b/) : null;
      if (dose) wanted[index] = `${name} ${dose[1]} ${dose[2] ?? "mg"}`;
    }

    const found = (await Promise.all(wanted.map(async (name) => {
      const { hit, otherDose } = await findByName(name);
      const sheet = hit ? await vidalSheet(hit.vidalId, { withDocument: true }) : null;
      return hit && sheet ? { id: hit.vidalId, fiche: { ...ficheOf(sheet), ...(otherDose ? { otherDose: true } : {}) } } : null;
    }))).filter((entry) => entry !== null);
    if (found.length === 0) return { ok: true, kind: "vidal", answer: `VIDAL ne trouve pas ${wanted.join(", ")}. Vérifiez l'orthographe ou le nom exact du produit.`, sources: [] };

    const alerts = found.length > 1 ? await vidalAlerts(found.map((entry) => entry.id)).catch(() => []) : [];
    const context = [
      ...found.map((entry) => excerpt(entry.fiche)),
      found.length > 1 ? `### Alertes VIDAL pour ces produits pris ensemble\n${alerts.length ? alerts.map((alert) => `- ${alert.level ?? alert.type} : ${alert.title}. ${alert.text.replace(/\s+/g, " ").slice(0, 500)}`).join("\n") : "Aucune alerte VIDAL (aucune interaction signalée)."}` : null,
    ].filter(Boolean).join("\n\n");
    const answer = textOf(await client.messages.create({ model, max_tokens: 700, thinking: { type: "disabled" }, system: ANSWER, messages: [{ role: "user", content: `Extraits VIDAL :\n\n${context}\n\nQuestion du pharmacien : ${question}` }] })).replace(/\s+/g, " ").replace(/^(.{0,1200}[.!?])[\s\S]*$/, "$1");
    if (!answer) return { ok: false, error: "Pas de réponse." };
    return { ok: true, kind: "vidal", answer, sources: found.map((entry) => entry.fiche.name) };
  } catch (error) {
    console.error("[poste] question VIDAL impossible", error);
    return { ok: false, error: "VIDAL n'a pas pu répondre. Réessayez." };
  }
}
