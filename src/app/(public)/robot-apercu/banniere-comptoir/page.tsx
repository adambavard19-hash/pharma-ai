import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { IdeaBanners } from "./idea-banners";
import { LiveBanner } from "./live-banner";

export const metadata: Metadata = { title: "La bannière au comptoir : ce qu'on peut améliorer", robots: { index: false, follow: false } };

/**
 * La revue de la bannière du poste (fondateur, 6 déc. 2026). Ses choix pour la bannière fermée sont branchés dans la vraie
 * bannière (mix-island.tsx) ; ici, la vraie bannière fermée puis ouverte sur une vente d'exemple, et les améliorations
 * proposées pour la bannière ouverte, numérotées pour qu'il choisisse. Développement seulement.
 */

export default function BanniereComptoirPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main className="min-h-screen bg-[#F6F8F7] px-4 py-10 text-[#0F2B26]">
      <div className="mx-auto max-w-5xl">
        <p className="text-[12px] font-bold tracking-[0.14em] uppercase text-[#0E8A7B]">Bannière du poste · propositions</p>
        <h1 className="mt-1 text-[30px] leading-[36px] font-extrabold tracking-[-0.02em]">La bannière au comptoir</h1>

        <h2 className="mt-8 text-[20px] font-extrabold">1 · Fermée, comme au comptoir</h2>
        <p className="mt-1 max-w-3xl text-[14px] leading-[21px] text-[#5B6B66]">Par conseil : pour quel médicament, le produit, le prix et le stock. Rien d&apos;autre. Cliquez un conseil ou la routine : ils s&apos;ouvrent à la place de la liste, la croix ramène à la liste. Dans un conseil ouvert ou une routine, cliquez le nom d&apos;un produit : sa fiche VIDAL s&apos;ouvre.</p>
        <div className="mt-4">
          <LiveBanner opened={false} />
        </div>

        <h2 className="mt-10 text-[20px] font-extrabold">2 · Ouverte, après un clic sur le Zolpidem</h2>
        <p className="mt-1 max-w-3xl text-[14px] leading-[21px] text-[#5B6B66]">Dans cet ordre : comment le prendre, la précaution qui compte (en rouge), les questions à poser — chaque réponse dit quoi faire et propose un autre produit du stock —, puis l&apos;autre choix en stock. Une question sans réponse écrite ne s&apos;affiche pas. Essayez « Oui, la nuit ».</p>
        <div className="mt-4">
          <LiveBanner opened />
        </div>
        <p className="mt-2 text-[12.5px] text-[#5B6B66]">Vente d&apos;exemple : produits et prix fictifs.</p>

        <h2 className="mt-12 text-[20px] font-extrabold">3 · D&apos;autres idées, en bannière</h2>
        <p className="mt-1 max-w-3xl text-[14px] leading-[21px] text-[#5B6B66]">Maquettes : produits et prix d&apos;exemple. P = le moteur, F = bannière fermée, O = bannière ouverte. Dis-moi les codes que tu gardes.</p>
        <IdeaBanners />

        <div className="mt-8 rounded-2xl border border-[#E3EBE8] bg-white p-5">
          <p className="text-[16px] font-bold">Ce qu&apos;on ne mettra pas, exprès</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-[14px] leading-[21px] text-[#5B6B66]">
            <li>La marge : jamais au comptoir.</li>
            <li>L&apos;historique du patient (« il l&apos;a déjà acheté ») : ce sont des données de santé liées à une personne.</li>
            <li>Un conseil non validé par toi ou Donna.</li>
            <li>Un raccourci clavier : la bannière ne prend jamais le clavier de LGPI.</li>
          </ul>
        </div>
      </div>
    </main>
  );
}
