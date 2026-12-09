"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { submitSiteLeadAction } from "@/server/actions/site-leads";
import { siteLeadSchema } from "@/core/site/lead-form";
import { formatDemoSlot, type DemoDay } from "@/core/site/demo-slots";
import { cn } from "@/lib/utils";
import { Flow, type FlowErrors, type FlowStep } from "@/components/flow/flow";
import { ChoiceCards, CountAnswer, LiveCard, LiveRow, TextAnswer } from "@/components/flow/controls";
import { EmailAnswer } from "@/components/flow/email-answer";

const LGOS = ["LGPI (Pharmagest)", "Winpharma", "Smart Rx (Cegedim)", "Léo (Isipharm)", "Périphar", "Alliance+", "Pharmaland", "Autre logiciel"];
/** « Aucun créneau ne me convient » : l'équipe rappelle pour en fixer un. */
const CALL_ME = "__rappel";
const slotLabel = (value: string) => (value === CALL_ME ? "À fixer ensemble (nous vous rappelons)" : value ? formatDemoSlot(new Date(value)) : null);
/** Comment l'officine a connu PharmaBoost (fondateur, 9 déc. 2026). « Autre » ouvre un champ libre. */
const SOURCES = ["Le site PharmaBoost", "PharmagoraPlus", "Instagram", "LinkedIn", "Autre"];
const OTHER_SOURCE = "Autre";

type Values = {
  firstName: string;
  lastName: string;
  pharmacyName: string;
  city: string;
  lgo: string;
  postCount: string;
  /** Comment l'officine nous a connus, et le texte libre quand c'est « Autre ». */
  source: string;
  sourceOther: string;
  /** L'instant ISO du créneau réservé, ou CALL_ME. */
  demoAt: string;
  email: string;
  phone: string;
  website: string;
};

const contactNameOf = (v: Values) => [v.firstName.trim(), v.lastName.trim()].filter(Boolean).join(" ");
const sourceOf = (v: Values) => (v.source === OTHER_SOURCE ? (v.sourceOther.trim() ? `Autre : ${v.sourceOther.trim()}` : OTHER_SOURCE) : v.source);

/** Comment ils nous ont connus rejoint le message : le serveur ne reçoit que du texte libre, comme avant. */
function composeMessage(v: Values): string {
  return v.source ? `Nous a connus par : ${sourceOf(v).slice(0, 200)}.` : "";
}

function toPayload(v: Values, salesRepCode = "") {
  const posts = Number(v.postCount);
  return {
    kind: "DEMO" as const,
    pharmacyName: v.pharmacyName,
    contactName: contactNameOf(v),
    email: v.email,
    phone: v.phone,
    city: v.city,
    lgo: v.lgo,
    postCount: v.postCount && Number.isFinite(posts) && posts > 0 ? Math.round(posts) : null,
    message: composeMessage(v),
    preferredSlot: "",
    demoAt: v.demoAt === CALL_ME ? "" : v.demoAt,
    referralCode: "",
    salesRepCode,
    website: v.website,
  };
}

/** Les règles du serveur (siteLeadSchema), appliquées aux seuls champs de la question ; prénom, nom et téléphone sont obligatoires ici. */
function validate(v: Values, fields: string[]): FlowErrors {
  const errors: FlowErrors = {};
  if (fields.includes("firstName") && !v.firstName.trim()) errors.firstName = "Indiquez votre prénom.";
  if (fields.includes("lastName") && !v.lastName.trim()) errors.lastName = "Indiquez votre nom.";
  if (fields.includes("phone") && v.phone.replace(/\D/g, "").length < 9) errors.phone = "Indiquez votre numéro de téléphone.";
  if (fields.includes("source") && !v.source) errors.source = "Choisissez une réponse.";
  if (fields.includes("city") && !v.city.trim()) errors.city = "Indiquez la ville de l'officine.";
  const parsed = siteLeadSchema.safeParse(toPayload(v));
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0]);
      const field = key === "contactName" ? "lastName" : key;
      if (fields.includes(field)) errors[field] ??= issue.path[0] === "postCount" ? "Indiquez un nombre entre 1 et 50." : issue.message;
    }
  }
  return errors;
}

const firstName = (v: Values) => v.firstName.trim();

