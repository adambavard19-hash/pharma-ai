import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LiveBanner } from "./live-banner";

export const metadata: Metadata = { title: "La bannière au comptoir : ce qu'on peut améliorer", robots: { index: false, follow: false } };

/**
 * La revue de la bannière du poste (fondateur, 6 déc. 2026). Ses choix pour la bannière fermée sont branchés dans la vraie
 * bannière (mix-island.tsx) ; ici, la vraie bannière fermée puis ouverte sur une vente d'exemple, et les améliorations
 * proposées pour la bannière ouverte, numérotées pour qu'il choisisse. Développement seulement.
 */

type Idea = { title: string; counter: string; why: string; state: "PRÊT" | "DONNÉE" };

const OPEN_IDEAS: Idea[] = [
  {
    title: "Le « pourquoi » en une phrase, tout en haut",
    counter: "« Bouche sèche fréquente sous zolpidem. » Le pharmacien sait en une ligne pourquoi il propose ce produit, et peut l'expliquer au patient.",
    why: "Aujourd'hui la bannière ouverte ne dit plus pourquoi : elle passe directement à la prise. La raison est déjà écrite dans chaque conseil validé.",
    state: "PRÊT",
  },
  {
    title: "Séparer « À dire au patient » et « Comment le prendre »",
    counter: "À dire : le bénéfice (« hydrate la bouche plusieurs heures »). Comment le prendre : « 1 à 2 pulvérisations, 3 à 4 fois par jour ». Deux blocs, deux usages.",
    why: "Aujourd'hui la posologie est rangée sous « À dire au patient » : le pharmacien lit une notice au lieu d'un argument.",
    state: "PRÊT",
  },
  {
    title: "Les contre-indications et précautions, dans la bannière ouverte aussi",
    counter: "Le pharmacien vérifie avant de vendre : allergie, grossesse, enfant, interaction. En rouge, sans aller chercher la fiche.",
    why: "La bannière fermée montre maintenant la contre-indication, mais la bannière ouverte ne la montre pas : il faut la rajouter, avec les effets indésirables fréquents quand c'est un médicament.",
    state: "PRÊT",
  },
  {
    title: "« Sans interaction avec le Zolpidem »",
    counter: "Une pastille verte qui rassure le pharmacien (et le patient) : le produit conseillé ne gêne pas le traitement.",
    why: "Seulement quand c'est vérifié (le conseil validé le dit, ou la base VIDAL ne signale aucune interaction) ; sinon rien.",
    state: "PRÊT",
  },
  {
    title: "Combien en donner pour tout le traitement",
    counter: "« Pour 28 jours de Zolpidem : 1 flacon » ou « 2 boîtes ». Le pharmacien vend la bonne quantité, du premier coup.",
    why: "La durée est sur l'ordonnance quand elle est lue ; il faut la contenance du produit (VIDAL la donne pour beaucoup de produits).",
    state: "DONNÉE",
  },
  {
    title: "Pourquoi l'autre choix",
    counter: "« GUM Hydral gel — plutôt la nuit, ou si le patient préfère un gel ». Le pharmacien sait quand basculer, avec le stock à côté.",
    why: "Aujourd'hui l'autre choix n'a qu'un nom et un prix. On ajoute une ligne (forme, moment, prix bas) et son stock.",
    state: "PRÊT",
  },
  {
    title: "Un titre plus court, la place pour l'essentiel",
    counter: "Le nom du produit tient sur 3 lignes en gros : on le réduit d'un cran, le prix et le stock passent sur la même ligne.",
    why: "La bannière ouverte doit tenir sans défiler sur l'écran du logiciel, à côté de LGPI.",
    state: "PRÊT",
  },
  {
    title: "Les deux questions : une réponse change la carte",
    counter: "« Appareil dentaire : oui » → la bannière propose directement le produit adapté du stock, ou dit « orienter vers le dentiste ».",
    why: "Les questions sont déjà cliquables, mais beaucoup de conseils n'ont pas encore de réponses écrites : à compléter avec toi et Donna dans la console.",
    state: "DONNÉE",
  },
  {
    title: "« Fiche complète » en un clic",
    counter: "Pour un patient qui pose plus de questions : la fiche entière (composition, notice, VIDAL) s'ouvre dans PharmaBoost.",
    why: "Le lien existe au poste ; on le rend visible en bas de la bannière ouverte, discret.",
    state: "PRÊT",
  },
];

