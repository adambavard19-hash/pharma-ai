import type { Metadata } from "next";
import { publicTestimonials } from "@/server/services/patient-reviews";
import Link from "next/link";
import { BloodDemo } from "@/components/blood-test/blood-demo";
import { ArrowRight, Check, ShieldCheck } from "lucide-react";
import { fr, Kicker, SectionHead } from "./_components/site-shell";
import { AutoVideo } from "./_components/auto-video";
import { AppPhoneVisual } from "./_components/app-visual";
import { loadLiveProof } from "@/server/services/site-leads";
import { loadPublicPricing } from "@/server/services/public-pricing";
import { formatEuros } from "@/core/billing/subscription";
import { PricingSection } from "./_components/pricing-section";
import { FeatureCarousel, type FeatureSlide } from "./_components/feature-carousel";
import { BannerSteps } from "./_components/banner-steps";
import { LoadVisual, Reveal } from "./_components/story";
import { FAQ } from "./_components/site-content";
import { HelixBackdrop } from "@/components/app/helix/helix-backdrop";
import { Robot } from "@/components/robot";

/**
 * Le site public. Peu de texte : des mots-clés, les vrais écrans, de l’air.
 * Tout ce qui est affirmé ici existe dans l'application ; les montants des
 * visuels sont ceux du catalogue de démonstration et sont marqués « exemple ».
 * Les ventes au comptoir sont DÉCLARÉES (Vendu / Non vendu) : jamais présentées
 * comme lues dans le logiciel de gestion.
 */

/**
 * L'adresse de référence de l'accueil. Posée ici et non dans le layout : le layout la transmettrait à chaque page du site,
 * qui se déclarerait alors copie de l'accueil. Titre, description et image de partage viennent du layout.
 */
export const metadata: Metadata = { alternates: { canonical: "/decouvrir" } };

/** Les cartes des fonctions. Les points reprennent ce que le site disait déjà ; les échanges sont des exemples. */
const FEATURE_SLIDES: FeatureSlide[] = [
  {
    tab: "Le conseil parfait",
    name: "le conseil parfait",
    tagline: "Parmi les produits qui répondent au besoin du patient, je mets en premier celui qui arrange votre pharmacie.",
    mood: "happy",
    ask: "Augmentin et Doliprane pour ce patient : je lui propose quoi ?",
    answers: ["Un probiotique pendant l'antibiotique : vous en avez en stock, de votre laboratoire préféré.", "Il est en premier dans la bannière. Bipez-le s'il le prend : je le compte comme vendu."],
    points: ["En stock, avec la quantité", "Vos laboratoires préférés", "Vos dates courtes et vos challenges en cours"],
  },
  {
    tab: "Le bilan patient",
    name: "le bilan patient",
    tagline: "Pour la première fois, le patient repart avec un vrai bilan, au nom de votre pharmacie.",
    mood: "celebrate",
    ask: "La patiente veut garder les conseils, elle me donne son e-mail.",
    answers: ["C'est noté. À « Vente terminée », elle reçoit son bilan : ses produits, comment les prendre, les précautions.", "Et 7 jours avant la fin de sa cure, je lui envoie un rappel."],
    points: ["Bilan par e-mail, avec l'accord du patient", "Rappel 7 jours avant la fin de la cure", "Le patient revient à la pharmacie"],
  },
  {
    tab: "L'équipe",
    name: "l'équipe",
    tagline: "Les résultats de chacun. Toute l'équipe motivée.",
    mood: "celebrate",
    ask: "Comment s'en sort l'équipe cette semaine ?",
    answers: ["Les conseils vendus de chacun sont dans « Mon équipe », avec le classement et le challenge en cours.", "Le bilan de la semaine arrive dimanche par e-mail, avec le PDF."],
    points: ["Classement et challenges", "Bilan chaque dimanche par e-mail", "Chacun voit ses propres résultats"],
  },
  {
    tab: "Sans ordonnance",
    name: "le conseil sans ordonnance",
    tagline: "Le client décrit. Vous conseillez.",
    mood: "curious",
    ask: "Une cliente tousse depuis trois jours, toux sèche, pas de fièvre.",
    answers: ["Écrivez sa demande dans la bannière, sans scan : les conseils de votre stock arrivent.", "Une question de la cliente sur le produit ? Demandez à l'aide, elle répond en quelques phrases."],
    points: ["Sans scan : écrivez la demande du patient", "Les conseils de votre stock arrivent", "L'aide répond aux questions sur le conseil"],
  },
  {
    tab: "Surstock",
    name: "le surstock",
    tagline: "Les produits achetés en trop sortent en priorité, avant l'échéance de la facture.",
    mood: "thinking",
    ask: "J'ai trop de vitamines immunité en stock, il faut les écouler.",
    answers: ["Je les mets en campagne : proposées en premier sur les ordonnances que vous choisissez, comme les antibiotiques.", "Je vous montre le stock qui baisse et l'argent encore immobilisé, jusqu'à l'objectif."],
    points: ["Le produit passe en premier au comptoir", "Toujours derrière les contrôles de sécurité", "Arrêt automatique à l'objectif ou à la date"],
  },
];