/**
 * La demande de démonstration, une question à la fois. Les coordonnées de
 * l'officine et ce qu'elle veut voir : aucune donnée de santé, aucune donnée
 * patient.
 */
export function LeadForm({ days, salesRepCode = "" }: { days: DemoDay[]; /** Le lien d'un commercial (17 oct. 2026) : la demande lui est attribuée. */ salesRepCode?: string }) {
  const router = useRouter();
  const initialValues = useMemo<Values>(() => ({ firstName: "", lastName: "", pharmacyName: "", city: "", lgo: "", postCount: "", source: "", sourceOther: "", demoAt: "", email: "", phone: "", website: "" }), []);

  const steps = useMemo<FlowStep<Values>[]>(
    () => [
      {
        id: "nom",
        section: "Vous",
        question: "Bonjour ! Comment vous appelez-vous ?",
        help: "Pour que la personne qui vous appelle sache à qui elle parle.",
        fields: ["firstName", "lastName"],
        seconds: 8,
        validate: (v) => validate(v, ["firstName", "lastName"]),
        render: ({ values, errors, set }) => (
          <div className="grid gap-4 sm:grid-cols-2">
            <TextAnswer label="Prénom" value={values.firstName} onValueChange={(v) => set("firstName", v)} error={errors.firstName} placeholder="Prénom" autoComplete="given-name" />
            <TextAnswer label="Nom" value={values.lastName} onValueChange={(v) => set("lastName", v)} error={errors.lastName} placeholder="Nom" autoComplete="family-name" />
          </div>
        ),
        recap: { label: "Nom", value: (v) => contactNameOf(v) || null },
      },
      {
        id: "contact",
        section: "Vous",
        question: (v) => (firstName(v) ? `Où pouvons-nous vous joindre, ${firstName(v)} ?` : "Où pouvons-nous vous joindre ?"),
        help: "La confirmation de votre démo part aussitôt à cette adresse.",
        fields: ["email", "phone"],
        seconds: 12,
        validate: (v) => validate(v, ["email", "phone"]),
        render: ({ values, errors, set }) => (
          <div className="grid gap-4 sm:grid-cols-[1.4fr_1fr]">
            <EmailAnswer label="E-mail" value={values.email} onValueChange={(v) => set("email", v)} error={errors.email} placeholder="vous@officine.fr" />
            <TextAnswer label="Téléphone" type="tel" value={values.phone} onValueChange={(v) => set("phone", v)} error={errors.phone} autoComplete="tel" placeholder="06 …" hint="Nous vous appelons à ce numéro." />
          </div>
        ),
        recap: { label: "Contact", value: (v) => [v.email.trim(), v.phone.trim()].filter(Boolean).join(" · ") || null },
      },
      {
        id: "officine",
        section: "Votre officine",
        question: (v) => (firstName(v) ? `Merci ${firstName(v)}. Dans quelle officine exercez-vous ?` : "Dans quelle officine exercez-vous ?"),
        fields: ["pharmacyName", "city"],
        seconds: 10,
        validate: (v) => validate(v, ["pharmacyName", "city"]),
        render: ({ values, errors, set }) => (
          <div className="grid gap-4 sm:grid-cols-[1.4fr_1fr]">
            <TextAnswer label="Officine" value={values.pharmacyName} onValueChange={(v) => set("pharmacyName", v)} error={errors.pharmacyName} placeholder="Pharmacie du Centre" autoComplete="organization" />
            <TextAnswer label="Ville" value={values.city} onValueChange={(v) => set("city", v)} error={errors.city} autoComplete="address-level2" />
          </div>
        ),
        recap: { label: "Officine", value: (v) => [v.pharmacyName.trim(), v.city.trim()].filter(Boolean).join(", ") || null },
      },
      {
        id: "logiciel",
        section: "Votre officine",
        question: "Quel logiciel utilisez-vous au comptoir ?",
        help: "La démonstration se fait sur votre logiciel de gestion.",
        fields: ["lgo"],
        optional: true,
        seconds: 5,
        render: ({ values, choose }) => <ChoiceCards label="Logiciel de gestion" options={LGOS.map((l) => ({ value: l, label: l }))} value={values.lgo} onChoose={(v) => choose("lgo", v)} />,
        recap: { label: "Logiciel", value: (v) => v.lgo || null },
      },
      {
        id: "postes",
        section: "Votre officine",
        question: "Combien de postes de comptoir ?",
        fields: ["postCount"],
        optional: true,
        seconds: 5,
        validate: (v) => validate(v, ["postCount"]),
        render: ({ values, errors, set, choose }) => <CountAnswer label="Postes de comptoir" value={values.postCount} onValueChange={(v) => set("postCount", v)} onChoose={(v) => choose("postCount", v)} quick={[1, 2, 3, 4]} max={50} error={errors.postCount} />,
        recap: { label: "Postes", value: (v) => v.postCount || null },
      },
      {
        id: "connu",
        section: "Vous",
        question: "Comment avez-vous entendu parler de PharmaBoost ?",
        fields: ["source", "sourceOther"],
        seconds: 5,
        validate: (v) => validate(v, ["source"]),
        render: ({ values, errors, set, choose }) => (
          <div className="space-y-4">
            <ChoiceCards label="Comment nous avez-vous connus" options={SOURCES.map((source) => ({ value: source, label: source }))} value={values.source} onChoose={(v) => (v === OTHER_SOURCE ? set("source", v) : choose("source", v))} />
            {values.source === OTHER_SOURCE && <TextAnswer label="Précisez" value={values.sourceOther} onValueChange={(v) => set("sourceOther", v)} placeholder="Un confrère, un salon, un article…" />}
            {errors.source && <p className="text-[13px] text-danger-700">{errors.source}</p>}
          </div>
        ),
        recap: { label: "Nous a connus par", value: (v) => (v.source ? sourceOf(v) : null) },
      },
      {
        id: "creneau",
        section: "Votre démo",
        question: "Choisissez le jour et l'heure de votre démo.",
        help: "Un appel de 20 minutes, heure de Paris. Le créneau vous est confirmé aussitôt par e-mail.",
        fields: ["demoAt"],
        seconds: 10,
        validate: (v) => (v.demoAt ? {} : { demoAt: "Choisissez un créneau, ou demandez à être rappelé." }),
        render: ({ values, errors, set, choose }) => <DemoSlotPicker days={days} value={values.demoAt} error={errors.demoAt} onPick={(at) => set("demoAt", at)} onCallMe={() => choose("demoAt", CALL_ME)} />,
        recap: { label: "Créneau", value: (v) => slotLabel(v.demoAt) },
      },
    ],
    [days],
  );

  return (
    <Flow<Values>
      name="demo"
      steps={steps}
      initialValues={initialValues}
      honeypot="website"
      autoFocus
      recapTitle="Tout est prêt pour votre démo."
      aside={(v) => <DemoAside values={v} />}
      final={() => (
        <p className="text-[13px] leading-5 text-text-tertiary">
          Vos coordonnées servent uniquement à organiser la démonstration.{" "}
          <Link href="/decouvrir/confidentialite" target="_blank" rel="noopener" className="font-medium text-brand-700 underline underline-offset-2 hover:text-brand-800">
            Confidentialité
          </Link>
        </p>
      )}
      submitLabel="Réserver ma démo"
      submitHint="Le créneau vous est confirmé aussitôt par e-mail."
      onSubmit={async (v) => {
        const result = await submitSiteLeadAction(toPayload(v, salesRepCode));
        if (!result.ok) return { ok: false, error: result.error };
        router.push(v.demoAt && v.demoAt !== CALL_ME ? `/decouvrir/merci?type=demo&creneau=${encodeURIComponent(v.demoAt)}` : "/decouvrir/merci?type=demo");
        return { ok: true };
      }}
    />
  );
}

