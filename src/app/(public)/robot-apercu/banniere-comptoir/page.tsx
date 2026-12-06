import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "La bannière au comptoir : ce qu'on peut améliorer", robots: { index: false, follow: false } };

/**
 * La revue de la bannière du poste (fondateur, 6 déc. 2026 : « comment tu pourrais améliorer encore plus cette bannière ?
 * pense au pharmacien, à son utilité, à tout au comptoir »). Aujourd'hui (sa photo, Zolpidem) à gauche, la proposition à
 * droite, puis chaque idée numérotée pour qu'il choisisse. Développement seulement ; rien n'est branché.
 */

const C = { ink: "#0F2B26", green: "#0E8A7B", deep: "#0A5C46", muted: "#5B6B66", soft: "#F3F7F5", line: "#E3EBE8", red: "#B42318" } as const;

function Frame({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div>
      <p className="mb-2 text-[12px] font-bold tracking-[0.14em] uppercase" style={{ color: C.muted }}>
        {label}
      </p>
      <div className="w-[420px] max-w-full rounded-[26px] p-2.5 shadow-[0_10px_30px_rgba(10,92,70,.18)]" style={{ background: "linear-gradient(135deg,#7FD3B0,#3FAF86)" }}>
        <div className="flex items-center justify-between px-2 pb-2">
          <span className="text-[12px] font-extrabold tracking-[0.3em]" style={{ color: C.deep }}>
            ✚ PHARMABOOST
          </span>
          <span className="rounded-full bg-white/90 px-3 py-1 text-[12px] font-bold" style={{ color: C.deep }}>
            — Réduire
          </span>
        </div>
        {children}
      </div>
    </div>
  );
}

function Today() {
  return (
    <Frame label="Aujourd'hui (ta photo)">
      <div className="flex items-center gap-3 rounded-[20px] bg-white p-4">
        <span className="inline-flex size-[52px] shrink-0 items-center justify-center rounded-xl text-[17px] font-extrabold text-white" style={{ background: "linear-gradient(135deg,#14A374,#0A5C46)" }}>
          BI
        </span>
        <div className="min-w-0">
          <p className="text-[17px] leading-[21px] font-bold" style={{ color: C.ink }}>
            BDEN INAVA POWER RECH ROSE GOLD
          </p>
          <p className="text-[13px]" style={{ color: C.muted }}>
            pour ZOLPIDEM ZENTIVA 10 mg
          </p>
          <p className="mt-1 inline-block rounded-full px-2 py-0.5 text-[12px]" style={{ background: C.soft, color: C.muted }}>
            ● Stock à vérifier
          </p>
        </div>
      </div>
    </Frame>
  );
}

function Proposed() {
  return (
    <Frame label="Proposée">
      <div className="space-y-2.5 rounded-[20px] bg-white p-4" style={{ color: C.ink }}>
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-bold tracking-[0.14em] uppercase" style={{ color: C.green }}>
            Pour Zolpidem · <Num n={1} />
          </p>
          <p className="text-[11px] font-semibold" style={{ color: C.green }}>
            ✓ Validé par Donna <Num n={5} />
          </p>
        </div>
        <p className="text-[20px] leading-[25px] font-extrabold tracking-[-0.02em]">« Vous avez la bouche sèche au réveil ? »</p>
        <div className="flex items-center gap-3 rounded-2xl p-2.5" style={{ background: C.soft }}>
          <span className="inline-flex size-[48px] shrink-0 items-center justify-center rounded-xl bg-white text-[22px] ring-1" style={{ borderColor: C.line }} aria-hidden="true">
            🧴
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[15px] leading-[19px] font-bold">
              Aequasyal, spray buccal <Num n={2} />
            </p>
            <p className="text-[12.5px]" style={{ color: C.muted }}>
              2 pulvérisations, 3 fois par jour
            </p>
          </div>
          <div className="text-right">
            <p className="text-[15px] font-extrabold">12,90 €</p>
            <p className="text-[11.5px] font-semibold text-emerald-700">
              En stock · 6 <Num n={3} />
            </p>
          </div>
        </div>
        <p className="rounded-lg px-2.5 py-1.5 text-[12.5px] font-semibold" style={{ background: "#FEF3F2", color: C.red }}>
          ⚠ Pas d&apos;huile essentielle chez l&apos;enfant de moins de 6 ans <Num n={7} />
        </p>
        <div className="grid grid-cols-2 gap-2">
          <span className="rounded-xl py-2.5 text-center text-[15px] font-bold text-white" style={{ background: C.green }}>
            Vendu
          </span>
          <span className="rounded-xl py-2.5 text-center text-[15px] font-bold ring-1" style={{ color: C.ink, borderColor: C.line, boxShadow: `inset 0 0 0 1px ${C.line}` }}>
            Non vendu
          </span>
        </div>
        <p className="text-[12.5px]" style={{ color: C.muted }}>
          Autre choix en stock : <span className="font-semibold underline" style={{ color: C.ink }}>Gum Hydral gel</span> <Num n={6} />
        </p>
      </div>
    </Frame>
  );
}

