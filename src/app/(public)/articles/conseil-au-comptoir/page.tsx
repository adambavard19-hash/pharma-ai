import type { Metadata } from "next";
import Link from "next/link";

/**
 * L'article de la newsletter PharmagoraPlus (envoi de février 2027 à plus de 50 000 contacts du monde de la pharmacie) :
 * une page qui ne montre QUE l'article, sans le reste du site (fondateur, 1er déc. 2026). Le texte est celui du fichier Word
 * remis à Pharmagora.
 */

const DIR = "/articles/conseil-au-comptoir";
const TITLE = "PharmaBoost, l'IA qui réinvente le conseil au comptoir";
const SUBTITLE = "Le bon conseil, au bon moment, pour chaque patient : le logiciel qui fait grandir toute l'officine.";

export const metadata: Metadata = {
  title: TITLE,
  description: SUBTITLE,
  openGraph: { title: TITLE, description: SUBTITLE, type: "article", images: [{ url: `${DIR}/image-principale-grande.png`, width: 1170, height: 900 }] },
};

type Section = { heading: string; paragraphs: string[]; image?: { src: string; alt: string } };

const SECTIONS: Section[] = [
  {
    heading: "Un scan, un conseil validé, en une seconde",
    paragraphs: [
      "Au moment où le pharmacien scanne une boîte ou une ordonnance sur son logiciel habituel, PharmaBoost analyse le traitement et affiche aussitôt, sur l'écran du comptoir, le conseil associé le plus utile : un probiotique avec un antibiotique, un lavage de nez avec un traitement du rhume, une protection solaire avec un traitement qui rend la peau sensible au soleil. La phrase à dire au patient est prête, les précautions sont rappelées, et seul un produit présent dans le stock de la pharmacie est proposé.",
      "Chaque conseil est validé par des pharmaciens et vérifié grâce à une base de données médicamenteuse de référence : interactions, contre-indications, grossesse, âge. L'IA propose, le pharmacien décide. Et aucune donnée de santé du patient n'est conservée.",
    ],
    image: { src: `${DIR}/comment-ca-marche.png`, alt: "Comment ça marche : le pharmacien scanne, le conseil validé s'affiche, le patient repart avec son bilan." },
  },
  {
    heading: "Toute l'officine y gagne",
    paragraphs: [
      "Pour le titulaire, le chiffre d'affaires conseil devient enfin visible et pilotable : conseils proposés, conseils acceptés, ventes réalisées, collaborateur par collaborateur, avec un bilan envoyé chaque semaine.",
      "Pour l'équipe, chacun conseille avec assurance, même en début de carrière. Challenges, objectifs et fiche « Conseiller certifié » valorisent le savoir-faire de chaque préparateur et de chaque pharmacien.",
      "Pour les laboratoires partenaires, leurs produits sont proposés au moment précis où ils répondent au besoin du patient, avec des résultats mesurés.",
    ],
    image: { src: `${DIR}/toute-l-officine-y-gagne.png`, alt: "Le titulaire, l'équipe, les patients et les partenaires : toute l'officine y gagne." },
  },
  {
    heading: "Le patient repart mieux accompagné",
    paragraphs: [
      "À la fin de la vente, le patient peut recevoir par e-mail son bilan conseil : les recommandations de son pharmacien expliquées simplement, et un rappel avant la fin de sa cure. Avec l'application gratuite PharmaBoost, disponible sur l'App Store, il scanne une boîte pour comprendre son traitement, lit sa prise de sang en clair, chaque analyse placée sur le corps, et garde le lien avec sa pharmacie. La relation entre le patient et son officine ne s'arrête plus à la porte.",
    ],
    image: { src: `${DIR}/pour-les-patients.png`, alt: "Pour les patients : le bilan conseil, scanner une boîte, sa prise de sang en clair, sa pharmacie toujours proche." },
  },
  {
    heading: "Le futur de l'officine, dès aujourd'hui",
    paragraphs: [
      "PharmaBoost s'installe en quelques minutes sur le poste de caisse, sans changer les habitudes de l'équipe : le conseil apparaît là où le pharmacien travaille déjà. Chaque passage au comptoir devient un moment de conseil, utile au patient et précieux pour l'officine.",
      "Le conseil est l'avenir du métier. PharmaBoost le rend possible, à chaque ordonnance.",
    ],
  },
];

export default function PharmagoraArticlePage() {
  return (
    <main className="min-h-screen bg-[#F3F8F6] text-[#0F2F2A]">
      <article className="mx-auto max-w-3xl px-5 pt-10 pb-16 sm:pt-14">
        <p className="flex items-center gap-2 text-[13px] font-bold tracking-[0.14em] text-[#297669]">
          <img src="/logo-robot.svg" alt="" className="size-7" />
          PHARMABOOST
        </p>
        <h1 className="mt-5 text-[34px] leading-[1.1] font-extrabold tracking-[-0.02em] sm:text-[44px]">{TITLE}</h1>
        <p className="mt-4 text-[19px] leading-[1.5] text-[#297669] italic">{SUBTITLE}</p>
        <img src={`${DIR}/image-principale-grande.png`} alt="PharmaBoost, le conseil au comptoir réinventé par l'IA" className="mt-8 w-full rounded-2xl shadow-[0_20px_50px_rgba(15,47,42,0.18)]" />
        <p className="mt-8 text-[18px] leading-[1.7] font-semibold">
          Chaque jour, des ordonnances quittent l&apos;officine sans le conseil qui aurait tout changé pour le patient. Pas par manque de compétence, mais par manque de temps, au cœur d&apos;un comptoir qui ne
          s&apos;arrête jamais. Conçu par des pharmaciens, PharmaBoost met l&apos;intelligence artificielle au service du geste le plus précieux du métier : conseiller.
        </p>
        {SECTIONS.map((section) => (
          <section key={section.heading} className="mt-10">
            <h2 className="text-[26px] leading-tight font-bold text-[#297669]">{section.heading}</h2>
            {section.paragraphs.map((paragraph) => (
              <p key={paragraph.slice(0, 40)} className="mt-4 text-[17px] leading-[1.75] text-[#23332F]">
                {paragraph}
              </p>
            ))}
            {section.image && <img src={section.image.src} alt={section.image.alt} loading="lazy" className="mt-7 w-full rounded-2xl border border-[#D6E4DF]" />}
          </section>
        ))}
        <div className="mt-12 rounded-2xl bg-gradient-to-br from-[#2A7A6E] to-[#054038] p-7 text-white sm:p-9">
          <p className="text-[22px] leading-snug font-bold">Découvrez PharmaBoost et réservez votre démonstration.</p>
          <Link href="/decouvrir" className="mt-5 inline-flex rounded-full bg-white px-6 py-3 text-[16px] font-bold text-[#054038] hover:bg-[#E8F6F1]">
            Découvrir PharmaBoost →
          </Link>
        </div>
      </article>
    </main>
  );
}
