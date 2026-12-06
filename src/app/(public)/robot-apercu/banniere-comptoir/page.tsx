import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LiveBanner } from "./live-banner";

export const metadata: Metadata = { title: "La bannière au comptoir : ce qu'on peut améliorer", robots: { index: false, follow: false } };

/**
 * La revue de la bannière du poste (fondateur, 6 déc. 2026). Ses choix pour la bannière fermée sont branchés dans la vraie
 * bannière (mix-island.tsx) ; ici, la vraie bannière fermée puis ouverte sur une vente d'exemple, et les améliorations
 * proposées pour la bannière ouverte, numérotées pour qu'il choisisse. Développement seulement.
 */

type Idea = { title: string; counter: string; state: "PRÊT" | "DONNÉE" };

const CLOSED_IDEAS: Idea[] = [
  { title: "Le nom du produit lisible", counter: "« Aequasyal, spray buccal » (nom VIDAL) au lieu de « AEQUASYAL SPRAY BUCCAL 20ML » abrégé par LGPI.", state: "PRÊT" },
  { title: "Un petit ⚠ rouge, seulement si une précaution compte", counter: "Juste le signe à côté du nom ; le texte se lit en ouvrant. Rien pour « allergie à l'un des composants ».", state: "PRÊT" },
  { title: "Un conseil vendu passe en bas, grisé", counter: "Le logiciel de caisse dit qu'il est vendu : la coche verte apparaît et la carte laisse la place aux autres.", state: "PRÊT" },
  { title: "Le stock avec sa date", counter: "« 6 au 2 déc. » au lieu de « Stock à vérifier » quand le fichier de stock a plus de 3 jours.", state: "PRÊT" },
  { title: "Deux conseils pour le même médicament : un seul titre", counter: "« POUR ZOLPIDEM » une fois, les deux produits dessous.", state: "PRÊT" },
];

const OPEN_IDEAS: Idea[] = [
  { title: "La réponse remplace le produit d'un clic", counter: "« Oui, la nuit » → GUM Hydral gel, avec un bouton « Proposer celui-ci » : la carte passe au gel, prix et stock compris.", state: "PRÊT" },
  { title: "Une réponse peut mener à une autre question", counter: "« Appareil dentaire : oui » → « Douleur aux gencives ? » → le bon produit. À écrire avec toi et Donna, conseil par conseil, dans la console.", state: "DONNÉE" },
  { title: "« Sans interaction avec le Zolpidem »", counter: "Une pastille verte, seulement quand c'est vérifié.", state: "PRÊT" },
  { title: "Combien pour tout le traitement", counter: "« Pour 28 jours : 1 flacon ». Il faut la contenance du produit.", state: "DONNÉE" },
  { title: "« Pourquoi ? » replié", counter: "Un petit lien « Pourquoi ? » qui dit en une phrase : « bouche sèche fréquente sous zolpidem ». Caché tant qu'on ne clique pas.", state: "PRÊT" },
];

const STATE_LABEL: Record<Idea["state"], { text: string; cls: string }> = {
  PRÊT: { text: "Faisable tout de suite", cls: "bg-emerald-50 text-emerald-800" },
  DONNÉE: { text: "Il manque une information", cls: "bg-amber-50 text-amber-800" },
};

function IdeaList({ title, ideas, letter }: { title: string; ideas: Idea[]; letter: string }) {
  return (
    <div>
      <p className="text-[12px] font-bold tracking-[0.14em] uppercase text-[#5B6B66]">{title}</p>
      <ol className="mt-2 space-y-2">
        {ideas.map((idea, index) => (
          <li key={idea.title} className="rounded-xl border border-[#E3EBE8] bg-white p-3.5">
            <div className="flex items-start justify-between gap-2">
              <p className="text-[14.5px] leading-[19px] font-bold">
                <span className="mr-1 inline-flex h-[20px] min-w-[26px] items-center justify-center rounded-full bg-amber-400 px-1 align-middle text-[11px] font-extrabold text-amber-950">{letter}{index + 1}</span> {idea.title}
              </p>
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATE_LABEL[idea.state].cls}`}>{STATE_LABEL[idea.state].text}</span>
            </div>
            <p className="mt-1.5 text-[13.5px] leading-[20px] text-[#3B4B46]">{idea.counter}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}

export default function BanniereComptoirPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main className="min-h-screen bg-[#F6F8F7] px-4 py-10 text-[#0F2B26]">
      <div className="mx-auto max-w-5xl">
        <p className="text-[12px] font-bold tracking-[0.14em] uppercase text-[#0E8A7B]">Bannière du poste · propositions</p>
        <h1 className="mt-1 text-[30px] leading-[36px] font-extrabold tracking-[-0.02em]">La bannière au comptoir</h1>

        <h2 className="mt-8 text-[20px] font-extrabold">1 · Fermée, comme au comptoir</h2>
        <p className="mt-1 max-w-3xl text-[14px] leading-[21px] text-[#5B6B66]">Par conseil : pour quel médicament, le produit, le prix et le stock. Rien d&apos;autre. Cliquez un conseil : il s&apos;ouvre à la place de la liste, la croix ramène à la liste.</p>
        <div className="mt-4">
          <LiveBanner opened={false} />
        </div>

        <h2 className="mt-10 text-[20px] font-extrabold">2 · Ouverte, après un clic sur le Zolpidem</h2>
        <p className="mt-1 max-w-3xl text-[14px] leading-[21px] text-[#5B6B66]">Dans cet ordre : comment le prendre, la précaution qui compte (en rouge), les questions à poser — chaque réponse dit quoi faire et propose un autre produit du stock —, puis l&apos;autre choix en stock. Une question sans réponse écrite ne s&apos;affiche pas. Essayez « Oui, la nuit ».</p>
        <div className="mt-4">
          <LiveBanner opened />
        </div>
        <p className="mt-2 text-[12.5px] text-[#5B6B66]">Vente d&apos;exemple : produits et prix fictifs.</p>

        <h2 className="mt-12 text-[20px] font-extrabold">3 · D&apos;autres idées</h2>
        <div className="mt-4 grid gap-6 md:grid-cols-2">
          <IdeaList title="Fermée" ideas={CLOSED_IDEAS} letter="F" />
          <IdeaList title="Ouverte" ideas={OPEN_IDEAS} letter="O" />
        </div>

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
