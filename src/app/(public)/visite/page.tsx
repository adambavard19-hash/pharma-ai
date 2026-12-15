import type { Metadata } from "next";
import { connection } from "next/server";
import { loadDemoSlots } from "@/server/services/site-leads";
import { prisma } from "@/server/db/client";
import { VisitDeck } from "./deck";

/**
 * La présentation des visites en pharmacie (fondateur, 15 déc. 2026) : jouée sur l'iPad d'Adam ou d'un commercial, devant le
 * titulaire. Hors du menu, jamais indexée. `?commercial=<identifiant>` attribue la démo réservée au commercial.
 */
export const metadata: Metadata = {
  title: "Présentation",
  robots: { index: false, follow: false },
};

export const viewport = { themeColor: "#EAF3EF" };

/** `?par=donna` → « Donna » : qui présente, noté sur chaque démo réservée (lettres seulement, jamais une saisie libre). */
function presenterOf(value: string | undefined): string | null {
  const name = typeof value === "string" ? value.trim().slice(0, 30) : "";
  if (!/^[a-zà-öø-ÿ][a-zà-öø-ÿ' -]*$/i.test(name)) return null;
  return name.replace(/(^|[ -])(\p{L})/gu, (_m, sep: string, letter: string) => sep + letter.toUpperCase());
}

export default async function VisitPage({ searchParams }: { searchParams: Promise<{ commercial?: string; par?: string }> }) {
  const { commercial, par } = await searchParams;
  // Les créneaux libres, lus à chaque ouverture : ceux qu'une autre officine a pris sont grisés.
  await connection();
  const days = await loadDemoSlots().catch(() => []);
  const rep = typeof commercial === "string" && commercial.length <= 40 ? await prisma.salesRep.findFirst({ where: { id: commercial, isActive: true }, select: { id: true } }).catch(() => null) : null;
  return <VisitDeck days={days} salesRepCode={rep?.id ?? ""} presenter={presenterOf(par)} />;
}