const STATE_LABEL: Record<Idea["state"], { text: string; cls: string }> = {
  PRÊT: { text: "Faisable tout de suite", cls: "bg-emerald-50 text-emerald-800" },
  DONNÉE: { text: "Il manque une information", cls: "bg-amber-50 text-amber-800" },
};

export default function BanniereComptoirPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main className="min-h-screen bg-[#F6F8F7] px-4 py-10 text-[#0F2B26]">
      <div className="mx-auto max-w-5xl">
        <p className="text-[12px] font-bold tracking-[0.14em] uppercase text-[#0E8A7B]">Bannière du poste · propositions</p>
        <h1 className="mt-1 text-[30px] leading-[36px] font-extrabold tracking-[-0.02em]">La bannière au comptoir</h1>

        <h2 className="mt-8 text-[20px] font-extrabold">1 · La vraie bannière, avec tes choix</h2>
        <p className="mt-1 max-w-3xl text-[14px] leading-[21px] text-[#5B6B66]">
          Le médicament en haut à gauche, la prise, le prix et le stock, la contre-indication en rouge, un autre choix en stock. Sans « Vendu / Non vendu » (le logiciel de caisse le dit), sans « Validé par Donna », sans la phrase
          d&apos;accroche. Vente d&apos;exemple : prix et produits fictifs.
        </p>
        <div className="mt-5 flex flex-wrap items-start gap-10">
          <div>
            <p className="mb-2 text-[12px] font-bold tracking-[0.14em] uppercase text-[#5B6B66]">Fermée, comme au comptoir (cliquez un conseil)</p>
            <LiveBanner opened={false} />
          </div>
          <div>
            <p className="mb-2 text-[12px] font-bold tracking-[0.14em] uppercase text-[#5B6B66]">Ouverte, après un clic sur le Zolpidem</p>
            <LiveBanner opened />
          </div>
        </div>

        <h2 className="mt-12 text-[20px] font-extrabold">2 · La bannière ouverte : ce qu&apos;on peut améliorer</h2>
        <p className="mt-1 max-w-3xl text-[14px] leading-[21px] text-[#5B6B66]">Quand le pharmacien clique un conseil, c&apos;est qu&apos;il va le proposer : il lui faut pourquoi, quoi dire, comment le prendre, ce qui l&apos;empêche, et un plan B. Choisis les numéros.</p>
        <ol className="mt-5 grid gap-4 md:grid-cols-2">
          {OPEN_IDEAS.map((idea, index) => (
            <li key={idea.title} className="rounded-2xl border border-[#E3EBE8] bg-white p-5">
              <div className="flex items-start justify-between gap-3">
                <p className="text-[16px] leading-[21px] font-bold">
                  <span className="mr-1 inline-flex size-[22px] items-center justify-center rounded-full bg-amber-400 align-middle text-[12px] font-extrabold text-amber-950">{index + 1}</span> {idea.title}
                </p>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${STATE_LABEL[idea.state].cls}`}>{STATE_LABEL[idea.state].text}</span>
              </div>
              <p className="mt-2 text-[14px] leading-[21px]">
                <strong>Au comptoir :</strong> {idea.counter}
              </p>
              <p className="mt-1.5 text-[13.5px] leading-[20px] text-[#5B6B66]">{idea.why}</p>
            </li>
          ))}
        </ol>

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
