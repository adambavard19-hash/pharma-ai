"use client";

import { useEffect, useMemo, useState } from "react";
import { BookOpen, Loader2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import { isForAnimals, marketAudienceOf, marketFormOf, refineMatches, type MarketAudience, type MarketForm } from "@/core/vidal/market-filters";

type MarketHit = { ean: string; name: string; brand: string | null; itemType: string | null; inStock: boolean; known: boolean };

const TYPE_LABELS: Record<string, string> = { VIDAL: "Médicament", DIETETIC: "Complément", PARAPHARMACY: "Parapharmacie", VETERINARY: "Vétérinaire", HOMEOPATHY: "Homéopathie", MEDICAL_DEVICE: "Dispositif médical", ACCESSORY: "Accessoire" };
const SHOWN_MAX = 400;

/**
 * « Tous les produits du marché » (fondateur, 4 déc. 2026 : « quand je tape magnésium, propose-moi tous les magnésiums du
 * marché qui existent grâce à VIDAL, à moi de cocher ou décocher »). On tape un mot, PharmaBoost lit tout le catalogue VIDAL
 * (médicaments conseil, compléments, parapharmacie, vétérinaire), ceux en stock dans une pharmacie cliente d'abord. Rien n'est
 * coché d'avance : on affine (laboratoire, mot, « en stock »), on coche, puis « Ajouter ».
 */
export function VidalMarketPicker({ onAdd, exclude, label, withoutPrescription = true }: { onAdd: (products: { ean: string; name: string; brand: string | null }[]) => void; exclude: string[]; label: string; withoutPrescription?: boolean }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<MarketHit[] | null>(null);
  const [configured, setConfigured] = useState(true);
  const [loading, setLoading] = useState(false);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [lab, setLab] = useState("");
  const [type, setType] = useState("");
  const [narrow, setNarrow] = useState("");
  const [stockOnly, setStockOnly] = useState(false);
  const [form, setForm] = useState<MarketForm | "">("");
  const [audience, setAudience] = useState<MarketAudience | "">("");
  // Les produits pour animaux sont écartés d'office (Donna, 22 déc. 2026 : Equisport, pour chevaux, proposé avec un
  // antidiarrhéique) : on ne les voit que pour une association vétérinaire, en le demandant.
  const [animals, setAnimals] = useState(false);
  const excluded = useMemo(() => new Set(exclude), [exclude]);

  useEffect(() => {
    const asked = query.trim();
    if (asked.length < 3) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setLoading(true);
      fetch(`/api/admin/conseils/vidal-marche?q=${encodeURIComponent(asked)}${withoutPrescription ? "&sansOrdonnance=1" : ""}`, { signal: controller.signal })
        .then((response) => (response.ok ? response.json() : { configured: true, results: [] }))
        .then((data: { configured: boolean; results: MarketHit[] }) => {
          setConfigured(data.configured);
          setResults(data.results ?? []);
          setChecked(new Set());
          setLab("");
          setType("");
          setNarrow("");
          setForm("");
          setAudience("");
        })
        .catch(() => undefined)
        .finally(() => setLoading(false));
    }, 500);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, withoutPrescription]);

  const available = useMemo(() => (query.trim().length >= 3 && results ? results.filter((item) => !excluded.has(item.ean)) : []), [results, excluded, query]);
  const labs = useMemo(() => [...new Set(available.map((item) => item.brand).filter((brand): brand is string => Boolean(brand)))].sort((a, b) => a.localeCompare(b, "fr")), [available]);
  const types = useMemo(() => [...new Set(available.map((item) => item.itemType).filter((value): value is string => Boolean(value)))], [available]);
  const animalCount = useMemo(() => available.filter(isForAnimals).length, [available]);
  const filtered = available.filter(
    (item) =>
      (animals || !isForAnimals(item)) &&
      (!lab || item.brand === lab) &&
      (!type || item.itemType === type) &&
      (!stockOnly || item.inStock) &&
      (!form || marketFormOf(item.name) === form) &&
      (!audience || marketAudienceOf(item.name) === audience) &&
      refineMatches(`${item.name} ${item.brand ?? ""}`, narrow),
  );
  const chosen = available.filter((item) => checked.has(item.ean));
  const allFilteredChecked = filtered.length > 0 && filtered.every((item) => checked.has(item.ean));
  const toggle = (ean: string) => setChecked((set) => { const next = new Set(set); if (next.has(ean)) next.delete(ean); else next.add(ean); return next; });

  return (
    <div className="space-y-2 rounded-xl border border-dashed border-sky-300 bg-sky-50/50 p-3 dark:border-sky-800 dark:bg-sky-950/20">
      <p className="flex items-center gap-1.5 text-[13px] font-semibold text-text-primary">
        <BookOpen className="size-4 text-sky-700" aria-hidden="true" /> {label}
      </p>
      <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="« magnésium », « Pranarôm », « antiparasitaire chien »…" aria-label={label} />
      {loading && (
        <p className="flex items-center gap-1.5 text-[12.5px] text-text-tertiary">
          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> Lecture de tout le catalogue VIDAL…
        </p>
      )}
      {!configured && <p className="text-[12.5px] text-warning-700">VIDAL n&apos;est pas branché sur ce serveur : utilisez la recherche dans les stocks ci-dessous.</p>}
      {!loading && configured && query.trim().length >= 3 && results && available.length === 0 && <p className="text-[12.5px] text-text-tertiary">Aucun produit commercialisé pour « {query.trim()} » dans VIDAL.</p>}
      {available.length > 0 && (
        <div className="space-y-2 rounded-lg border border-border-subtle bg-surface-card p-2.5">
          <p className="text-[12.5px] text-text-secondary">
            <strong className="text-text-primary">{filtered.length} produit{filtered.length > 1 ? "s" : ""}</strong>{filtered.length !== available.length ? ` sur ${available.length}` : " sur le marché"} · {filtered.filter((item) => item.inStock).length} en stock dans au moins une pharmacie
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <Select aria-label="Laboratoire" value={lab} onChange={(event) => setLab(event.target.value)}>
              <option value="">Tous les laboratoires ({labs.length})</option>
              {labs.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </Select>
            {types.length > 1 ? (
              <Select aria-label="Type de produit" value={type} onChange={(event) => setType(event.target.value)}>
                <option value="">Tous les types</option>
                {types.map((item) => (
                  <option key={item} value={item}>
                    {TYPE_LABELS[item] ?? item}
                  </option>
                ))}
              </Select>
            ) : (
              <span />
            )}
            <Select aria-label="Forme" value={form} onChange={(event) => setForm(event.target.value as MarketForm | "")}>
              <option value="">Toutes les formes</option>
              <option value="ORAL">À avaler (comprimé, gélule, effervescent, gomme, buvable…)</option>
              <option value="EXTERNAL">Sur la peau, les cheveux (sérum, crème…)</option>
              <option value="UNKNOWN">Forme non écrite</option>
            </Select>
            <Select aria-label="Pour qui" value={audience} onChange={(event) => setAudience(event.target.value as MarketAudience | "")}>
              <option value="">Adultes et enfants</option>
              <option value="ADULT">Adultes seulement</option>
              <option value="CHILD">Enfants seulement</option>
            </Select>
            <Input value={narrow} onChange={(event) => setNarrow(event.target.value)} placeholder="Affiner : 500 mg, 1000 mg · bisglycinate · -sérum" aria-label="Affiner la liste" title="Mots à trouver ; virgule = « ou » (500 mg, 1000 mg) ; tiret devant un mot pour l'écarter (-sérum)" />
            <label className="flex items-center gap-2 text-[12.5px] text-text-secondary">
              <input type="checkbox" checked={stockOnly} onChange={(event) => setStockOnly(event.target.checked)} className="size-4 accent-brand-600" /> En stock dans une pharmacie seulement
            </label>
            {animalCount > 0 && (
              <label className="flex items-center gap-2 text-[12.5px] text-text-secondary">
                <input type="checkbox" checked={animals} onChange={(event) => setAnimals(event.target.checked)} className="size-4 accent-brand-600" /> Montrer aussi les {animalCount} produit{animalCount > 1 ? "s" : ""} pour animaux
              </label>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              className="text-[12px] font-medium text-brand-700 hover:underline"
              onClick={() => setChecked((set) => (allFilteredChecked ? new Set([...set].filter((ean) => !filtered.some((item) => item.ean === ean))) : new Set([...set, ...filtered.map((item) => item.ean)])))}
            >
              {allFilteredChecked ? `Tout décocher (${filtered.length})` : `Tout cocher (${filtered.length})`}
            </button>
            <Button
              size="sm"
              disabled={chosen.length === 0}
              leadingIcon={<Plus className="size-3.5" />}
              onClick={() => {
                onAdd(chosen.map(({ ean, name, brand }) => ({ ean, name, brand })));
                setChecked(new Set());
              }}
            >
              Ajouter {chosen.length}
            </Button>
          </div>
          <ul className="max-h-72 space-y-0.5 overflow-y-auto pr-1">
            {filtered.slice(0, SHOWN_MAX).map((item) => {
              const on = checked.has(item.ean);
              return (
                <li key={item.ean}>
                  <label className={cn("flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-[13px]", on ? "bg-brand-50/70 text-text-primary" : "text-text-secondary")}>
                    <input type="checkbox" checked={on} onChange={() => toggle(item.ean)} className="size-4 accent-brand-600" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{item.name}</span>
                      <span className="block truncate text-[11.5px] text-text-tertiary">{[item.brand, TYPE_LABELS[item.itemType ?? ""] ?? null, item.ean].filter(Boolean).join(" · ")}</span>
                    </span>
                    {item.inStock ? <span className="shrink-0 rounded-full bg-emerald-50 px-1.5 text-[11px] font-medium text-emerald-700">en stock</span> : item.known ? <span className="shrink-0 text-[11px] text-text-tertiary">connu</span> : null}
                  </label>
                </li>
              );
            })}
          </ul>
          {filtered.length > SHOWN_MAX && <p className="text-[12px] text-text-tertiary">{SHOWN_MAX} affichés sur {filtered.length} : affinez par laboratoire ou par mot. « Tout cocher » prend les {filtered.length}.</p>}
          <p className="text-[11.5px] text-text-tertiary">Source : VIDAL. Chaque pharmacie ne propose que les produits qu&apos;elle a en stock.</p>
        </div>
      )}
    </div>
  );
}
