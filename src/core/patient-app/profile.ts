/** Le profil facultatif de l'espace dans l'appli (fondateur, 2 déc. 2026) : prénom, code postal, tranche d'âge. */
export const AGE_RANGES = [
  { key: "-25", label: "Moins de 25 ans" },
  { key: "25-44", label: "25 à 44 ans" },
  { key: "45-64", label: "45 à 64 ans" },
  { key: "65+", label: "65 ans et plus" },
] as const;
export type AgeRange = (typeof AGE_RANGES)[number]["key"];

export const ageRangeLabel = (key: string | null | undefined) => AGE_RANGES.find((range) => range.key === key)?.label ?? null;

export type AppProfile = { firstName: string | null; postalCode: string | null; ageRange: AgeRange | null };

/** Relu et nettoyé : un prénom court, un code postal français à 5 chiffres, une tranche de la liste. Vide = rien. */
export function parseAppProfile(input: { firstName?: unknown; postalCode?: unknown; ageRange?: unknown }): { ok: true; profile: AppProfile } | { ok: false; error: string } {
  const firstName = typeof input.firstName === "string" ? input.firstName.replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim() : "";
  const postalCode = typeof input.postalCode === "string" ? input.postalCode.replace(/\s+/g, "") : "";
  const ageRange = typeof input.ageRange === "string" ? input.ageRange : "";
  if (firstName.length > 40) return { ok: false, error: "Ce prénom est trop long." };
  if (firstName && !/^[\p{L}][\p{L}' -]*$/u.test(firstName)) return { ok: false, error: "Ce prénom ne semble pas valide." };
  if (postalCode && !/^\d{5}$/.test(postalCode)) return { ok: false, error: "Le code postal compte 5 chiffres." };
  if (ageRange && !AGE_RANGES.some((range) => range.key === ageRange)) return { ok: false, error: "Tranche d'âge inconnue." };
  return { ok: true, profile: { firstName: firstName || null, postalCode: postalCode || null, ageRange: (ageRange || null) as AgeRange | null } };
}
