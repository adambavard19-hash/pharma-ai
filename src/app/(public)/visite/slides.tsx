"use client";

import { useMemo, useState } from "react";
import { BadgeCheck, CalendarClock, CalendarDays, Check, Clock, Loader2, Mail, PackageCheck, ShieldCheck, Sparkles, Star, Store, Timer, TrendingUp, Users } from "lucide-react";
import { submitSiteLeadAction } from "@/server/actions/site-leads";
import { ESTIMATE_ASSUMPTIONS, estimateAdditionalRevenue } from "@/core/pricing/revenue-estimate";
import type { DemoDay } from "@/core/site/demo-slots";
import { cn } from "@/lib/utils";
import { BloodDemo } from "@/components/blood-test/blood-demo";
import { Count, ExampleMark, Glass, Grad, Kick, Lead, Phone, Title, d, euros } from "../presentation/kit";
import { LiveSale, OpenCards } from "../presentation/live-sale";
import { VISIT_DRUG, VISIT_ITEMS } from "./sale";

/** Les diapositives propres à la visite en pharmacie (fondateur, 15 déc. 2026) : 5 minutes, à l'iPad, au comptoir. */

const PAD = "absolute inset-0 px-[88px] pt-[72px] pb-[64px]";

/* 1 ------------------------------------------------------------------ */
export function VisitCover() {
  return (
    <div className={cn(PAD, "flex flex-col justify-center")}>
      <div className="pz-in flex items-center gap-4" style={d(0)}>
        {/* eslint-disable-next-line @next/next/no-img-element -- le logo statique du site */}
        <img src="/logo-256.png" alt="" className="size-16 rounded-2xl shadow-lg" />
        <span className="text-[26px] font-extrabold tracking-[0.24em] text-text-primary uppercase">
          Pharma<span className="text-brand-600">boost</span>
        </span>
      </div>
      <h1 className="pz-in mt-12 max-w-[1250px] text-[104px] leading-[0.98] font-bold tracking-[-0.05em] text-text-primary" style={d(150)}>
        Le bon conseil, au bon moment, <Grad>au comptoir.</Grad>
      </h1>
      <p className="pz-in mt-9 max-w-[980px] text-[29px] leading-[1.45] text-text-secondary" style={d(320)}>
        Votre logiciel ne change pas. À chaque ordonnance, PharmaBoost propose les conseils qui vont avec, pris dans votre stock.
      </p>
      <div className="pz-in mt-12 flex flex-wrap gap-3" style={d(480)}>
        {[
          { icon: <Timer className="size-5" />, label: "5 minutes pour vous montrer" },
          { icon: <BadgeCheck className="size-5" />, label: "Conseils validés par une pharmacienne" },
          { icon: <ShieldCheck className="size-5" />, label: "Aucun dossier patient" },
        ].map((chip) => (
          <span key={chip.label} className="inline-flex items-center gap-2.5 rounded-full border border-white/80 bg-white/70 px-6 py-3 text-[19px] font-semibold text-brand-800 backdrop-blur-md">
            {chip.icon} {chip.label}
          </span>
        ))}
      </div>
    </div>
  );
}

/* 4 ------------------------------------------------------------------ */
export function VisitLiveSale() {
  return (
    <div className={cn(PAD, "flex flex-col")}>
      <div className="flex items-end justify-between gap-10">
        <div>
          <Kick>Une vente, en direct</Kick>
          <Title className="text-[54px]">
            Une ordonnance d&apos;isotrétinoïne. <Grad>Regardez.</Grad>
          </Title>
        </div>
        <ExampleMark className="mb-3" />
      </div>
      <div className="mt-auto mb-auto flex justify-center pt-6">
        <LiveSale items={VISIT_ITEMS} drug={VISIT_DRUG} listFirst />
      </div>
    </div>
  );
}

/* 5 ------------------------------------------------------------------ */
const KNOWS = [
  { icon: <PackageCheck className="size-6" />, title: "Votre stock", text: "Seulement ce que vous avez en rayon. Une rupture n'est jamais proposée.", tone: "#E8F6F0" },
  { icon: <Clock className="size-6" />, title: "Les dates courtes", text: "Le produit qui périme bientôt passe en premier : moins de pertes.", tone: "#FFE9E2" },
  { icon: <TrendingUp className="size-6" />, title: "Le surstock", text: "Vous lancez une campagne, le produit acheté en trop sort d'abord.", tone: "#FFF0E0" },
  { icon: <Star className="size-6" />, title: "Les challenges", text: "Ceux des laboratoires et les vôtres : l'équipe voit l'étoile et son gain.", tone: "#FFF4D6" },
  { icon: <Sparkles className="size-6" />, title: "Les routines", text: "Quand un produit ne suffit pas : nettoyer, hydrater, protéger.", tone: "#F1EBFF" },
];

