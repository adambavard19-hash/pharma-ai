"use client";

import { useEffect, useState, useTransition } from "react";
import { Bell, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AGE_RANGES } from "@/core/patient-app/profile";
import { PUSH_SCREENS } from "@/core/patient-app/push-campaign";
import { countAppPushAudienceAction, sendAppPushAction } from "@/server/actions/admin-app-push";

const IDEAS = [
  { title: "Un médicament à comprendre ?", body: "Scannez sa boîte : sa fiche officielle et le conseil de votre pharmacie, en un instant.", screen: "/app/scanner" },
  { title: "Votre prise de sang en clair", body: "Ajoutez vos résultats : chaque marqueur expliqué simplement, et ce qui mérite l'avis de votre pharmacien.", screen: "/app/prise-de-sang" },
  { title: "Votre cure, jusqu'au bout", body: "Retrouvez vos bilans conseil et vos rappels de fin de cure dans votre espace.", screen: "/app/bilans" },
  { title: "Du nouveau dans votre pharmacie", body: "De nouvelles offres vous attendent dans l'appli PharmaBoost.", screen: "/app/offres" },
];

/** Écrire une notification et l'envoyer aux téléphones de l'appli : à tous, ou à une pharmacie, un âge, un département. */
export function PushComposer({ pharmacies, configured }: { pharmacies: { id: string; name: string }[]; configured: boolean }) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [screen, setScreen] = useState<string>(PUSH_SCREENS[0].key);
  const [pharmacyId, setPharmacyId] = useState("");
  const [ageRange, setAgeRange] = useState("");
  const [department, setDepartment] = useState("");
  const [count, setCount] = useState<number | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    let alive = true;
    void countAppPushAudienceAction({ pharmacyId, ageRange, department }).then((result) => {
      if (alive) setCount(result.ok ? result.data.count : null);
    });
    return () => {
      alive = false;
    };
  }, [pharmacyId, ageRange, department]);

  const field = "mt-1 h-10 w-full rounded-lg border border-border-default bg-surface-card px-3 text-[14px]";
  return (
    <div data-appli-notification="" className="space-y-4">
      {!configured && <p className="rounded-xl bg-warning-50 px-4 py-3 text-[13px] text-warning-800 dark:bg-warning-950 dark:text-warning-300">La clé Apple des notifications (APNs) n&apos;est pas encore posée : vous pouvez préparer un message, il ne partira qu&apos;une fois la clé en place.</p>}
      <div>
        <p className="text-[12.5px] font-medium text-text-tertiary">Idées de messages (cliquez pour reprendre)</p>
        <div className="mt-1.5 flex flex-wrap gap-2">
          {IDEAS.map((idea) => (
            <button key={idea.title} type="button" onClick={() => { setTitle(idea.title); setBody(idea.body); setScreen(idea.screen); }} className="rounded-full border border-border-subtle px-3 py-1 text-[12.5px] text-text-secondary hover:border-brand-400">
              {idea.title}
            </button>
          ))}
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3">
          <label className="block text-[13px] font-medium text-text-secondary">
            Titre <span className="text-text-tertiary">({title.length}/60)</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={60} className={field} />
          </label>
          <label className="block text-[13px] font-medium text-text-secondary">
            Message <span className="text-text-tertiary">({body.length}/180)</span>
            <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={180} rows={3} className="mt-1 w-full rounded-lg border border-border-default bg-surface-card px-3 py-2 text-[14px]" />
          </label>
          <label className="block text-[13px] font-medium text-text-secondary">
            En la touchant, la personne arrive sur
            <select value={screen} onChange={(e) => setScreen(e.target.value)} className={field}>
              {PUSH_SCREENS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </label>
        </div>
        <div className="space-y-3">
          <label className="block text-[13px] font-medium text-text-secondary">
            Pharmacie
            <select value={pharmacyId} onChange={(e) => setPharmacyId(e.target.value)} className={field}>
              <option value="">Toutes</option>
              {pharmacies.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label className="block text-[13px] font-medium text-text-secondary">
            Âge
            <select value={ageRange} onChange={(e) => setAgeRange(e.target.value)} className={field}>
              <option value="">Tous les âges</option>
              {AGE_RANGES.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
            </select>
          </label>
          <label className="block text-[13px] font-medium text-text-secondary">
            Département <span className="text-text-tertiary">(06, 75… vide = tous)</span>
            <input value={department} onChange={(e) => setDepartment(e.target.value.slice(0, 3))} className={field} />
          </label>
          <div className="rounded-xl bg-surface-sunken p-3">
            <p className="flex items-center gap-1.5 text-[12px] font-semibold text-text-tertiary"><Bell className="size-3.5" aria-hidden="true" /> Aperçu</p>
            <p className="mt-1 text-[14px] font-bold text-text-primary">{title || "Titre de la notification"}</p>
            <p className="text-[13px] text-text-secondary">{body || "Le message s'affiche ici."}</p>
          </div>
        </div>
      </div>
      {message && <p className={`text-[13.5px] font-medium ${message.ok ? "text-success-700" : "text-danger-700"}`}>{message.text}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          disabled={pending || !title.trim() || !body.trim() || count === 0}
          onClick={() => {
            if (!window.confirm(`Envoyer cette notification à ${count ?? 0} téléphone(s) ?`)) return;
            start(async () => {
              const result = await sendAppPushAction({ title, body, screen, pharmacyId, ageRange, department });
              setMessage(result.ok ? { ok: true, text: result.message ?? "Envoyée." } : { ok: false, text: result.error });
              if (result.ok) { setTitle(""); setBody(""); }
            });
          }}
        >
          <Send className="size-4" aria-hidden="true" /> Envoyer
        </Button>
        <span className="text-[13px] text-text-secondary">{count === null ? "…" : `${count} téléphone${count > 1 ? "s" : ""} recevront cette notification`}</span>
      </div>
    </div>
  );
}
