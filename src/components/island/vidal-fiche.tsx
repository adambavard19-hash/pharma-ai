"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Baby, Ban, ChevronLeft, FlaskConical, Info, Loader2, Pill, Target, TriangleAlert } from "lucide-react";
import type { BannerFiche } from "@/core/vidal/fiche";
import { HelixBackdrop } from "@/components/app/helix/helix-backdrop";
import { IslandShell } from "./island-shell";

/**
 * La fiche VIDAL d'un produit, dans la bannière (fondateur, 6 déc. 2026 : « toujours pouvoir cliquer sur le produit et avoir
 * accès à sa fiche complète : indications, contre-indications, ce que c'est, comment le prendre — grâce à VIDAL »).
 *
 * `FicheSource` sait lire la fiche d'un nom de produit (au poste : par l'agent ; dans l'aperçu : par le serveur de développement) ;
 * absente, les produits ne sont pas cliquables (jamais un bouton qui ne mène à rien). `FicheOpener` est fourni par la bannière :
 * un clic sur un produit ouvre sa fiche à la place.
 */
export type FicheResult = { ok: boolean; fiche?: BannerFiche & { otherDose?: boolean }; error?: string };
export type FicheLoader = (name: string) => Promise<FicheResult>;
export const FicheSource = createContext<FicheLoader | null>(null);

/** Une source de fiche qui lit une adresse (l'aperçu). */
export function ficheFromUrl(urlOf: (name: string) => string): FicheLoader {
  return (name) =>
    fetch(urlOf(name), { cache: "force-cache" })
      .then((response) => response.json() as Promise<FicheResult>)
      .catch(() => ({ ok: false, error: "VIDAL ne répond pas." }));
}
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

type Loaded = { state: "loading" } | { state: "ok"; fiche: BannerFiche & { otherDose?: boolean } } | { state: "error"; error: string };

const INK = "#0F2B26";
const GREEN = "#0E8A7B";
const MUTED = "#5B6B66";