function Num({ n }: { n: number }) {
  return (
    <span className="ml-0.5 inline-flex size-[18px] items-center justify-center rounded-full bg-amber-400 align-middle text-[10.5px] font-extrabold text-amber-950" aria-label={`idée ${n}`}>
      {n}
    </span>
  );
}

type Idea = { title: string; counter: string; why: string; state: "PRÊT" | "DONNÉE" | "FAIT" };

const IDEAS: Idea[] = [
  {
    title: "La question à poser, en gros, avant le produit",
    counter: "Le patient est devant toi : tu n'as pas le temps de lire une raison. Tu lis une phrase, tu la dis, la conversation démarre.",
    why: "Aujourd'hui le plus gros texte est le nom du produit. Or c'est la question qui fait vendre, pas le nom. Elle existe déjà dans chaque conseil validé (la « phrase du comptoir »).",
    state: "PRÊT",
  },
  {
    title: "Un nom de produit propre, lisible d'un coup d'œil",
    counter: "« Aequasyal, spray buccal » se dit au patient ; « BDEN INAVA POWER RECH ROSE GOLD » non.",
    why: "Le nom vient du fichier de LGPI, abrégé. On a le nom officiel par VIDAL grâce au code-barres : on l'affiche, avec la forme (spray, gel, comprimé).",
    state: "PRÊT",
  },
  {
    title: "Le stock dit avec sa date, pas « à vérifier »",
    counter: "« 6 au 2 déc. » te dit d'aller voir en rayon ; « Stock à vérifier » ne te dit rien.",
    why: "« Stock à vérifier » s'affiche quand le fichier de stock a 3 jours ou plus. Une seule ligne en haut (« Stock du 2 déc., à renvoyer ») suffit, et chaque carte garde son chiffre en gris avec sa date. Le prix, lui, reste caché tant que le stock n'est pas frais (prix jamais faux).",
    state: "PRÊT",
  },
  {
    title: "« Vendu » / « Non vendu » sur la carte, sans l'ouvrir",
    counter: "Un seul geste à la fin de la vente, deux gros boutons. Plus de bilans justes, plus de chiffres justes dans Résultats.",
    why: "Aujourd'hui il faut ouvrir la carte pour répondre. Beaucoup de ventes finissent sans réponse : elles ne comptent ni pour l'équipe ni pour le bilan.",
    state: "PRÊT",
  },
  {
    title: "« Validé par Donna » sur chaque conseil",
    counter: "Le pharmacien sait qu'un confrère a relu ce conseil : il le propose avec assurance.",
    why: "C'est aussi la règle d'or rendue visible : seuls vos conseils validés passent. Si un conseil sort sans cette mention, c'est un défaut et on le voit tout de suite.",
    state: "PRÊT",
  },
  {
    title: "Un autre choix en un geste",
    counter: "Le patient dit « je préfère un gel » ou le produit n'est pas sur l'étagère : un clic, la carte passe au second produit.",
    why: "PharmaBoost calcule déjà jusqu'à trois produits adaptés au même besoin ; on ne montre aujourd'hui que le premier sur la carte fermée.",
    state: "PRÊT",
  },
  {
    title: "La précaution en rouge, seulement quand elle existe",
    counter: "Le piège à ne pas oublier saute aux yeux (enfant, grossesse, interaction), sans lire la fiche.",
    why: "Les mises en garde sont déjà dans la fiche ouverte. Une seule ligne, la plus importante, sur la carte fermée.",
    state: "PRÊT",
  },
  {
    title: "Sans photo : rien",
    counter: "Plus de pastille verte aux initiales. La carte est plus sobre et plus pro.",
    why: "Fait aujourd'hui et mis en ligne. La photo apparaît dès que le produit a sa photo studio.",
    state: "FAIT",
  },
  {
    title: "Une ordonnance chargée reste lisible",
    counter: "Sur 6 médicaments : les 3 meilleurs conseils d'abord, rangés par médicament, le reste derrière « + 2 autres ».",
    why: "Le pharmacien ne lit pas 6 cartes pendant une vente. Le classement existe déjà (priorités par famille dans la console).",
    state: "PRÊT",
  },
  {
    title: "Où est le produit dans la pharmacie",
    counter: "« Rayon bouche, étagère 2 » : le préparateur va droit au produit, même nouveau dans l'équipe.",
    why: "Il faut l'emplacement : soit LGPI l'a dans son fichier de stock, soit le titulaire le donne une fois par rayon.",
    state: "DONNÉE",
  },
];

