import { AGE_RANGES } from "./profile";

/**
 * Les notifications de l'appli patients écrites dans la console (fondateur, 2 déc. 2026) : un titre, un message, l'écran qu'elles
 * ouvrent, et à qui. Jamais un médicament ni une donnée de santé visant une personne : PharmaBoost ne sait pas ce que chacun prend.
 */
export const PUSH_SCREENS = [
  { key: "/app/scanner", label: "Scanner un médicament" },
  { key: "/app/prise-de-sang", label: "Ma prise de sang" },
  { key: "/app/bilans", label: "Mes bilans et mes cures" },
  { key: "/app/offres", label: "Les offres" },
  { key: "/app/ma-pharmacie", label: "Mon espace" },
  { key: "/app", label: "Accueil de l'appli" },
] as const;

export const screenLabel = (key: string) => PUSH_SCREENS.find((screen) => screen.key === key)?.label ?? "Accueil de l'appli";

export type PushAudience = { pharmacyId?: string; ageRange?: string; department?: string };
export type PushCampaignInput = { title: string; body: string; screen: string; audience: PushAudience };

const clean = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/[\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");

export function parsePushCampaign(raw: { title?: unknown; body?: unknown; screen?: unknown; pharmacyId?: unknown; ageRange?: unknown; department?: unknown }): { ok: true; input: PushCampaignInput } | { ok: false; error: string } {
  const title = clean(raw.title, 80);
  const body = clean(raw.body, 240);
  const screen = typeof raw.screen === "string" && PUSH_SCREENS.some((s) => s.key === raw.screen) ? raw.screen : "/app";
  if (title.length < 3) return { ok: false, error: "Écrivez un titre." };
  if (title.length > 60) return { ok: false, error: "Le titre tient en 60 caractères." };
  if (body.length < 5) return { ok: false, error: "Écrivez le message." };
  if (body.length > 180) return { ok: false, error: "Le message tient en 180 caractères." };
  const audience: PushAudience = {};
  const pharmacyId = clean(raw.pharmacyId, 64);
  if (pharmacyId) audience.pharmacyId = pharmacyId;
  const ageRange = clean(raw.ageRange, 8);
  if (ageRange) {
    if (!AGE_RANGES.some((range) => range.key === ageRange)) return { ok: false, error: "Tranche d'âge inconnue." };
    audience.ageRange = ageRange;
  }
  const department = clean(raw.department, 3);
  if (department) {
    if (!/^(\d{2}|2A|2B|97\d?)$/i.test(department)) return { ok: false, error: "Département : deux chiffres (06, 75…)." };
    audience.department = department.toUpperCase();
  }
  return { ok: true, input: { title, body, screen, audience } };
}

/** Le contenu envoyé à Apple : le texte, et l'écran à ouvrir quand on touche la notification. */
export function campaignPayload(input: Pick<PushCampaignInput, "title" | "body" | "screen">): string {
  return JSON.stringify({ aps: { alert: { title: input.title, body: input.body }, sound: "default", "thread-id": "pharmaboost" }, url: input.screen });
}