/** La marque pour Google (fondateur, 10 nov. 2026 : nom, icône et texte justes dans les résultats). */
const BRAND_JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "WebSite", name: "PharmaBoost", alternateName: ["Pharma Boost", "PharmaBoost.app"], url: "https://pharmaboost.app/" },
    { "@type": "Organization", name: "PharmaBoost", url: "https://pharmaboost.app/", logo: "https://pharmaboost.app/icon.png", email: "contact@pharmaboost.app" },
  ],
};

export default async function SitePage() {
  const [pricing, live, testimonials] = await Promise.all([loadPublicPricing(), loadLiveProof(), publicTestimonials().catch(() => [])]);

  return (
    <>
      {/* Pour Google : le nom de la marque, son site et son logo (le robot en blouse), à la place d'une image devinée. */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(BRAND_JSON_LD) }} />
      {/* ---- Accueil ------------------------------------------------- */}
      {/* L'encre ADN de Dantora en fond du héros, comme sur la page de connexion : l'hélice à droite, son nuage qui déborde
          derrière le texte et les visuels, déformée par la souris. La section remonte sous l'en-tête translucide (-mt-16)
          pour que le fond commence en haut de la fenêtre ; `isolate` garde la couche (z-index négatif) dans la section.
          Le fond menthe est celui de la scène : rien ne bouge quand elle apparaît, après la première peinture. `lazy` :
          libérée à plus d'un écran de distance, elle ne coexiste jamais avec celle du bas de page. Sur téléphone, une
          image fixe allégée. */}
      <section id="accueil" className="relative -mt-16 overflow-hidden pt-16 lg:flex lg:min-h-[min(100dvh,1000px)] lg:flex-col lg:justify-center dark:bg-transparent">
        {/* Une seule encre pour tout le site (consigne du fondateur, 13 oct. 2026) : fixe sous la page, elle reste derrière chaque section jusqu'au bas ; globals.css rend les sections translucides. */}
        <HelixBackdrop framing="hero" lightWhenStill className="max-lg:opacity-70" />
        {/* Le premier écran façon limova.ai (fondateur, 24 oct. 2026, version 1 de /decouvrir/apercu-titre) : un grand titre
            centré qui dit tout de suite ce qu'est PharmaBoost, le robot dans le titre, une phrase qui l'explique, deux boutons. */}
        <div className="mx-auto flex w-full max-w-5xl flex-col items-center px-5 pt-16 pb-12 text-center md:pt-24">
          <p className="inline-flex items-center gap-2 rounded-full border border-white/70 bg-white/60 px-3.5 py-1.5 text-[13px] font-medium text-text-secondary backdrop-blur-md dark:border-border-subtle dark:bg-surface-card">
            <span className="size-1.5 rounded-full bg-brand-500" /> À côté de votre logiciel de gestion
          </p>
          <h1 className="mt-6 text-[42px] leading-[1.02] font-bold tracking-[-0.045em] text-text-primary min-[390px]:text-[46px] md:text-[76px]">
            Le copilote IA{" "}
            <span className="mx-2 inline-flex size-[0.95em] translate-y-[0.08em] items-center justify-center rounded-full bg-white/80 align-baseline shadow-[0_10px_30px_-12px_rgba(15,47,42,0.45)] ring-1 ring-white">
              <Robot size={56} mood="happy" />
            </span>{" "}
            du comptoir
            <br />
            <span className="bg-gradient-to-r from-brand-600 to-[#0796b4] bg-clip-text text-transparent">de votre pharmacie.</span>
          </h1>
          <p className="mt-6 max-w-2xl text-[18px] leading-7 text-text-secondary md:text-[21px] md:leading-8">
            À chaque boîte scannée, PharmaBoost montre à votre équipe les conseils à proposer et la routine complète, avec les produits de votre stock. Plus de conseils vendus, sans changer votre logiciel.
          </p>
          {/* Ce qui rassure le pharmacien (fondateur, 1er déc. 2026) : VIDAL est branché (contrat éditeur de l'API). Pas de logo VIDAL sans
              leur accord écrit ; « partenaire » non plus : PharmaBoost est client de leur API. */}
          <ul className="mt-6 flex flex-wrap justify-center gap-2">
            {["Base médicamenteuse VIDAL intégrée", "Conseils validés par des pharmaciens", "Aucune donnée de santé conservée"].map((item) => (
              <li key={item} className="inline-flex items-center gap-1.5 rounded-full border border-white/70 bg-white/70 px-3.5 py-1.5 text-[13.5px] font-semibold text-text-primary backdrop-blur-md dark:border-border-subtle dark:bg-surface-card">
                <ShieldCheck className="size-4 text-brand-600" aria-hidden="true" />
                {item}
              </li>
            ))}
          </ul>
          {/* Plus de boutons sous le texte du héros (fondateur, 5 nov. 2026) : la vidéo vient juste après. */}
        </div>
        {/* La présentation se lance seule sous le héros, sans le son (fondateur, 20 oct. 2026, d'après limova.ai). */}
        <div className="px-5 pb-16 md:pb-24">
          <AutoVideo src="/video/pharmaboost-presentation.mp4" poster="/video/pharmaboost-presentation.jpg" />
        </div>
      </section>

      {/* ---- La base VIDAL (fondateur, 4 déc. 2026 : « accentue beaucoup plus le trait sur VIDAL, c'est ce qui va nous rendre
           différents ; un encadré, une phrase simple, concise, lisible et punchy »). Ni logo VIDAL ni « partenaire » sans leur accord
           écrit : PharmaBoost est client de leur API (contrat éditeur). Chiffres vérifiés dans l'API le 1er déc. 2026. ---- */}
      <section id="vidal" className="scroll-mt-20 px-5 pb-16 md:pb-24">
        <Reveal>
          <div className="mx-auto max-w-5xl overflow-hidden rounded-[28px] bg-gradient-to-br from-[#0b2f4a] via-[#0d3d5c] to-[#0a5a6e] p-8 text-white shadow-[0_30px_80px_-30px_rgba(11,47,74,0.6)] md:p-12">
            <p className="inline-flex items-center gap-2 rounded-full bg-white/12 px-3.5 py-1.5 text-[13px] font-semibold tracking-wide ring-1 ring-white/20">
              <span className="size-1.5 rounded-full bg-[#5ee0c8]" /> Nouveau · Base VIDAL intégrée
            </p>
            <h2 className="mt-5 text-[34px] leading-[1.05] font-bold tracking-[-0.035em] text-balance md:text-[54px]">
              Toute la base VIDAL,
              <br />
              <span className="text-[#5ee0c8]">au service de votre comptoir.</span>
            </h2>
            <p className="mt-5 max-w-3xl text-[18px] leading-7 text-white/85 md:text-[21px] md:leading-8">
              {fr("Pour chaque conseil, PharmaBoost connaît tous les produits équivalents du marché, et propose celui que vous avez en stock.")}
            </p>
            <div className="mt-8 grid gap-3 sm:grid-cols-3">
              {[
                { value: "337 000+", label: "références VIDAL" },
                { value: "Tous", label: "les équivalents du marché, toutes marques" },
                { value: "Médicaments", label: "conseil, compléments, parapharmacie et vétérinaire" },
              ].map((item) => (
                <div key={item.label} className="rounded-2xl bg-white/10 px-5 py-4 ring-1 ring-white/15 backdrop-blur-sm">
                  <p className="text-[28px] leading-none font-bold tracking-[-0.03em] md:text-[32px]">{item.value}</p>
                  <p className="mt-2 text-[14px] leading-5 text-white/80">{fr(item.label)}</p>
                </div>
              ))}
            </div>
          </div>
        </Reveal>
      </section>

      {/* ---- Le fil de l'accueil (fondateur, 20 oct. 2026) : le problème, ce qu'est PharmaBoost, ce que le pharmacien y gagne,
           le bilan du patient. Peu de texte, une animation par idée. ---- */}

      {/* ---- 1. Le problème ------------------------------------------ */}
      <section id="probleme" className="scroll-mt-20 border-t border-border-subtle">
        <div className="mx-auto max-w-6xl px-5 py-20 text-center md:py-28">
          <Reveal>
            <h2 className="text-[34px] leading-[1.05] font-semibold tracking-[-0.03em] text-text-primary text-balance md:text-[48px]">Au comptoir, tout s&apos;enchaîne. Votre expertise mérite un copilote.</h2>
          </Reveal>
          <div className="mt-8">
            <LoadVisual />
          </div>
        </div>
      </section>

      {/* ---- 2. Qu'est-ce que PharmaBoost ? ---------------------------- */}
      <section id="banniere" className="scroll-mt-20 border-t border-border-subtle bg-surface-card">
        <div className="mx-auto max-w-6xl px-5 py-20 md:py-28">
          {/* Sans titre ni bouton vidéo (fondateur, 30 oct. 2026) : le film est dans l'onglet « Vidéo d'explication ». */}
          {/* La bannière d'aujourd'hui, deux conseils, la routine, le challenge et la date courte : petite, puis ouverte, sur un
              fond noir d'écran Windows (fondateur, 28 oct. 2026). */}
          <div className="mx-auto max-w-[1100px]">
            <BannerSteps />
          </div>
          <p className="mt-8 text-center text-[13px] text-text-tertiary">La bannière PharmaBoost, reproduite pour le site : au scan, puis ouverte. Médicaments, produits et prix : exemples.</p>
        </div>
      </section>

      {/* ---- 3. Les fonctions, en cartes qui défilent (fondateur, 26 oct. 2026 : la présentation de limova.ai, aux couleurs
           de PharmaBoost) : le produit conseil parfait, le bilan du patient, l'équipe, la demande sans ordonnance, le surstock. ---- */}
      <section id="stock-marge" className="scroll-mt-20 border-t border-border-subtle">
        <div className="py-20 md:py-28">
          <Reveal>
            <div className="mx-auto mb-10 max-w-3xl px-5 text-center">
              <h2 className="text-[34px] leading-[1.05] font-semibold tracking-[-0.03em] text-text-primary text-balance md:text-[48px]">Un copilote pour tout le comptoir.</h2>
              <p className="mt-4 text-[17px] leading-7 text-text-secondary">Ce que PharmaBoost fait pour votre pharmacie, une fonction à la fois.</p>
            </div>
          </Reveal>
          <span id="suivi" className="block scroll-mt-20" />
          <span id="equipe" className="block scroll-mt-20" />
          <FeatureCarousel slides={FEATURE_SLIDES} />
          {live && (
            <div className="mx-auto mt-12 grid max-w-3xl grid-cols-3 gap-4 px-5">
              <Figure label="Officines" value={String(live.pharmacies)} />
              <Figure label="Conseils acceptés" value={live.acceptedAdvices.toLocaleString("fr-FR")} />
              <Figure label="Ventes additionnelles" value={formatEuros(live.attributedCents)} />
            </div>
          )}
        </div>
      </section>

      {/* ---- Prise de sang au comptoir (fondateur, 14 nov. 2026) : le pharmacien dépose les résultats, rien n'est enregistré ---- */}
      <section id="prise-de-sang" className="scroll-mt-20 border-t border-border-subtle">
        <div className="mx-auto grid grid-cols-1 max-w-6xl gap-12 px-5 py-20 md:py-28 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:gap-16">
          <Reveal>
            <SectionHead kicker="Nouveau au comptoir" title="La prise de sang, expliquée en un coup d'œil.">
              {fr("Le patient vous tend ses résultats ? Photographiez-les ou déposez le PDF du laboratoire. PharmaBoost place chaque analyse sur une carte du corps : en vert ce qui va bien, en orange ce qui est un peu bas, en rouge ce qui est à montrer au médecin.")}
            </SectionHead>
            <ul className="mt-8 grid gap-2.5">
              {[
                "Essayez l'exemple : la carte du corps, ou le pas à pas, valeur par valeur",
                "Une jauge par analyse : la zone normale et la valeur du patient",
                "C'est quoi ? Pourquoi en dessous ou au-dessus ? En mots simples, pour l'expliquer au patient",
                "Pour une vitamine ou un minéral un peu bas : les compléments sans ordonnance de votre stock, validés par notre pharmacienne",
                "Rien n'est enregistré : les résultats sont lus, puis oubliés",
              ].map((t) => (
                <li key={t} className="flex items-center gap-2.5 rounded-2xl border border-border-subtle bg-surface-app px-4 py-3 text-[15px] font-semibold text-text-primary">
                  <Check className="size-4 shrink-0 text-brand-600" /> {fr(t)}
                </li>
              ))}
            </ul>
            <p className="mt-5 text-[13.5px] leading-5 text-text-tertiary">{fr("Une explication générale, jamais un diagnostic. Une valeur haute ou très basse renvoie toujours vers le médecin. Le pharmacien décide.")}</p>
          </Reveal>
          <Reveal delay={2}>
            <BloodDemo className="mx-auto w-full max-w-[460px]" />
          </Reveal>
        </div>
      </section>

      {/* ---- 6. L'appli PharmaBoost : des patients qui choisissent une pharmacie PharmaBoost (fondateur, 22 oct. 2026) ---- */}
      <section id="appli" data-nosnippet="" className="scroll-mt-20 border-t border-border-subtle bg-surface-card">
        <div className="mx-auto grid grid-cols-1 max-w-6xl gap-12 px-5 py-20 md:py-28 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:gap-16">
          <Reveal>
            <SectionHead kicker="L'appli PharmaBoost" title="Des patients qui choisissent votre pharmacie.">
              {fr("Dans l'appli PharmaBoost, vos patients reçoivent vos offres et celles des laboratoires partenaires. Ces offres ne sont valables que dans les pharmacies PharmaBoost : pour en profiter, ils viennent chez vous.")}
            </SectionHead>
            <ul className="mt-8 grid gap-2.5">
              {["Vos campagnes : une nouvelle gamme à -20 % pour vos patients", "Les offres des laboratoires, seulement en pharmacie PharmaBoost", "Le code de l'offre scanné à votre comptoir, une seule fois", "Parapharmacie et compléments, jamais un médicament"].map((t) => (
                <li key={t} className="flex items-center gap-2.5 rounded-2xl border border-border-subtle bg-surface-app px-4 py-3 text-[15px] font-semibold text-text-primary">
                  <Check className="size-4 shrink-0 text-brand-600" /> {t}
                </li>
              ))}
            </ul>
            <Link href="/decouvrir/application" className="mt-8 inline-flex h-12 items-center justify-center gap-2 rounded-full bg-brand-600 px-7 text-[15px] font-semibold text-white hover:bg-brand-700">
              Découvrir l&apos;appli <ArrowRight className="size-4" />
            </Link>
          </Reveal>
          <Reveal delay={2}>
            <AppPhoneVisual />
          </Reveal>
        </div>
      </section>

      {/* ---- Ce que disent les patients : avis laissés dans l'appli, publiés avec leur accord (18 nov. 2026) ---- */}
      {testimonials.length >= 3 && (
        <section id="avis" className="scroll-mt-20 border-t border-border-subtle">
          <div className="mx-auto max-w-6xl px-5 py-20 md:py-24">
            <SectionHead kicker="Avis de patients" title="Ce que les patients disent de leur pharmacie PharmaBoost." />
            <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {testimonials.map((t) => (
                <figure key={t.id} className="rounded-3xl border border-border-subtle bg-surface-card p-6">
                  <p className="text-[18px] tracking-[2px] text-[#F5A524]" aria-label={`${t.rating} sur 5`}>{"★".repeat(t.rating)}{"☆".repeat(5 - t.rating)}</p>
                  <blockquote className="mt-3 text-[16px] leading-7 font-medium text-text-primary">« {t.sentence} »</blockquote>
                  <figcaption className="mt-3 text-[13.5px] text-text-secondary">{t.name}{t.city ? `, ${t.city}` : ""}</figcaption>
                </figure>
              ))}
            </div>
            <p className="mt-6 text-[12.5px] text-text-secondary">Avis laissés par des patients dans l&apos;appli PharmaBoost après leur passage en pharmacie, publiés avec leur accord. Seuls les avis de 4 étoiles et plus sont affichés ici.</p>
          </div>
        </section>
      )}

      {/* ---- Tarif : deux formules, une source (console ou offre officielle) ---- */}
      <PricingSection pricing={pricing} />

      {/* ---- Questions ------------------------------------------------ */}
      <section id="faq" className="scroll-mt-20 border-y border-border-subtle bg-surface-card">
        <div className="mx-auto max-w-6xl px-5 py-20 md:py-28">
          <SectionHead kicker="Questions" title="L'essentiel, en bref." />
          <dl className="mt-12 grid gap-x-16 gap-y-10 md:grid-cols-2">
            {FAQ.map((item) => (
              <div key={item.q}>
                <dt className="text-[17px] font-semibold text-text-primary">{fr(item.q)}</dt>
                <dd className="mt-2 text-[15px] leading-6 text-text-secondary">{fr(item.a)}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* ---- Appel final ---------------------------------------------- */}
      {/* La seconde apparition de l'encre, sur grand écran seulement (comme le bloc Contact de Dantora) : la scène ne se
          monte qu'à moins d'un écran de la vue et se démonte en s'éloignant — elle ne coexiste jamais avec celle du héros.
          La carte, en verre dépoli, se range à gauche : l'hélice se tient à sa droite, son encre passe derrière. */}
      <section id="appel-final" className="relative overflow-hidden">
        <div className="mx-auto max-w-6xl px-5 py-20 md:py-28 lg:py-36">
          <div className="relative overflow-hidden rounded-[32px] border border-border-subtle bg-surface-card px-7 py-14 text-center sm:px-14 lg:max-w-[38rem] lg:border-white/70 lg:text-left lg:bg-white/55 lg:backdrop-blur-xl dark:lg:border-border-subtle dark:lg:bg-surface-card">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(50%_80%_at_50%_0%,var(--color-brand-100),transparent_70%)] opacity-70" aria-hidden="true" />
            <div className="relative">
              <Kicker className="justify-center lg:justify-start">PharmaBoost</Kicker>
              <h2 className="mx-auto mt-4 max-w-2xl text-[34px] lg:mx-0 leading-[1.05] font-semibold tracking-[-0.03em] text-text-primary text-balance md:text-[48px]">Voyez-le sur votre comptoir.</h2>
              <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row lg:justify-start">
                <Link href="/decouvrir/demo" className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-brand-600 px-7 text-[15px] font-semibold text-white hover:bg-brand-700">
                  Réserver une démo <ArrowRight className="size-4" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[26px] font-semibold tracking-[-0.02em] text-text-primary tabular">{value}</p>
      <p className="mt-1 font-mono text-[11px] tracking-[0.12em] text-text-tertiary uppercase">{label}</p>
    </div>
  );
}