function DemoAside({ values }: { values: Values }) {
  return (
    <LiveCard title="Votre démo" footer="Un appel de 20 minutes, sur votre poste de comptoir. Confirmé aussitôt par e-mail.">
      <div className="divide-y divide-border-subtle/70">
        <LiveRow label="Avec" value={contactNameOf(values)} />
        <LiveRow label="Contact" value={[values.email.trim(), values.phone.trim()].filter(Boolean).join(" · ")} />
        <LiveRow label="Officine" value={[values.pharmacyName.trim(), values.city.trim()].filter(Boolean).join(", ")} />
        <LiveRow label="Logiciel" value={values.lgo} />
        <LiveRow label="Postes de comptoir" value={values.postCount} />
        <LiveRow label="Nous a connus par" value={values.source ? sourceOf(values) : ""} />
        <LiveRow label="Créneau" value={slotLabel(values.demoAt)} />
      </div>
    </LiveCard>
  );
}

/**
 * Le jour puis l'heure : les jours ouvrés à venir et leurs heures. Un créneau pris par une autre officine (ou bloqué par
 * l'équipe) reste affiché, grisé « Réservé » ; la page se relit toute seule, et s'il est pris entre-temps, l'envoi le dit
 * et la personne en choisit un autre.
 */
function DemoSlotPicker({ days, value, error, onPick, onCallMe }: { days: DemoDay[]; value: string; error?: string; onPick: (at: string) => void; onCallMe: () => void }) {
  const [dayIndex, setDayIndex] = useState(() => Math.max(0, days.findIndex((day) => day.slots.some((slot) => slot.at === value))));
  const day = days[dayIndex];
  const router = useRouter();
  // Le calendrier en direct : relu toutes les vingt secondes tant que la page est à l'écran (ce qui est déjà saisi reste).
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [router]);
  return (
    <div className="space-y-5">
      {days.length > 0 ? (
        <>
          <div role="radiogroup" aria-label="Jour" className="-mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-1">
            {days.map((d, i) => {
              const [weekday, ...rest] = d.label.split(" ");
              return (
                <button
                  key={d.date}
                  type="button"
                  role="radio"
                  aria-checked={i === dayIndex}
                  onClick={() => setDayIndex(i)}
                  className={cn(
                    "flex min-w-[88px] shrink-0 snap-start flex-col items-center rounded-xl border px-3 py-2.5 text-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500",
                    i === dayIndex ? "border-brand-600 bg-brand-600 text-white" : "border-border-default bg-surface-card text-text-primary hover:border-brand-300",
                  )}
                >
                  <span className={cn("text-[12.5px] font-medium", i === dayIndex ? "text-white/85" : "text-text-secondary")}>{weekday}</span>
                  <span className="text-[15px] leading-6 font-semibold">{rest.join(" ")}</span>
                </button>
              );
            })}
          </div>
          {day && (
            <div role="radiogroup" aria-label={`Heure, ${day.label}`} className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {day.slots.map((slot) =>
                slot.taken ? (
                  <div key={slot.at} data-creneau-reserve="" aria-label={`${slot.time}, déjà réservé`} className="flex h-11 flex-col items-center justify-center rounded-xl border border-dashed border-border-default bg-surface-subtle text-text-tertiary">
                    <span className="text-[14px] leading-4 font-semibold tabular-nums line-through">{slot.time}</span>
                    <span className="text-[10.5px] leading-3 font-medium">Réservé</span>
                  </div>
                ) : (
                  <button
                    key={slot.at}
                    type="button"
                    role="radio"
                    aria-checked={value === slot.at}
                    onClick={() => onPick(slot.at)}
                    className={cn(
                      "h-11 rounded-xl border text-[15px] font-semibold tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500",
                      value === slot.at ? "border-brand-600 bg-brand-600 text-white" : "border-border-default bg-surface-card text-text-primary hover:border-brand-300",
                    )}
                  >
                    {slot.time}
                  </button>
                ),
              )}
            </div>
          )}
          {value && value !== CALL_ME && <p className="text-[14.5px] font-medium text-brand-800">Votre démo : {slotLabel(value)}.</p>}
        </>
      ) : (
        <p className="text-[14.5px] text-text-secondary">Aucun créneau libre en ce moment : nous vous rappelons pour en fixer un.</p>
      )}
      <button type="button" onClick={onCallMe} className={cn("text-[14px] font-medium underline underline-offset-2", value === CALL_ME ? "text-brand-800" : "text-text-secondary hover:text-text-primary")}>
        {value === CALL_ME ? "Nous vous rappelons pour fixer le créneau ✓" : "Aucun créneau ne me convient : rappelez-moi"}
      </button>
      {error && <p className="text-[13.5px] text-danger-600" role="alert">{error}</p>}
    </div>
  );
}