export function FicheIsland({ name, width, onBack }: { name: string; width: number; onBack: () => void }) {
  const source = useContext(FicheSource);
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  useEffect(() => {
    if (!source) return;
    let live = true;
    void source(name).then((data) => {
      if (live) setLoaded(data.ok && data.fiche ? { state: "ok", fiche: data.fiche } : { state: "error", error: data.error ?? "Fiche indisponible." });
    });
    return () => {
      live = false;
    };
  }, [name, source]);
  const fiche = loaded.state === "ok" ? loaded.fiche : null;
  // L'essentiel, résumé et mis en forme (fondateur, 6 déc. 2026 : « trop d'infos, une ligne blanche tout le long ; résume, mets du
  // gras où il faut ») ; « Toute la fiche VIDAL » donne les textes entiers et les rubriques restantes.
  const [all, setAll] = useState(false);
  const brief = fiche ? summary(fiche.what ?? fiche.indications[0] ?? null, 1, 150) : null;
  return (
    <IslandShell width={width} tone="accent" className="crd-light" contentKey={`fiche-${name}`} label={`Fiche VIDAL : ${name}`}>
      <div data-ile-fiche="" className="relative overflow-hidden rounded-[22px] crd-frame bg-[#EFF3F1]">
        <div className="pointer-events-none absolute inset-0 isolate" aria-hidden="true">
          <HelixBackdrop position="contained" framing="app" lazy className="[&_canvas]:scale-[1.6]" />
        </div>
        <div className="crd-pad relative p-2">
          <div className="rounded-[18px] bg-white p-2.5 text-left shadow-[0_12px_32px_-18px_rgba(15,43,38,0.55)]" style={{ color: INK }}>
            <div className="flex items-center justify-between">
              <button type="button" onClick={onBack} className="-ml-1 inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-semibold hover:bg-[#F3F7F5]" style={{ color: GREEN }}>
                <ChevronLeft className="size-3.5" aria-hidden="true" /> Retour
              </button>
              <span className="inline-flex items-center gap-1 text-[9.5px] font-bold tracking-[0.12em] uppercase" style={{ color: GREEN }}>
                <Info className="size-3" aria-hidden="true" /> Fiche VIDAL
              </span>
            </div>
            <p className="mt-1 text-[14px] leading-[18px] font-extrabold break-words">{fiche?.name ?? name}</p>
            {fiche && (
              <div className="mt-1 flex flex-wrap gap-1">
                <Chip>{fiche.kindLabel}</Chip>
                {fiche.laboratory && <Chip>{fiche.laboratory}</Chip>}
              </div>
            )}
            {fiche?.otherDose && <p className="mt-1.5 rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold" style={{ background: "#FFF1E0", color: "#B54708" }}>Dosage différent dans VIDAL : mêmes indications, vérifiez la posologie.</p>}
            {loaded.state === "loading" && (
              <p className="mt-2 flex items-center gap-1.5 text-[11.5px]" style={{ color: MUTED }}>
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> Lecture de la fiche VIDAL…
              </p>
            )}
            {loaded.state === "error" && <p className="mt-2 text-[11.5px]" style={{ color: MUTED }}>{loaded.error}</p>}
            {fiche && (
              <div className="mt-2 max-h-[380px] space-y-1.5 overflow-y-auto pr-1 text-[11.5px] leading-[15.5px]">
                {brief && (
                  <p data-ile-fiche-bref="" className="rounded-lg px-2 py-1.5 text-[12px] leading-[16px] font-semibold" style={{ background: "#EAF6F0" }}>
                    <Emph text={brief} />
                  </p>
                )}
                <Block icon={<Target className="size-3.5" />} title="À quoi ça sert">
                  {fiche.indications.length ? <Bullets items={all ? fiche.indications : fiche.indications.slice(0, 2).map((item) => summary(item, 1, 110) ?? item)} /> : null}
                </Block>
                <Block icon={<Pill className="size-3.5" />} title="Comment le prendre">
                  {fiche.howTo ? <Emph text={all ? fiche.howTo : (summary(fiche.howTo, 2, 170) ?? fiche.howTo)} /> : null}
                </Block>
                <Block icon={<Ban className="size-3.5" />} title="Ne pas utiliser si" danger>
                  {fiche.contraindications.length ? <Bullets items={all ? fiche.contraindications : fiche.contraindications.slice(0, 3).map((item) => summary(item, 1, 70) ?? item)} /> : null}
                </Block>
                <Block icon={<Baby className="size-3.5" />} title="Grossesse, allaitement">
                  {fiche.pregnancy ? <Emph text={all ? fiche.pregnancy : (summary(fiche.pregnancy, 1, 130) ?? fiche.pregnancy)} /> : null}
                </Block>
                {all && <Block icon={<TriangleAlert className="size-3.5" />} title="Précautions">{fiche.precautions ? <Emph text={fiche.precautions} /> : null}</Block>}
                {all && <Block icon={<TriangleAlert className="size-3.5" />} title="Effets indésirables">{fiche.sideEffects.length ? <Bullets items={fiche.sideEffects} /> : null}</Block>}
                {all && <Block icon={<FlaskConical className="size-3.5" />} title="Composition">{fiche.composition}</Block>}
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

function Chip({ children }: { children: ReactNode }) {
  return <span className="rounded-full px-1.5 py-px text-[10px] font-semibold" style={{ background: "#F1F4F3", color: MUTED }}>{children}</span>;
}

/** Une rubrique : son icône et son titre, puis le texte ; vide (VIDAL ne la donne pas), elle ne s'affiche pas. */
function Block({ icon, title, children, danger = false }: { icon: ReactNode; title: string; children: ReactNode; danger?: boolean }) {
  if (children === null || children === undefined || children === "") return null;
  const color = danger ? "#B42318" : GREEN;
  return (
    <div className="rounded-lg border px-2 py-1.5" style={{ borderColor: danger ? "#FBD5D0" : "#E3EBE8", background: danger ? "#FFF8F7" : "#FFFFFF" }}>
      <p className="mb-0.5 flex items-center gap-1 text-[9.5px] font-bold tracking-[0.1em] uppercase" style={{ color }}>
        <span aria-hidden="true">{icon}</span>
        {title}
      </p>
      <div className="whitespace-pre-line">{children}</div>
    </div>
  );
}

function Bullets({ items }: { items: string[] }) {
  return (
    <ul className="space-y-0.5">
      {items.map((item) => (
        <li key={item} className="flex gap-1.5">
          <span aria-hidden="true" style={{ color: GREEN }}>•</span>
          <span><Emph text={item} /></span>
        </li>
      ))}
    </ul>
  );
}

/** Les quantités et rythmes en gras (« 1 gélule par jour », « 3 fois par jour », « 7 jours ») : ce que le pharmacien cherche. */
const EMPHASIS = /(\d+(?:[.,]\d+)?\s?(?:à\s?\d+\s?)?(?:gélules?|comprimés?|pulvérisations?|sachets?|fois|mg|ml|g|gouttes?|doses?|jours?|semaines?|heures?|h|ans?|mois)\b(?:\s?par\s?(?:jour|semaine|narine))?|par jour|matin et soir|au coucher|ne pas[^.,;]*|déconseillé[^.,;]*)/gi;

export function Emph({ text }: { text: string }) {
  const parts = text.split(EMPHASIS);
  return (
    <>
      {parts.map((part, index) => (index % 2 === 1 ? <strong key={index} className="font-bold">{part}</strong> : <span key={index}>{part}</span>))}
    </>
  );
}

/** Les `count` premières phrases, bornées : un résumé lisible plutôt que tout le texte. */
export function summary(text: string | null, count: number, max: number): string | null {
  if (!text) return null;
  const clean = text.replace(/\s+/g, " ").trim();
  const parts = clean.match(/[^.!?]+[.!?]+(?:\s|$)|[^.!?]+$/g) ?? [clean];
  const taken = parts.slice(0, count).join("").trim();
  return taken.length > max ? `${taken.slice(0, max - 1).replace(/\s+\S*$/, "")}…` : taken;
}
