"use client";

import { useState } from "react";
import { ArrowRight, BookOpenCheck, Loader2, MessageCircleQuestion, X } from "lucide-react";
import { HelixBackdrop } from "@/components/app/helix/helix-backdrop";
import { IslandShell } from "./island-shell";
import { Emph, FicheIsland, FicheLink, FicheOpener } from "./vidal-fiche";

export type VidalAnswerState = { question: string; loading: boolean; answer?: string; sources?: string[]; error?: string };

const INK = "#0F2B26";
const GREEN = "#0E8A7B";
const MUTED = "#5B6B66";

/**
 * La réponse VIDAL à la question libre du pharmacien, bannière au repos (fondateur, 7 déc. 2026 : « il clique sur la bannière, il
 * tape la question, et il a la réponse grâce à VIDAL »). Courte, la réponse d'abord, puis les fiches VIDAL lues (cliquables).
 */
export function VidalAnswerIsland({ state, width, onClose, onAgain, advice, onShowAdvice }: { state: VidalAnswerState; width: number; onClose: () => void; onAgain: () => void; /** Les conseils en stock trouvés pour la même question (la vente ouverte). */ advice?: string[] | null; onShowAdvice?: () => void }) {
  const [fiche, setFiche] = useState<string | null>(null);
  if (fiche) return <FicheIsland name={fiche} width={width} onBack={() => setFiche(null)} />;
  return (
    <IslandShell width={width} tone="accent" className="crd-light" contentKey={`vidal-${state.question}`} label="Réponse VIDAL">
      <div data-ile-vidal-reponse="" className="relative overflow-hidden rounded-[22px] crd-frame bg-[#EFF3F1]">
        <div className="pointer-events-none absolute inset-0 isolate" aria-hidden="true">
          <HelixBackdrop position="contained" framing="app" lazy className="[&_canvas]:scale-[1.6]" />
        </div>
        <div className="crd-pad relative p-2">
          <div className="rounded-[18px] bg-white p-3 text-left shadow-[0_12px_32px_-18px_rgba(15,43,38,0.55)]" style={{ color: INK }}>
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1 text-[9.5px] font-bold tracking-[0.12em] uppercase" style={{ color: GREEN }}>
                <BookOpenCheck className="size-3.5" aria-hidden="true" /> Réponse VIDAL
              </span>
              <button type="button" onClick={onClose} aria-label="Fermer" className="grid size-6 place-items-center rounded-full hover:bg-[#F3F7F5]" style={{ color: MUTED }}>
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </div>
            <p className="mt-1.5 flex gap-1.5 text-[12px] leading-[16px]" style={{ color: MUTED }}>
              <MessageCircleQuestion className="mt-px size-3.5 shrink-0" aria-hidden="true" />
              <span className="italic">« {state.question} »</span>
            </p>
            {state.loading ? (
              <p className="mt-2.5 flex items-center gap-1.5 text-[12.5px]" style={{ color: MUTED }}>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" /> VIDAL cherche la réponse…
              </p>
            ) : state.error ? (
              <p className="mt-2.5 text-[12.5px]" style={{ color: "#B42318" }}>{state.error}</p>
            ) : (
              <p data-ile-vidal-texte="" className="mt-2.5 rounded-lg px-2.5 py-2 text-[13px] leading-[18.5px]" style={{ background: "#EAF6F0" }}>
                <Emph text={state.answer ?? ""} />
              </p>
            )}
            {!state.loading && state.sources && state.sources.length > 0 && (
              <FicheOpener.Provider value={setFiche}>
                <div className="mt-2 flex flex-wrap items-center gap-1 text-[11px]">
                  <span style={{ color: MUTED }}>Fiches lues :</span>
                  {state.sources.map((source) => (
                    <FicheLink key={source} name={source} className="rounded-full bg-[#F1F4F3] px-2 py-0.5 font-semibold">
                      {source}
                    </FicheLink>
                  ))}
                </div>
              </FicheOpener.Provider>
            )}
            {advice && advice.length > 0 && onShowAdvice && (
              <button type="button" data-ile-vidal-conseils="" onClick={onShowAdvice} className="mt-2.5 flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-white" style={{ background: GREEN }}>
                <span className="min-w-0">
                  <span className="block text-[12.5px] font-bold">{advice.length > 1 ? `${advice.length} conseils associés en stock` : "1 conseil associé en stock"}</span>
                  <span className="block truncate text-[11px] opacity-85">{advice.join(" · ")}</span>
                </span>
                <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
              </button>
            )}
            <div className="mt-2.5 flex items-center justify-between border-t border-[#E3EBE8] pt-2">
              <span className="text-[10px]" style={{ color: MUTED }}>Source : VIDAL. Le pharmacien reste juge.</span>
              {!state.loading && (
                <button type="button" onClick={onAgain} className="rounded-full px-2.5 py-1 text-[11px] font-bold text-white" style={{ background: GREEN }}>
                  Autre question
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </IslandShell>
  );
}
