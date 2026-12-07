import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CompleteBanner } from "./live-banner";

export const metadata: Metadata = { title: "La bannière au comptoir", robots: { index: false, follow: false } };

/**
 * La bannière complète (fondateur, 6 déc. 2026 : « la base de notre bannière, complète, finie, avec toutes les améliorations
 * et les changements qu'on a faits ») : la vraie bannière du poste (mix-island.tsx) sur une vente d'exemple, avec les vraies
 * fiches VIDAL. Développement seulement.
 */

const TRY: { title: string; lines: string[] }[] = [
  {
    title: "Bannière fermée",
    lines: [
      "Les médicaments sont reliés entre eux (ici : infection ORL avec toux, reconnue en interne, sans l'écrire) : 1 à 3 conseils pour toute l'ordonnance, du n° 1 au n° 3, plus la routine.",
      "Par conseil : son rang, le produit, le prix, le stock. Surstock, date courte, challenge en repères. Le médicament concerné se lit en ouvrant.",
      "Un petit ⚠ rouge quand une précaution compte (Lactibiane).",
      "La routine en violet : pour quel médicament, son titre, combien de produits.",
      "3 conseils au plus : la routine compte pour un.",
    ],
  },
  {
    title: "Conseil ouvert (cliquez le Lactibiane)",
    lines: [
      "Il prend la place de la liste ; la croix ramène à la liste.",
      "« ✓ Sans interaction avec Amoxicilline » et « 1 boîte pour les 7 jours d'antibiotique ».",
      "Comment le prendre, la précaution en rouge.",
      "Demandez au patient : « C'est pour un enfant ? Oui » → la forme enfant, puis « Proposer celui-ci » la met à la place.",
      "Autre choix en stock : un clic le met à la place, « Revenir au conseil » ramène.",
    ],
  },
  {
    title: "Fiche VIDAL (cliquez un nom souligné)",
    lines: [
      "Le nom du produit, le médicament (« pour AMOXICILLINE… »), chaque produit de la routine et chaque produit proposé par une réponse.",
      "Résumée et en rubriques : en bref, à quoi ça sert, comment le prendre (quantités en gras), ne pas utiliser si, grossesse. « Toute la fiche VIDAL » pour le détail.",
      "« Retour » ramène là où vous étiez.",
    ],
  },
  {
    title: "Simuler le comptoir (boutons à droite)",
    lines: [
      "« Lactibiane vendu » : le logiciel de caisse l'a validé → coché « Vendu », grisé, en bas. Plus de bouton « Vendu / Non vendu ».",
      "« Fichier de stock vieux de 4 jours » : plus de prix, et « 7 au 2 déc. » au lieu de « Stock à vérifier ».",
    ],
  },
];

export default function BanniereComptoirPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main className="min-h-screen bg-[#F6F8F7] px-4 py-10 text-[#0F2B26]">
      <div className="mx-auto max-w-5xl">
        <p className="text-[12px] font-bold tracking-[0.14em] uppercase text-[#0E8A7B]">Bannière du poste · version complète</p>
        <h1 className="mt-1 text-[30px] leading-[36px] font-extrabold tracking-[-0.02em]">La bannière au comptoir</h1>
        <p className="mt-2 max-w-3xl text-[14px] leading-[21px] text-[#5B6B66]">
          La vraie bannière du poste, avec tout ce que nous avons décidé. Vente d&apos;exemple : un patient avec amoxicilline, prednisolone, Hélicidine et Zolpidem. Produits et prix d&apos;exemple ; les fiches VIDAL sont les vraies.
        </p>

        <div className="mt-6">
          <CompleteBanner />
        </div>

        <h2 className="mt-12 text-[20px] font-extrabold">Ce que vous pouvez essayer</h2>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {TRY.map((block) => (
            <div key={block.title} className="rounded-2xl border border-[#E3EBE8] bg-white p-5">
              <p className="text-[15px] font-bold">{block.title}</p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-[13.5px] leading-[20px] text-[#3B4B46]">
                {block.lines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-8 rounded-2xl border border-[#E3EBE8] bg-white p-5">
          <p className="text-[16px] font-bold">Jamais sur la bannière, exprès</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-[14px] leading-[21px] text-[#5B6B66]">
            <li>La marge (elle sert au choix des conseils, jamais affichée).</li>
            <li>Un conseil non validé par toi ou Donna.</li>
            <li>Une photo inventée : sans photo studio, rien.</li>
            <li>L&apos;historique du patient, et le clavier de LGPI.</li>
          </ul>
        </div>
      </div>
    </main>
  );
}
