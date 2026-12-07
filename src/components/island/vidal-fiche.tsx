"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { ChevronLeft, Info, Loader2 } from "lucide-react";
import type { BannerFiche } from "@/core/vidal/fiche";
import { HelixBackdrop } from "@/components/app/helix/helix-backdrop";
import { IslandShell } from "./island-shell";

/**
 * La fiche VIDAL d'un produit, dans la bannière (fondateur, 6 déc. 2026 : « toujours pouvoir cliquer sur le produit et avoir
 * accès à sa fiche complète : indications, contre-indications, ce que c'est, comment le prendre — grâce à VIDAL »).
 *
 * `FicheSource` dit où lire la fiche (l'adresse d'un nom de produit) ; absente, les produits ne sont pas cliquables (jamais un
 * bouton qui ne mène à rien). `FicheOpener` est fourni par la bannière : un clic sur un produit ouvre sa fiche à la place.
 */
export const FicheSource = createContext<((name: string) => string) | null>(null);
export const FicheOpener = createContext<((name: string) => void) | null>(null);

/** Un produit cliquable vers sa fiche VIDAL ; sans source de fiche, le texte seul. */
export function FicheLink({ name, children, className }: { name: string; children: ReactNode; className?: string }) {
  const open = useContext(FicheOpener);
  if (!open) return <span className={className}>{children}</span>;
  return (
    <button
      type="button"
      data-ile-fiche-lien=""
      onClick={(event) => {
        event.stopPropagation();
        open(name);
      }}
      className={`text-left underline decoration-[#0E8A7B]/35 decoration-dotted underline-offset-2 hover:decoration-[#0E8A7B] ${className ?? ""}`}
      title="Voir la fiche VIDAL"
    >
      {children}
    </button>
  );
}

type Loaded = { state: "loading" } | { state: "ok"; fiche: BannerFiche } | { state: "error"; error: string };

const INK = "#0F2B26";
const GREEN = "#0E8A7B";
const MUTED = "#5B6B66";