const STATE_LABEL: Record<Idea["state"], { text: string; cls: string }> = {
  PRÊT: { text: "Faisable tout de suite", cls: "bg-emerald-50 text-emerald-800" },
  DONNÉE: { text: "Il manque une information", cls: "bg-amber-50 text-amber-800" },
  FAIT: { text: "Fait, en ligne", cls: "bg-sky-50 text-sky-800" },
};

export default function BanniereComptoirPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main className="min-h-screen bg-[#F6F8F7] px-4 py-10 text-[#0F2B26]">
      <div className="mx-auto max-w-5xl">
        <p className="text-[12px] font-bold tracking-[0.14em] uppercase text-[#0E8A7B]">Bannière du poste · propositions</p>
        <h1 className="mt-1 text-[30px] leading-[36px] font-extrabold tracking-[-0.02em]">Ce que la bannière peut encore faire pour le pharmacien</h1>
        <p className="mt-2 max-w-3xl text-[15px] leading-6 text-[#5B6B66]">
          Au comptoir, le pharmacien a trois secondes et un patient devant lui. La bannière doit lui donner, dans cet ordre : <strong>quoi dire</strong>, <strong>quoi prendre</strong>, <strong>où en est le stock</strong>, et
          un geste pour répondre. Rien ici n&apos;est branché : choisis les numéros que tu veux.
        </p>

        <div className="mt-8 flex flex-wrap items-start gap-8">
          <Today />
          <Proposed />
        </div>
        <p className="mt-3 text-[12.5px] text-[#5B6B66]">Exemple de la proposition : le bon produit pour la bouche sèche sous Zolpidem (spray), comme le dit le conseil validé. Prix et produits : exemples.</p>

        <ol className="mt-10 grid gap-4 md:grid-cols-2">
          {IDEAS.map((idea, index) => (
            <li key={idea.title} className="rounded-2xl border border-[#E3EBE8] bg-white p-5">
              <div className="flex items-start justify-between gap-3">
                <p className="text-[16px] leading-[21px] font-bold">
                  <Num n={index + 1} /> {idea.title}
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
            <li>Un conseil non validé par toi ou Donna, même « pour essayer ».</li>
            <li>Un raccourci clavier : la bannière ne prend jamais le clavier de LGPI.</li>
          </ul>
        </div>
      </div>
    </main>
  );
}