export function VisitKnowsSlide() {
  return (
    <div className={cn(PAD, "grid grid-cols-[680px_1fr] items-center gap-12")}>
      <div>
        <Kick>Jusqu&apos;à 3 conseils, et une routine</Kick>
        <Title className="text-[50px]">
          Puisés dans <Grad>votre stock.</Grad>
        </Title>
        <ul className="mt-7 space-y-2.5">
          {KNOWS.map((item, i) => (
            <li key={item.title} className="pz-left flex items-center gap-4 rounded-[20px] border border-white/80 bg-white/65 px-5 py-2.5 backdrop-blur-md" style={d(300 + i * 110)}>
              <span className="grid size-11 shrink-0 place-items-center rounded-xl text-[#14302A]" style={{ background: item.tone }}>
                {item.icon}
              </span>
              <span>
                <span className="block text-[20px] font-bold text-text-primary">{item.title}</span>
                <span className="block text-[16px] leading-[1.4] text-text-secondary">{item.text}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div className="pz-right flex flex-col items-center gap-8" style={d(200)}>
        <OpenCards items={VISIT_ITEMS} panel="routine" />
        <p className="text-[16px] text-text-tertiary">La routine : un produit de votre stock par étape, avec le prix de l&apos;ensemble.</p>
      </div>
    </div>
  );
}

/* 6 ------------------------------------------------------------------ */
export function VisitTrustSlide() {
  const cards = [
    { icon: <BadgeCheck className="size-9" />, title: "Validé un par un", text: "Chaque conseil est relu et validé par notre pharmacienne, avec le produit précis à proposer. Rien n'arrive au comptoir sans elle." },
    { icon: <Users className="size-9" />, title: "Le pharmacien décide", text: "PharmaBoost propose, votre équipe choisit. La boîte bipée passe en « Vendu », sans un clic de plus." },
    { icon: <Store className="size-9" />, title: "Vous gardez la main", text: "Vos laboratoires préférés, votre surstock à écouler, vos challenges : la bannière suit vos choix, toujours dans votre stock." },
    { icon: <ShieldCheck className="size-9" />, title: "Aucun dossier patient", text: "Aucune fiche n'est créée. L'adresse e-mail est effacée après l'envoi. Une aide au conseil, jamais un diagnostic." },
  ];
  return (
    <div className={cn(PAD, "flex flex-col")}>
      <Kick>La confiance</Kick>
      <Title className="max-w-[1250px] text-[56px]">
        Des conseils de pharmacien, <Grad>pour des pharmaciens.</Grad>
      </Title>
      <div className="mt-12 grid grid-cols-2 gap-6">
        {cards.map((card, i) => (
          <Glass key={card.title} className="pz-in flex gap-6 p-8" style={d(300 + i * 130)}>
            <span className="grid size-[68px] shrink-0 place-items-center rounded-3xl bg-brand-50 text-brand-700">{card.icon}</span>
            <span>
              <span className="block text-[27px] font-bold tracking-[-0.02em] text-text-primary">{card.title}</span>
              <span className="mt-2 block text-[19px] leading-[1.5] text-text-secondary">{card.text}</span>
            </span>
          </Glass>
        ))}
      </div>
    </div>
  );
}

/* 8 ------------------------------------------------------------------ */
export type Simulation = { clients: number; counters: number };

export function VisitSimulatorSlide({ value, onChange }: { value: Simulation; onChange: (next: Simulation) => void }) {
  const estimate = estimateAdditionalRevenue(value.clients);
  const perMonth = estimate.perMonthCents / 100;
  const perCounter = value.counters > 0 ? estimate.advisedClientsPerDay / value.counters : 0;
  return (
    <div className={cn(PAD, "grid grid-cols-[640px_1fr] items-center gap-14")}>
      <div data-int="">
        <Kick deep>Faisons le calcul</Kick>
        <Title deep className="text-[56px]">
          Avec <Grad deep>vos chiffres</Grad>.
        </Title>
        <div className="pz-in mt-10 space-y-9" style={d(300)}>
          <label className="block">
            <span className="flex items-baseline justify-between text-[21px] font-semibold text-white/80">
              Clients par jour, en moyenne
              <span className="text-[40px] font-bold text-white tabular-nums">{value.clients}</span>
            </span>
            <input type="range" min={40} max={800} step={10} value={value.clients} onChange={(event) => onChange({ ...value, clients: Number(event.target.value) })} className="mt-3 h-3 w-full cursor-pointer accent-[#7FE0C4]" aria-label="Clients par jour" />
          </label>
          <div>
            <span className="text-[21px] font-semibold text-white/80">Comptoirs</span>
            <div className="mt-3 flex gap-2.5">
              {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                <button key={n} type="button" onClick={() => onChange({ ...value, counters: n })} className={cn("grid size-[60px] place-items-center rounded-2xl text-[24px] font-bold transition-all", value.counters === n ? "scale-105 bg-[#7FE0C4] text-[#0B2B25] shadow-lg" : "border border-white/15 bg-white/[0.07] text-white/80")}>
                  {n}
                </button>
              ))}
            </div>
          </div>
        </div>
        <p className="pz-in mt-10 text-[16px] leading-[1.6] text-white/55" style={d(450)}>
          {Math.round(ESTIMATE_ASSUMPTIONS.adviceRate * 100)} % des clients repartent avec un conseil · {euros(ESTIMATE_ASSUMPTIONS.averageProductCents / 100)} le produit en moyenne · {ESTIMATE_ASSUMPTIONS.openDaysPerMonth} jours d&apos;ouverture par mois. Une estimation, pas une promesse.
        </p>
      </div>
      <div className="pz-right space-y-5" style={d(200)}>
        <div className="rounded-[36px] bg-gradient-to-br from-[#7FE0C4] to-[#E8FF9C] p-10 text-[#0B2B25] shadow-[0_40px_90px_-40px_rgba(127,224,196,.8)]">
          <p className="text-[20px] font-bold tracking-[0.12em] uppercase opacity-70">Chiffre d&apos;affaires en plus</p>
          <p className="mt-2 text-[96px] leading-none font-bold tracking-[-0.04em]">
            <Count to={perMonth} format={(n) => euros(Math.round(n))} ms={700} />
            <span className="ml-3 text-[34px] font-semibold tracking-normal opacity-70">/ mois</span>
          </p>
          <p className="mt-4 text-[24px] font-semibold">
            soit <Count to={perMonth * 12} format={(n) => euros(Math.round(n / 100) * 100)} ms={700} /> par an
          </p>
        </div>
        <div className="grid grid-cols-2 gap-5">
          <div className="rounded-[28px] border border-white/12 bg-white/[0.06] p-7">
            <p className="text-[17px] text-white/60">Conseils vendus par jour</p>
            <p className="mt-1 text-[48px] font-bold text-white tabular-nums">{estimate.advisedClientsPerDay}</p>
          </div>
          <div className="rounded-[28px] border border-white/12 bg-white/[0.06] p-7">
            <p className="text-[17px] text-white/60">Par comptoir et par jour</p>
            <p className="mt-1 text-[48px] font-bold text-white tabular-nums">{perCounter.toLocaleString("fr-FR", { maximumFractionDigits: 1 })}</p>
          </div>
        </div>
        <p className="text-[18px] leading-[1.5] text-white/70">
          {perCounter <= 3
            ? "Moins de trois conseils par comptoir et par jour : c'est à la portée de toute l'équipe."
            : perCounter < 10
              ? "Moins d'un conseil par heure et par comptoir : avec la bannière, l'équipe y arrive vite."
              : "Un à deux conseils par heure et par comptoir : la bannière les propose au bon moment."}
        </p>
      </div>
    </div>
  );
}

/* 10 ----------------------------------------------------------------- */
type Form = { firstName: string; lastName: string; pharmacy: string; city: string; phone: string; email: string };
const EMPTY: Form = { firstName: "", lastName: "", pharmacy: "", city: "", phone: "", email: "" };

export function VisitBookingSlide({ days, salesRepCode, simulation, presenter }: { days: DemoDay[]; salesRepCode: string; simulation: Simulation; presenter: string | null }) {
  const [form, setForm] = useState<Form>(EMPTY);
  const [slot, setSlot] = useState<string | null>(null);
  const [day, setDay] = useState(0);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ email: string; when: string | null } | null>(null);
  const openDays = useMemo(() => days.filter((item) => item.slots.some((s) => !s.taken)).slice(0, 5), [days]);
  const current = openDays[Math.min(day, Math.max(0, openDays.length - 1))];

  const set = (key: keyof Form) => (event: React.ChangeEvent<HTMLInputElement>) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const whenLabel = (at: string) => {
    const date = new Date(at);
    return `${date.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long" })} à ${date.toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" }).replace(":", " h ")}`;
  };

  const submit = async (withSlot: boolean) => {
    setError(null);
    if (!form.firstName.trim() || !form.lastName.trim()) return setError("Indiquez le prénom et le nom.");
    if (form.phone.replace(/\D/g, "").length < 9) return setError("Indiquez le portable.");
    if (withSlot && !slot) return setError("Choisissez un créneau, ou « Être rappelé ».");
    setSending(true);
    const estimate = estimateAdditionalRevenue(simulation.clients);
    const result = await submitSiteLeadAction({
      kind: "DEMO",
      pharmacyName: form.pharmacy,
      contactName: `${form.firstName.trim()} ${form.lastName.trim()}`,
      email: form.email,
      phone: form.phone,
      city: form.city,
      postCount: simulation.counters,
      message: `${presenter ? `Présenté par ${presenter} · ` : ""}Rencontré en pharmacie, lors d'une visite (présentation PharmaBoost sur iPad). Simulation : ${simulation.clients} clients par jour, ${simulation.counters} comptoir(s), estimation ${euros(Math.round(estimate.perMonthCents / 100))} par mois.`,
      salesRepCode,
      demoAt: withSlot && slot ? slot : "",
    }).catch(() => null);
    setSending(false);
    if (!result) return setError("La connexion a échoué : réessayez.");
    if (!result.ok) return setError(result.error);
    setDone({ email: form.email.trim(), when: withSlot && slot ? whenLabel(slot) : null });
  };

  if (done) {
    return (
      <div className={cn(PAD, "flex flex-col items-center justify-center text-center")}>
        <span className="pz-pop grid size-[120px] place-items-center rounded-full bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-[0_30px_60px_-20px_var(--color-brand-600)]">
          <Check className="size-14" />
        </span>
        <h2 className="pz-in mt-10 text-[64px] font-bold tracking-[-0.04em] text-text-primary" style={d(150)}>
          {done.when ? "C'est réservé !" : "C'est noté !"}
        </h2>
        <p className="pz-in mt-5 max-w-[1000px] text-[27px] leading-[1.5] text-text-secondary" style={d(300)}>
          {done.when ? <>Votre démo : <strong className="text-text-primary">{done.when}</strong>, sur votre poste, 20 minutes. </> : <>Nous vous appelons très vite pour fixer la démo. </>}
          Un e-mail de confirmation vient de partir à <strong className="text-text-primary">{done.email}</strong>{done.when ? ", avec l'invitation pour votre agenda" : ""}.
        </p>
        <button type="button" onClick={() => { setDone(null); setForm(EMPTY); setSlot(null); }} className="pz-in mt-12 rounded-full border border-white/80 bg-white/70 px-7 py-3.5 text-[18px] font-semibold text-text-secondary backdrop-blur-md" style={d(450)}>
          Nouvelle pharmacie
        </button>
      </div>
    );
  }

  const field = "h-[58px] w-full rounded-2xl border border-border-subtle bg-white px-5 text-[20px] text-text-primary outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-100";
  return (
    <div className={cn(PAD, "grid grid-cols-[470px_1fr] gap-12")}>
      <div className="flex flex-col">
        <Kick>On le voit chez vous ?</Kick>
        <Title className="text-[46px]">
          Une démo, <Grad>sur votre poste.</Grad>
        </Title>
        <Lead className="text-[21px]">20 minutes, avec votre équipe. Vous recevez tout de suite la confirmation par e-mail.</Lead>
        {presenter && <p className="pz-in mt-4 text-[18px] font-semibold text-brand-800" style={d(300)}>Votre contact PharmaBoost : {presenter}</p>}
        <ul className="mt-8 space-y-3 text-[19px] text-text-primary">
          {[
            { icon: <CalendarClock className="size-5" />, text: "Le créneau qui vous arrange" },
            { icon: <Store className="size-5" />, text: "Installation et formation faites avec vous" },
            { icon: <ShieldCheck className="size-5" />, text: "Sans engagement" },
          ].map((item, i) => (
            <li key={item.text} className="pz-left flex items-center gap-3" style={d(350 + i * 100)}>
              <span className="grid size-10 place-items-center rounded-full bg-brand-50 text-brand-700">{item.icon}</span>
              {item.text}
            </li>
          ))}
        </ul>
      </div>
      <Glass className="pz-right flex flex-col gap-4 p-8" style={d(150)}>
        <div data-int="" className="grid grid-cols-2 gap-3.5">
          <input className={field} placeholder="Prénom" autoComplete="given-name" value={form.firstName} onChange={set("firstName")} aria-label="Prénom" />
          <input className={field} placeholder="Nom" autoComplete="family-name" value={form.lastName} onChange={set("lastName")} aria-label="Nom" />
          <input className={field} placeholder="Pharmacie" value={form.pharmacy} onChange={set("pharmacy")} aria-label="Pharmacie" />
          <input className={field} placeholder="Ville" value={form.city} onChange={set("city")} aria-label="Ville" />
          <input className={field} placeholder="Portable" type="tel" inputMode="tel" autoComplete="tel" value={form.phone} onChange={set("phone")} aria-label="Portable" />
          <input className={field} placeholder="E-mail" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" value={form.email} onChange={set("email")} aria-label="E-mail" />
        </div>
        <div data-int="">
          <p className="flex items-center gap-2 text-[16px] font-semibold text-text-secondary">
            <CalendarDays className="size-4" /> Le créneau de la démo
          </p>
          {openDays.length === 0 ? (
            <p className="mt-2 text-[17px] text-text-secondary">Aucun créneau en ligne pour le moment : choisissez « Être rappelé ».</p>
          ) : (
            <>
              <div className="mt-2.5 flex gap-2">
                {openDays.map((item, i) => (
                  <button key={item.date} type="button" onClick={() => { setDay(i); setSlot(null); }} className={cn("flex-1 rounded-xl px-2 py-2.5 text-[15px] font-semibold transition-colors", i === day ? "bg-brand-600 text-white" : "bg-white text-text-secondary")}>
                    {item.label.replace(/ (janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre)$/i, "")}
                  </button>
                ))}
              </div>
              <div className="mt-2.5 grid grid-cols-8 gap-1.5">
                {current?.slots.map((s) => (
                  <button key={s.at} type="button" disabled={s.taken} onClick={() => setSlot(s.at)} className={cn("rounded-lg py-2 text-[15px] font-semibold tabular-nums transition-colors", s.taken ? "bg-black/[0.04] text-text-tertiary line-through" : slot === s.at ? "bg-brand-600 text-white" : "bg-white text-text-primary")}>
                    {s.time.replace(":", " h ")}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
        <div className="mt-1 flex items-center justify-between gap-4 rounded-2xl bg-gradient-to-r from-[#DDF5EC] to-[#F1FBD5] px-5 py-4">
          <span className="text-[16px] font-semibold text-[#14302A]">
            Votre estimation · {simulation.clients} clients par jour · {simulation.counters} comptoir{simulation.counters > 1 ? "s" : ""}
          </span>
          <span className="text-[26px] font-bold whitespace-nowrap text-[#0B2B25]">+ {euros(Math.round(estimateAdditionalRevenue(simulation.clients).perMonthCents / 100))} / mois</span>
        </div>
        {error && <p className="rounded-xl bg-[#FFE9E2] px-4 py-2.5 text-[16px] font-medium text-[#B4400F]">{error}</p>}
        <div data-int="" className="mt-auto flex gap-3">
          <button type="button" disabled={sending} onClick={() => submit(true)} className="inline-flex h-[60px] flex-1 items-center justify-center gap-2.5 rounded-full bg-brand-600 text-[20px] font-semibold text-white shadow-[0_18px_40px_-14px_var(--color-brand-600)] active:scale-[0.98] disabled:opacity-60">
            {sending ? <Loader2 className="size-5 animate-spin" /> : <CalendarClock className="size-5" />} Réserver la démo
          </button>
          <button type="button" disabled={sending} onClick={() => submit(false)} className="h-[60px] rounded-full border border-border-subtle bg-white px-6 text-[18px] font-semibold text-text-secondary disabled:opacity-60">
            Être rappelé
          </button>
        </div>
      </Glass>
    </div>
  );
}

/* 7 ------------------------------------------------------------------ */
type PatientTab = "bilan" | "cures";

/**
 * Le patient repart avec son bilan conseil, et le retrouve dans l'appli PharmaBoost (fondateur, 15 déc. 2026 : « tu as oublié
 * de parler de l'application avec le bilan conseil »). La même vente que la bannière, sans marque ; trois onglets à toucher.
 */
export function VisitPatientSlide() {
  const [tab, setTab] = useState<PatientTab>("bilan");
  const line = (name: string, why: string, when: string, advice: boolean, delay: number) => (
    <li className="pz-in py-2.5" style={d(delay)}>
      <p className={advice ? "text-[15px] font-semibold text-brand-800" : "font-mono text-[14px] font-semibold text-text-primary"}>{name}</p>
      <p className="text-[13px] text-text-secondary">{why}</p>
      <span className="mt-1 inline-block rounded-md bg-brand-50 px-2 py-0.5 text-[12px] text-brand-900">{when}</span>
    </li>
  );
  const tabs = [
    { id: "bilan", label: "Le bilan conseil", line: "Ce qu'il a pris, comment et pourquoi", icon: <Mail className="size-5" /> },
    { id: "cures", label: "Les cures", line: "Un rappel avant la fin, à votre nom", icon: <CalendarClock className="size-5" /> },
  ] as const;
  return (
    <div className={cn(PAD, "grid grid-cols-[1fr_390px_380px] items-center gap-12")}>
      <div>
        <Kick>Le patient · le bilan et l&apos;appli</Kick>
        <Title className="text-[52px]">
          Il repart avec <Grad>son bilan conseil.</Grad>
        </Title>
        <Lead className="text-[22px]">Par e-mail, avec son accord, au nom de votre pharmacie. Il le retrouve dans l&apos;appli PharmaBoost, avec ses cures : 7 jours avant la fin, un rappel le ramène chez vous.</Lead>
      </div>
      <div className="pz-in" style={d(250)}>
        <Phone width={370}>
          <div key={tab} className="pz-fade min-h-[560px] px-5 pt-4 pb-6">
            {tab === "bilan" && (
              <>
                <p className="text-center text-[11px] font-bold tracking-[0.14em] text-brand-700 uppercase">Votre pharmacie · PharmaBoost</p>
                <p className="mt-1 text-center text-[19px] font-bold text-text-primary">Votre bilan conseil</p>
                <ul className="mt-3 divide-y divide-border-subtle">
                  {line("ISOTRÉTINOÏNE 20 mg", "Votre traitement", "Selon l'ordonnance", false, 250)}
                  {line("Hydratant oculaire", "Conseil : yeux secs sous traitement", "Matin et soir", true, 370)}
                  {line("Baume lèvres réparateur", "Conseil : lèvres sèches", "Plusieurs fois par jour", true, 490)}
                  {line("Routine peau · 3 produits", "Nettoyer, hydrater, protéger", "Matin et soir", true, 610)}
                </ul>
              </>
            )}
            {tab === "cures" && (
              <>
                <p className="text-[21px] font-bold text-[#0F2B26]">Mes cures</p>
                {[
                  { name: "Routine peau", left: "Matin et soir · encore 3 semaines" },
                  { name: "Hydratant oculaire", left: "Encore 9 jours" },
                ].map((cure, i) => (
                  <div key={cure.name} className="pz-in mt-3 rounded-2xl bg-white px-4 py-4 shadow-sm" style={d(150 + i * 150)}>
                    <p className="text-[15px] font-semibold text-[#0F2B26]">{cure.name}</p>
                    <p className="text-[13px] text-[#64748B]">{cure.left}</p>
                  </div>
                ))}
                <div className="pz-pop mt-4 rounded-xl bg-brand-600 px-4 py-3 text-[14px] font-semibold text-white" style={d(600)}>
                  Rappel 7 jours avant la fin de la cure : il revient dans votre pharmacie.
                </div>
              </>
            )}
          </div>
        </Phone>
      </div>
      <div className="space-y-3" data-int="">
        {tabs.map((t, i) => (
          <button key={t.id} type="button" onClick={() => setTab(t.id)} className={cn("pz-right flex w-full items-center gap-4 rounded-3xl border p-5 text-left transition-all", tab === t.id ? "border-brand-300 bg-white shadow-xl" : "border-white/70 bg-white/45 backdrop-blur-md")} style={d(400 + i * 120)}>
            <span className={cn("grid size-12 shrink-0 place-items-center rounded-2xl", tab === t.id ? "bg-brand-600 text-white" : "bg-brand-50 text-brand-700")}>{t.icon}</span>
            <span>
              <span className="block text-[20px] font-bold text-text-primary">{t.label}</span>
              <span className="block text-[15px] text-text-secondary">{t.line}</span>
            </span>
          </button>
        ))}
        <ExampleMark className="block pt-2 text-center" />
      </div>
    </div>
  );
}

/* 8 ------------------------------------------------------------------ */
type AppFeature = "scan" | "pharmacie" | "offres";

/**
 * L'appli PharmaBoost des patients (fondateur, 15 déc. 2026) : le scan d'une boîte, la prise de sang expliquée, la pharmacie
 * de référence, et les offres et alertes (une remise ou un challenge d'un laboratoire, une offre de la pharmacie : visibles
 * de tous les patients, avec une notification). Le stock de la pharmacie n'est PAS encore lu par l'appli : « Bientôt ».
 */
export function VisitAppSlide() {
  const [tab, setTab] = useState<AppFeature>("scan");
  const features = [
    { id: "scan", label: "Scanner une boîte", line: "Toute la fiche, les conseils, et s'ils sont dans sa pharmacie", icon: <PackageCheck className="size-5" /> },
    { id: "offres", label: "Offres et alertes", line: "Une remise labo, votre offre : tous vos patients le voient", icon: <Star className="size-5" /> },
    { id: "pharmacie", label: "Sa pharmacie", line: "Il choisit la vôtre, et y revient", icon: <Store className="size-5" /> },
  ] as const;
  return (
    <div className={cn(PAD, "grid grid-cols-[1fr_380px_420px] items-center gap-10")}>
      <div>
        <Kick>L&apos;appli PharmaBoost</Kick>
        <Title className="text-[50px]">
          Des patients qui <Grad>reviennent chez vous.</Grad>
        </Title>
        <Lead className="text-[21px]">Gratuite pour vos patients, sur l&apos;App Store. Vos offres, celles des laboratoires, et une alerte dès qu&apos;il y a du nouveau.</Lead>
      </div>
      <div className="pz-in" style={d(250)}>
        <Phone width={360}>
          <div key={tab} className="pz-fade relative min-h-[600px] px-5 pt-4 pb-6">
            {tab === "offres" && (
              <>
                <div className="pz-drop absolute inset-x-3 top-1 z-10 flex items-center gap-3 rounded-2xl bg-white/95 px-3.5 py-3 shadow-xl" style={d(500)}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- le logo statique du site */}
                  <img src="/logo-256.png" alt="" className="size-9 rounded-xl" />
                  <span className="min-w-0">
                    <span className="block text-[13px] font-bold text-[#0F2B26]">Nouvelle offre dans votre pharmacie</span>
                    <span className="block truncate text-[12px] text-[#64748B]">-20 % sur la gamme solaire, cette semaine</span>
                  </span>
                </div>
                <p className="mt-16 text-[12px] font-semibold tracking-[0.08em] text-[#0E8A7B] uppercase">Mes offres</p>
                <div className="mt-3 rounded-2xl bg-white p-5 shadow-sm">
                  <span className="inline-flex rounded-full bg-brand-50 px-2.5 py-1 text-[12px] font-bold text-brand-800">Remise laboratoire</span>
                  <p className="mt-3 text-[34px] leading-none font-extrabold text-[#0F2B26]">-20 %</p>
                  <p className="mt-1 text-[15px] font-semibold text-[#0F2B26]">Sur la gamme solaire</p>
                  <p className="mt-2 text-[12px] text-[#64748B]">Valable seulement en pharmacie PharmaBoost</p>
                </div>
                <div className="mt-3 rounded-2xl bg-white p-4 shadow-sm">
                  <span className="inline-flex rounded-full bg-[#E8FF9C] px-2.5 py-1 text-[12px] font-bold text-[#3D4F00]">Offre de votre pharmacie</span>
                  <p className="mt-2 text-[15px] font-semibold text-[#0F2B26]">2e boîte à -50 % sur les probiotiques</p>
                </div>
              </>
            )}
            {tab === "scan" && (
              <>
                <div className="flex items-center gap-3">
                  <div className="relative h-[64px] w-[64px] shrink-0 overflow-hidden rounded-2xl bg-[#0F2B26]">
                    <span className="absolute inset-0 m-auto h-[30px] w-[42px] rounded-md border-2 border-white/70" />
                    <span className="pz-scanline absolute inset-x-2 h-[2px] rounded-full bg-[#7FE0C4] shadow-[0_0_10px_#7FE0C4]" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-mono text-[14px] font-bold text-[#0F2B26]">ISOTRÉTINOÏNE 20 mg</p>
                    <p className="text-[12px] text-[#64748B]">Capsule · sur ordonnance</p>
                  </div>
                </div>
                <div className="pz-in mt-3 space-y-1.5 rounded-2xl bg-white p-3.5 shadow-sm" style={d(250)}>
                  {[
                    ["À quoi il sert", "L'acné sévère, qui résiste aux autres traitements."],
                    ["Comment le prendre", "Pendant un repas, selon l'ordonnance."],
                    ["À savoir", "Pas de grossesse pendant le traitement. Évitez le soleil. Peau, lèvres et yeux secs."],
                  ].map(([label, text]) => (
                    <p key={label} className="text-[12.5px] leading-[1.4] text-[#334155]">
                      <span className="font-bold text-[#0E8A7B]">{label} · </span>
                      {text}
                    </p>
                  ))}
                </div>
                <p className="mt-3.5 flex items-center justify-between text-[12px] font-semibold tracking-[0.06em] text-[#0E8A7B] uppercase">
                  Les conseils avec ce médicament
                </p>
                {[
                  { name: "Hydratant oculaire", why: "Yeux secs", stock: true },
                  { name: "Baume lèvres réparateur", why: "Lèvres sèches", stock: true },
                  { name: "Routine peau · 3 produits", why: "Nettoyer, hydrater, protéger", stock: true },
                ].map((item, i) => (
                  <div key={item.name} className="pz-in mt-2 flex items-center justify-between gap-2 rounded-2xl bg-white px-3.5 py-2.5 shadow-sm" style={d(450 + i * 140)}>
                    <span className="min-w-0">
                      <span className="block text-[13.5px] font-semibold text-[#0F2B26]">{item.name}</span>
                      <span className="block text-[11.5px] text-[#64748B]">{item.why}</span>
                    </span>
                    <span className="shrink-0 rounded-full bg-[#E8F6F0] px-2 py-1 text-[10.5px] font-bold text-[#0E7A4E]">● Dans votre pharmacie</span>
                  </div>
                ))}
                <p className="pz-in mt-2.5 text-center text-[11px] text-[#64748B]" style={d(900)}>
                  <span className="mr-1 rounded-full bg-[#F1EBFF] px-2 py-0.5 font-bold text-[#5B21B6]">Bientôt</span>
                  la disponibilité lue dans le stock de sa pharmacie
                </p>
              </>
            )}
            {tab === "pharmacie" && (
              <>
                <p className="text-[21px] font-bold text-[#0F2B26]">Ma pharmacie</p>
                <div className="pz-drop mt-4 rounded-2xl bg-white p-5 shadow-sm">
                  <span className="inline-flex rounded-full bg-brand-600 px-2.5 py-1 text-[12px] font-bold text-white">Ma pharmacie de référence</span>
                  <p className="mt-3 text-[18px] font-bold text-[#0F2B26]">Votre pharmacie</p>
                  <p className="text-[13px] text-[#64748B]">Ses offres, ses nouveautés, ses rappels de cure</p>
                </div>
                <div className="pz-in mt-3 rounded-2xl border border-dashed border-brand-300 bg-white/70 p-4" style={d(400)}>
                  <span className="inline-flex rounded-full bg-[#F1EBFF] px-2.5 py-1 text-[11px] font-bold text-[#5B21B6]">Bientôt</span>
                  <p className="mt-2 text-[14px] font-semibold text-[#0F2B26]">Le produit conseillé est-il en stock chez vous ?</p>
                  <p className="text-[12.5px] text-[#64748B]">Le patient le saura avant de venir.</p>
                </div>
              </>
            )}
          </div>
        </Phone>
      </div>
      <div className="space-y-2.5" data-int="">
        {features.map((t, i) => (
          <button key={t.id} type="button" onClick={() => setTab(t.id)} className={cn("pz-right flex w-full items-center gap-4 rounded-3xl border p-4 text-left transition-all", tab === t.id ? "border-brand-300 bg-white shadow-xl" : "border-white/70 bg-white/45 backdrop-blur-md")} style={d(400 + i * 110)}>
            <span className={cn("grid size-12 shrink-0 place-items-center rounded-2xl", tab === t.id ? "bg-brand-600 text-white" : "bg-brand-50 text-brand-700")}>{t.icon}</span>
            <span>
              <span className="block text-[19px] font-bold text-text-primary">{t.label}</span>
              <span className="block text-[14.5px] leading-[1.35] text-text-secondary">{t.line}</span>
            </span>
          </button>
        ))}
        <ExampleMark className="block pt-1 text-center" />
      </div>
    </div>
  );
}

/* 9 ------------------------------------------------------------------ */
/** La prise de sang, avec le visuel mis en place pour la conférence (carte du corps, jauges, profils) — sans marque. */
export function VisitBloodSlide() {
  return (
    <div className={cn(PAD, "grid grid-cols-[1fr_620px] items-center gap-14")}>
      <div>
        <Kick>L&apos;appli · la prise de sang</Kick>
        <Title className="text-[54px]">
          Sa prise de sang, <Grad>enfin claire.</Grad>
        </Title>
        <Lead className="text-[22px]">Le patient photographie ses résultats dans l&apos;appli. Chaque analyse se place sur une carte du corps, expliquée simplement. Pour un manque léger : le complément à venir demander chez vous.</Lead>
        <ul className="mt-8 space-y-3 text-[19px] text-text-primary">
          {[
            { icon: <Sparkles className="size-5" />, text: "Un point de couleur par analyse, sur son organe" },
            { icon: <PackageCheck className="size-5" />, text: "Les compléments validés par notre pharmacienne" },
            { icon: <ShieldCheck className="size-5" />, text: "Une valeur haute ou très basse : à montrer au médecin" },
          ].map((item, i) => (
            <li key={item.text} className="pz-left flex items-center gap-3" style={d(350 + i * 110)}>
              <span className="grid size-10 place-items-center rounded-full bg-brand-50 text-brand-700">{item.icon}</span>
              {item.text}
            </li>
          ))}
        </ul>
        <p className="pz-in mt-6 text-[16px] font-semibold text-brand-800" style={d(700)}>Touchez un organe, ou changez de patient en haut.</p>
      </div>
      <div className="pz-right relative" style={d(250)}>
        <BloodDemo compact className="w-full" />
      </div>
    </div>
  );
}