export function FicheIsland({ name, width, onBack }: { name: string; width: number; onBack: () => void }) {
  const source = useContext(FicheSource);
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  useEffect(() => {
    if (!source) return;
    const controller = new AbortController();
    fetch(source(name), { signal: controller.signal, cache: "force-cache" })
      .then((response) => response.json() as Promise<{ ok: boolean; fiche?: BannerFiche; error?: string }>)
      .then((data) => setLoaded(data.ok && data.fiche ? { state: "ok", fiche: data.fiche } : { state: "error", error: data.error ?? "Fiche indisponible." }))
      .catch((error: unknown) => {
        if ((error as { name?: string })?.name !== "AbortError") setLoaded({ state: "error", error: "VIDAL ne répond pas." });
      });
    return () => controller.abort();
  }, [name, source]);
  const fiche = loaded.state === "ok" ? loaded.fiche : null;
  // L'essentiel d'abord (fondateur, 6 déc. 2026 : « pas une liste hyper longue ») ; « Toute la fiche VIDAL » déplie le détail.
  const [all, setAll] = useState(false);
  const short = !all;
  return (
    <IslandShell width={width} tone="accent" className="crd-light" contentKey={`fiche-${name}`} label={`Fiche VIDAL : ${name}`}>
      <div data-ile-fiche="" className="relative overflow-hidden rounded-[22px] crd-frame bg-[#EFF3F1]">
        <div className="pointer-events-none absolute inset-0 isolate" aria-hidden="true">
          <HelixBackdrop position="contained" framing="app" lazy className="[&_canvas]:scale-[1.6]" />
        </div>
        <div className="crd-pad relative p-2">
          <div className="rounded-[18px] bg-white p-2.5 text-left shadow-[0_12px_32px_-18px_rgba(15,43,38,0.55)]" style={{ color: INK }}>
            <button type="button" onClick={onBack} className="-ml-1 inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-semibold hover:bg-[#F3F7F5]" style={{ color: GREEN }}>
              <ChevronLeft className="size-3.5" aria-hidden="true" /> Retour
            </button>
            <p className="mt-1 flex items-center gap-1 text-[9.5px] font-bold tracking-[0.12em] uppercase" style={{ color: GREEN }}>
              <Info className="size-3" aria-hidden="true" /> Fiche VIDAL
            </p>
            <p className="text-[13.5px] leading-[17px] font-bold break-words">{fiche?.name ?? name}</p>
            {fiche && <p className="text-[10.5px]" style={{ color: MUTED }}>{[fiche.kindLabel, fiche.laboratory].filter(Boolean).join(" · ")}</p>}
            {fiche?.otherDose && <p className="mt-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold" style={{ background: "#FFF1E0", color: "#B54708" }}>Dosage différent dans VIDAL : mêmes indications, vérifiez la posologie.</p>}
            {loaded.state === "loading" && (
              <p className="mt-2 flex items-center gap-1.5 text-[11.5px]" style={{ color: MUTED }}>
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> Lecture de la fiche VIDAL…
              </p>
            )}
            {loaded.state === "error" && <p className="mt-2 text-[11.5px]" style={{ color: MUTED }}>{loaded.error}</p>}
            {fiche && (
              <div className="mt-2 max-h-[360px] space-y-2 overflow-y-auto pr-1 text-[11.5px] leading-[15.5px]">
                <Section title="Ce que c'est" short={short}>{fiche.what}</Section>
                <Section title="Indications" short={short}>{fiche.indications.length ? <List items={fiche.indications} short={short} /> : null}</Section>
                <Section title="Comment le prendre" short={short}>{fiche.howTo}</Section>
                <Section title="Contre-indications" danger short={short}>{fiche.contraindications.length ? <List items={fiche.contraindications} short={short} /> : null}</Section>
                <Section title="Grossesse et allaitement" short={short}>{fiche.pregnancy}</Section>
                {all && <Section title="Précautions">{fiche.precautions}</Section>}
                {all && <Section title="Effets indésirables">{fiche.sideEffects.length ? <List items={fiche.sideEffects} /> : null}</Section>}
                {all && <Section title="Composition">{fiche.composition}</Section>}
                <button type="button" data-ile-fiche-tout="" onClick={() => setAll((value) => !value)} className="w-full rounded-lg border px-2 py-1 text-[11px] font-semibold hover:bg-[#F6F9F8]" style={{ borderColor: "#E3EBE8", color: GREEN }}>
                  {all ? "Revenir à l'essentiel" : "Toute la fiche VIDAL"}
                </button>
              </div>
            )}
            {fiche && <p className="mt-2 border-t border-[#E3EBE8] pt-1.5 text-[10px]" style={{ color: MUTED }}>Source : VIDAL{fiche.baseDate ? `, base du ${fiche.baseDate.split("-").reverse().join("/")}` : ""}.</p>}
          </div>
        </div>
      </div>
    </IslandShell>
  );
}

/** Une rubrique de la fiche ; vide (VIDAL ne la donne pas), elle ne s'affiche pas. */
function Section({ title, children, danger = false, short = false }: { title: string; children: ReactNode; danger?: boolean; short?: boolean }) {
  if (children === null || children === undefined || children === "") return null;
  return (
    <div>
      <p className="text-[9.5px] font-bold tracking-[0.12em] uppercase" style={{ color: danger ? "#B42318" : GREEN }}>{title}</p>
      <div className={`whitespace-pre-line${short ? " line-clamp-3" : ""}`} style={danger ? { color: "#B42318" } : undefined}>{children}</div>
    </div>
  );
}

function List({ items, short = false }: { items: string[]; short?: boolean }) {
  return (
    <ul className="space-y-0.5">
      {(short ? items.slice(0, 3) : items).map((item) => (
        <li key={item}>• {item}</li>
      ))}
    </ul>
  );
}
