"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BookOpen, Check, FlaskConical, Layers, Pencil, Plus, Trash2, X } from "lucide-react";
import { addCentralRuleAction, decideCentralRuleAction, editRoutineAction } from "@/server/actions/admin-central-advice";
import type { RoutineEdit, RoutineView } from "@/server/services/central-advice";
import { PRODUCT_CATEGORIES, PRODUCT_CATEGORY_LABELS } from "@/config/catalog";
import type { ProductCategoryCode } from "@/core/ai/types";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Alert } from "@/components/ui/feedback";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { ChosenList, SearchField, medicineTitle, splitAtcCodes } from "../advice-control";

type Medicine = { id: string; name: string; substances: string[]; marketed: boolean; atcCode: string | null; family: string | null };
type KnownProduct = { ean: string; name: string; brand: string | null; category: string; tags: string[] };
type Step = { label: string; product: KnownProduct | null; brand: string; tags: string[]; category: string; source: "stock" | "vidal" };
const emptyStep = (): Step => ({ label: "", product: null, brand: "", tags: [], category: "", source: "stock" });

const THEME_SUGGESTIONS = ["Acné", "Allergie", "Peau sèche", "Peau atopique", "Solaire", "Cheveux", "Bouche et dents", "Yeux", "Digestion", "Douleur", "Sommeil", "Immunité"];
/** Les bornes de ROUTINE_LIMITS (core/ai/central-advice), recopiées pour ne pas charger les règles dans la page. */
const MAX_STEPS = 8;
const STEP_LABEL_MAX = 40;
const STEP_SUGGESTIONS = ["Nettoyer", "Hydrater", "Apaiser", "Réparer", "Traiter les boutons", "Protéger", "Yeux", "Nez", "Complément"];

/** La gamme d'un produit : sa marque, ou à défaut le premier mot de son nom (« CERAVE GEL MOUSSANT » → « CERAVE »). */
const brandOf = (product: KnownProduct) => product.brand?.trim() || product.name.split(/\s+/)[0] || "";

export function RoutinesBoard({ routines, types }: { routines: RoutineView[]; /** Les types de produit que les règles connaissent. */ types: string[] }) {
  const [view, setView] = useState<"theme" | "medicine" | "laboratory">("theme");
  const [creating, setCreating] = useState<false | "routine" | "laboratory">(false);
  const [editing, setEditing] = useState<RoutineView | null>(null);
  const groups = useMemo(() => {
    const map = new Map<string, RoutineView[]>();
    for (const routine of routines) {
      const keys = view === "laboratory" ? [routine.laboratory ? `Laboratoire ${routine.laboratory}` : "Toutes gammes"] : view === "theme" ? [routine.theme] : routine.medicines.length > 0 ? routine.medicines.map(medicineTitle) : routine.atcCodes.map((atc) => (atc.family ? `${atc.code} · ${atc.family}` : atc.code));
      for (const key of keys.length ? keys : ["Sans médicament"]) map.set(key, [...(map.get(key) ?? []), routine]);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0], "fr"));
  }, [routines, view]);

  const themes = [...new Set([...routines.map((routine) => routine.theme).filter((theme) => theme !== "Routines PharmaBoost" && theme !== "Sans thème"), ...THEME_SUGGESTIONS])];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div role="tablist" aria-label="Classer les routines" className="inline-flex rounded-lg bg-surface-sunken p-1 text-[13px] font-medium">
          {([["theme", "Par thème"], ["medicine", "Par médicament"], ["laboratory", "Par laboratoire"]] as const).map(([key, label]) => (
            <button key={key} type="button" role="tab" aria-selected={view === key} onClick={() => setView(key)} className={view === key ? "rounded-md bg-surface-card px-3 py-1.5 text-text-primary shadow-sm" : "rounded-md px-3 py-1.5 text-text-secondary hover:text-text-primary"}>
              {label}
            </button>
          ))}
        </div>
        <span className="text-[13px] text-text-tertiary">{routines.length} routine{routines.length > 1 ? "s" : ""}</span>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setCreating("laboratory")} leadingIcon={<FlaskConical className="size-4" />}>
            Routine d&apos;un laboratoire
          </Button>
          <Button onClick={() => setCreating("routine")} leadingIcon={<Plus className="size-4" />}>
            Nouvelle routine
          </Button>
        </div>
      </div>

      {groups.length === 0 && <p className="text-sm text-text-secondary">Aucune routine pour l&apos;instant.</p>}
      {groups.map(([group, list]) => (
        <section key={group} className="space-y-2">
          <h2 className="text-[13px] font-bold tracking-[0.08em] text-text-secondary uppercase">{group}</h2>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {list.map((routine) => (
              <RoutineCard key={`${group}-${routine.ruleKey}`} routine={routine} onEdit={() => setEditing(routine)} />
            ))}
          </div>
        </section>
      ))}

      <Modal
        open={Boolean(creating)}
        onClose={() => setCreating(false)}
        title={creating === "laboratory" ? "Routine d'un laboratoire" : "Nouvelle routine"}
        description={creating === "laboratory" ? "Toutes les étapes avec les produits d'un seul laboratoire (NHCO, Pranarôm…) : pour un challenge, ou pour faire tourner son stock. Une pharmacie qui n'a pas le produit du laboratoire ne montre pas l'étape." : "Elle part au comptoir de toutes les pharmacies qui ont les produits en stock, une fois validée."}
        size="lg"
      >
        {creating && <RoutineForm types={types} themes={themes} laboratoryMode={creating === "laboratory"} onDone={() => setCreating(false)} />}
      </Modal>
      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing ? `Modifier « ${editing.title} »` : "Modifier"} description={editing?.origin === "PharmaBoost" ? "Routine écrite par PharmaBoost : votre version la remplace (l'originale est retirée). Elle repasse « à valider »." : "Vos changements repassent « à valider » : la routine revient au comptoir dès que vous la validez."} size="lg">
        {editing && <RoutineForm types={types} themes={themes} laboratoryMode={Boolean(editing.laboratory)} initial={{ ruleKey: editing.ruleKey, ...editing.edit }} onDone={() => setEditing(null)} />}
      </Modal>
    </div>
  );
}

function RoutineCard({ routine, onEdit }: { routine: RoutineView; onEdit: () => void }) {
  const router = useRouter();
  const { push } = useToast();
  const [pending, start] = useTransition();
  const validate = () =>
    start(async () => {
      const result = await decideCentralRuleAction({ ruleKey: routine.ruleKey, decision: "VALIDATE" });
      push({ tone: result.ok ? "success" : "error", title: result.ok ? `« ${routine.title} » validée : elle passe au comptoir.` : result.error });
      if (result.ok) router.refresh();
    });
  const remove = () =>
    start(async () => {
      const result = await decideCentralRuleAction({ ruleKey: routine.ruleKey, decision: "REMOVE" });
      push({ tone: result.ok ? "success" : "error", title: result.ok ? `« ${routine.title} » retirée de toutes les pharmacies.` : result.error });
      if (result.ok) router.refresh();
    });
  const triggers = routine.medicines.length > 0 ? routine.medicines.map(medicineTitle) : routine.atcCodes.map((atc) => (atc.family ? `${atc.code} (${atc.family})` : atc.code));
  return (
    <Card>
      <CardContent className="space-y-2.5 py-3">
        <div className="flex items-start gap-2">
          <span className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-[#E4DDFF] text-[#3B2A86]">
            <Layers className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-semibold text-text-primary">{routine.title}</p>
            <p className="line-clamp-2 text-[12px] text-text-tertiary">Pour {triggers.join(", ") || "—"}</p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <Badge tone={routine.origin === "PharmaBoost" ? "neutral" : "success"}>{routine.origin === "PharmaBoost" ? "PharmaBoost" : "Vous"}</Badge>
            {routine.status === "ACTIVE" && <Badge tone="warning">À valider</Badge>}
            {routine.status === "VALIDATED" && <Badge tone="success">Au comptoir</Badge>}
          </div>
        </div>
        {routine.laboratory && (
          <p className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[12px] font-medium text-sky-800">
            <FlaskConical className="size-3.5" aria-hidden="true" /> 100 % {routine.laboratory}
          </p>
        )}
        <ol className="space-y-1">
          {routine.steps.map((step, index) => (
            <li key={`${step.label}-${index}`} className="flex items-baseline gap-2 text-[12.5px]">
              <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-[#6B55D6] text-[10.5px] font-bold text-white">{index + 1}</span>
              <span className="font-semibold text-text-primary">{step.label}</span>
              <span className="min-w-0 truncate text-text-secondary">{step.productName ? `· ${step.productName}` : step.brand ? `· ${step.brand}` : `· ${step.tags.slice(0, 2).join(", ")}`}</span>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap justify-end gap-1.5">
          {routine.status === "ACTIVE" && (
            <Button size="sm" disabled={pending} onClick={validate} leadingIcon={<Check className="size-3.5" />}>
              Valider
            </Button>
          )}
          <Button variant="outline" size="sm" disabled={pending} onClick={onEdit} leadingIcon={<Pencil className="size-3.5" />}>
            Modifier
          </Button>
          <Button variant="ghost" size="sm" disabled={pending} onClick={remove} leadingIcon={<Trash2 className="size-3.5" />}>
            Retirer
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

type VidalProduct = { ean: string; name: string; brand: string | null; itemType: string | null; inStock: boolean; known: boolean };

/**
 * Créer ou modifier une routine (fondateur, 4 déc. 2026 : « je veux vraiment avoir la main dessus » ; « des routines par
 * laboratoire, qu'avec des produits NHCO »). Chaque étape prend un produit de référence dans les stocks des pharmacies ou dans
 * tout VIDAL. `laboratoryMode` : routine d'un seul laboratoire, chaque pharmacie ne prend que ses produits.
 */
function RoutineForm({ themes, types, onDone, laboratoryMode = false, initial }: { themes: string[]; types: string[]; onDone: () => void; laboratoryMode?: boolean; initial?: RoutineEdit & { ruleKey: string } }) {
  const router = useRouter();
  const { push } = useToast();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [theme, setTheme] = useState(initial?.theme ?? "");
  const [laboratory, setLaboratory] = useState(initial?.laboratory ?? "");
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [keptMedicines, setKeptMedicines] = useState<string[]>(initial?.medicines ?? []);
  const [atcInput, setAtcInput] = useState("");
  const [atcCodes, setAtcCodes] = useState<string[]>(initial?.atcPrefixes ?? []);
  const [steps, setSteps] = useState<Step[]>(() =>
    initial
      ? initial.steps.map((step) => ({
          label: step.label,
          product: step.ean ? { ean: step.ean, name: step.productName ?? step.ean, brand: step.brand, category: step.category, tags: step.tags } : null,
          brand: step.brand ?? "",
          tags: step.tags,
          category: step.category,
          source: "stock" as const,
        }))
      : Array.from({ length: 3 }, emptyStep),
  );
  const [reason, setReason] = useState(initial?.shortReason ?? (laboratoryMode ? "Pendant le traitement ({drug}), une routine complète aide à mieux le vivre." : "Pendant le traitement ({drug}), la peau a besoin d'une routine adaptée."));
  const [script, setScript] = useState(initial?.counterScript ?? "« Pendant votre traitement ({drug}), je vous conseille une routine complète : {product} pour cette étape. »");
  const lab = laboratory.trim();

  const addAtc = () => {
    const codes = splitAtcCodes(atcInput);
    if (codes.length === 0) return;
    setAtcCodes((list) => [...new Set([...list, ...codes])]);
    setAtcInput("");
  };
  const setStep = (index: number, patch: Partial<Step>) => setSteps((list) => list.map((step, at) => (at === index ? { ...step, ...patch } : step)));

  const submit = () => {
    setError(null);
    if (laboratoryMode && lab.length < 2) {
      setError("Écrivez le laboratoire de la routine (NHCO, Pranarôm…).");
      return;
    }
    // Un médicament choisi déclenche par son code ATC officiel ; un code tapé sans « Ajouter » compte aussi.
    const atcPrefixes = [...new Set([...medicines.map((medicine) => medicine.atcCode).filter((code): code is string => Boolean(code)), ...atcCodes, ...splitAtcCodes(atcInput)])];
    const missingAtc = medicines.filter((medicine) => !medicine.atcCode).map((medicine) => medicineTitle(medicine.name));
    if (missingAtc.length > 0) {
      setError(`Famille officielle inconnue pour ${missingAtc.join(", ")} : ajoutez son code ATC à la main.`);
      return;
    }
    const definition = {
      title,
      kind: "TOLERANCE",
      theme,
      medicines: [...keptMedicines, ...medicines.map((medicine) => medicine.name)],
      atcPrefixes,
      therapeuticClasses: [],
      shortReason: reason,
      counterScript: script,
      safetyNotes: [],
      laboratory: laboratoryMode ? lab : null,
      routine: {
        steps: steps.map((step) => ({ label: step.label, category: step.category || step.product?.category || "", tags: step.tags, brand: (laboratoryMode ? lab : step.brand.trim()) || null, ean: step.product?.ean ?? null, productName: step.product?.name ?? null })),
      },
    };
    start(async () => {
      const result = initial ? await editRoutineAction({ ruleKey: initial.ruleKey, definition }) : await addCentralRuleAction(definition);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      push({ tone: "success", title: initial ? `« ${title} » est modifiée. Validez-la pour qu'elle revienne au comptoir.` : `« ${title} » est ajoutée. Elle passera au comptoir dès que vous l'aurez validée.` });
      router.refresh();
      onDone();
    });
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Nom de la routine" htmlFor="routine-title">
          <Input id="routine-title" value={title} maxLength={80} onChange={(event) => setTitle(event.target.value)} placeholder={laboratoryMode ? "Routine NHCO immunité" : "Routine acné sous isotrétinoïne"} />
        </Field>
        <Field label="Thème" htmlFor="routine-theme" hint="Pour ranger vos routines.">
          <Input id="routine-theme" list="routine-themes" value={theme} maxLength={40} onChange={(event) => setTheme(event.target.value)} placeholder="Acné" />
          <datalist id="routine-themes">
            {themes.map((item) => (
              <option key={item} value={item} />
            ))}
          </datalist>
        </Field>
      </div>

      {laboratoryMode && (
        <Field label="Laboratoire" htmlFor="routine-lab" hint="Chaque étape ne prend que des produits de ce laboratoire, dans le stock de la pharmacie. Écrivez-le comme sur les boîtes.">
          <Input id="routine-lab" value={laboratory} maxLength={60} onChange={(event) => setLaboratory(event.target.value)} placeholder="NHCO" leadingIcon={<FlaskConical className="size-4" />} />
        </Field>
      )}

      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <SearchField<Medicine>
            label="Quand un de ces médicaments est dans la vente"
            endpoint="/api/admin/conseils/medicaments"
            minLength={3}
            placeholder="Curacné, cétirizine… (3 lettres au moins)"
            value={null}
            onChange={(item) => item && setMedicines((list) => (list.some((known) => known.id === item.id) ? list : [...list, item]))}
            onPickAll={(items) => setMedicines((list) => [...list, ...items.filter((item) => !list.some((known) => known.id === item.id))])}
            keyOf={(item) => item.id}
            title={(item) => medicineTitle(item.name)}
            subtitle={(item) => [item.atcCode, item.substances.join(", ")].filter(Boolean).join(" · ") || "—"}
            flag={(item) => (item.marketed ? null : "Non commercialisé")}
          />
          <ChosenList
            items={[
              ...keptMedicines.map((name) => ({ key: `kept:${name}`, title: medicineTitle(name), subtitle: "déjà dans la routine" })),
              ...medicines.map((item) => ({ key: item.id, title: medicineTitle(item.name), subtitle: item.atcCode ? `${item.atcCode}${item.family ? ` · ${item.family}` : ""}` : "Famille officielle inconnue" })),
            ]}
            onRemove={(key) => (key.startsWith("kept:") ? setKeptMedicines((list) => list.filter((name) => `kept:${name}` !== key)) : setMedicines((list) => list.filter((item) => item.id !== key)))}
            label="Médicaments choisis"
          />
        </div>
        <div>
          <Field label="ou des codes ATC (toute une famille)" htmlFor="routine-atc" hint="« R06A » pour tous les antihistaminiques. Entrée pour ajouter. Ce sont eux qui déclenchent la routine.">
            <div className="flex gap-2">
              <Input id="routine-atc" value={atcInput} maxLength={80} onChange={(event) => setAtcInput(event.target.value.toUpperCase())} onKeyDown={(event) => { if (event.key === "Enter" || event.key === ",") { event.preventDefault(); addAtc(); } }} placeholder="D10BA01" />
              <Button variant="outline" onClick={addAtc} disabled={splitAtcCodes(atcInput).length === 0} leadingIcon={<Plus className="size-4" />}>
                Ajouter
              </Button>
            </div>
          </Field>
          <ChosenList items={atcCodes.map((code) => ({ key: code, title: code, subtitle: null }))} onRemove={(key) => setAtcCodes((list) => list.filter((code) => code !== key))} label="Codes ATC choisis" />
        </div>
      </div>

      <div className="space-y-2">
        <p className="text-[13px] font-semibold text-text-primary">Les étapes</p>
        {steps.map((step, index) => (
          <div key={index} className="rounded-xl border border-border-subtle bg-surface-page p-3">
            <div className="flex items-center gap-2">
              <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-[#6B55D6] text-[12px] font-bold text-white">{index + 1}</span>
              <Input aria-label={`Nom de l'étape ${index + 1}`} value={step.label} maxLength={STEP_LABEL_MAX} onChange={(event) => setStep(index, { label: event.target.value })} placeholder="Écrivez l'étape : Laver, Apaiser…" className="max-w-[320px]" />
              {steps.length > 2 && (
                <button type="button" onClick={() => setSteps((list) => list.filter((_, at) => at !== index))} className="ml-auto rounded-md p-1.5 text-text-tertiary hover:bg-surface-sunken hover:text-text-primary" aria-label={`Retirer l'étape ${index + 1}`}>
                  <X className="size-4" />
                </button>
              )}
            </div>
            {/* Le nom de l'étape s'écrit librement (fondateur, 29 oct. 2026 : « laisse-moi la main ») ; quelques idées en un clic tant qu'il est vide. */}
            {!step.label && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5 pl-8 text-[12px]">
                <span className="text-text-tertiary">Idées :</span>
                {STEP_SUGGESTIONS.map((item) => (
                  <button key={item} type="button" onClick={() => setStep(index, { label: item })} className="rounded-full border border-border-subtle bg-surface-card px-2 py-0.5 font-medium text-text-secondary hover:border-brand-300 hover:text-brand-700">
                    {item}
                  </button>
                ))}
              </div>
            )}
            {!step.product && (
              <div role="tablist" aria-label={`Où chercher le produit de l'étape ${index + 1}`} className="mt-2 inline-flex rounded-lg bg-surface-sunken p-0.5 text-[12px] font-medium">
                {([["stock", "Dans les stocks des pharmacies"], ["vidal", "Dans tout VIDAL"]] as const).map(([key, label]) => (
                  <button key={key} type="button" role="tab" aria-selected={step.source === key} onClick={() => setStep(index, { source: key })} className={step.source === key ? "inline-flex items-center gap-1 rounded-md bg-surface-card px-2.5 py-1 text-text-primary shadow-sm" : "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-text-secondary hover:text-text-primary"}>
                    {key === "vidal" && <BookOpen className="size-3.5" aria-hidden="true" />} {label}
                  </button>
                ))}
              </div>
            )}
            <div className={laboratoryMode ? "mt-2" : "mt-2 grid gap-2 md:grid-cols-[1fr_200px]"}>
              {step.source === "vidal" && !step.product ? (
                <SearchField<VidalProduct>
                  label="Produit de référence (VIDAL)"
                  endpoint="/api/admin/conseils/vidal-produits"
                  minLength={3}
                  placeholder={lab ? `${lab}…` : "Magnésium, Pranarôm, Ultra-Levure…"}
                  value={null}
                  onChange={(item) => item && setStep(index, { product: { ean: item.ean, name: item.name, brand: item.brand, category: "", tags: [] }, brand: item.brand ?? "", tags: [], category: "" })}
                  keyOf={(item) => item.ean}
                  title={(item) => item.name}
                  subtitle={(item) => [item.brand, item.inStock ? "en stock dans une pharmacie" : null].filter(Boolean).join(" · ")}
                />
              ) : (
                <SearchField<KnownProduct>
                  label="Produit de référence"
                  endpoint="/api/admin/conseils/produits"
                  minLength={2}
                  placeholder={lab ? `${lab}…` : "CeraVe gel moussant, Eucerin…"}
                  value={step.product}
                  onChange={(item) => setStep(index, { product: item, brand: item ? brandOf(item) : "", tags: item ? item.tags : [], category: item?.category ?? "" })}
                  keyOf={(item) => item.ean}
                  title={(item) => item.name}
                  subtitle={(item) => [item.brand, PRODUCT_CATEGORY_LABELS[item.category as ProductCategoryCode] ?? (item.category || null)].filter(Boolean).join(" · ")}
                />
              )}
              {!laboratoryMode && (
                <Field label="Gamme" htmlFor={`routine-brand-${index}`}>
                  <Input id={`routine-brand-${index}`} value={step.brand} maxLength={60} onChange={(event) => setStep(index, { brand: event.target.value })} placeholder="CeraVe" />
                </Field>
              )}
            </div>
            {(step.product || step.tags.length > 0 || step.category) && (
              // Le type de produit (ce que PharmaBoost cherche dans chaque stock) : celui du produit choisi, modifiable ; un
              // produit pas encore rangé (ou pris dans VIDAL) n'en a pas, on le choisit dans la liste. Une étape sans produit
              // de référence (routine PharmaBoost) garde son type : c'est lui qui trouve le produit dans chaque stock.
              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[12px]">
                <span className="text-text-tertiary">Rayon :</span>
                <Select aria-label={`Rayon de l'étape ${index + 1}`} value={step.category} onChange={(event) => setStep(index, { category: event.target.value })} className="h-7 w-auto py-0 text-[12px]">
                  <option value="">Choisir…</option>
                  {PRODUCT_CATEGORIES.map((code) => (
                    <option key={code} value={code}>{PRODUCT_CATEGORY_LABELS[code]}</option>
                  ))}
                </Select>
                <span className="ml-2 text-text-tertiary">Type de produit :</span>
                {step.tags.map((tag) => (
                  <button key={tag} type="button" onClick={() => setStep(index, { tags: step.tags.filter((known) => known !== tag) })} className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2 py-0.5 font-medium text-brand-700" aria-label={`Retirer le type ${tag}`}>
                    {tag} <X className="size-3" aria-hidden="true" />
                  </button>
                ))}
                <select
                  aria-label={`Ajouter un type de produit à l'étape ${index + 1}`}
                  value=""
                  onChange={(event) => event.target.value && setStep(index, { tags: [...new Set([...step.tags, event.target.value])].slice(0, 6) })}
                  className="h-7 rounded-md border border-border-subtle bg-surface-card px-2 text-[12px]"
                >
                  <option value="">{step.tags.length === 0 ? "Choisir le type…" : "+ un type"}</option>
                  {types.filter((type) => !step.tags.includes(type)).map((type) => (
                    <option key={type} value={type}>{type}</option>
                  ))}
                </select>
              </div>
            )}
          </div>
        ))}
        {steps.length < MAX_STEPS && (
          <Button variant="outline" size="sm" onClick={() => setSteps((list) => [...list, emptyStep()])} leadingIcon={<Plus className="size-3.5" />}>
            Ajouter une étape
          </Button>
        )}
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Pourquoi (une ligne)" htmlFor="routine-reason" hint="{drug} = le médicament de la vente.">
          <Textarea id="routine-reason" value={reason} maxLength={160} onChange={(event) => setReason(event.target.value)} />
        </Field>
        <Field label="Ce que dit le pharmacien" htmlFor="routine-script" hint="{product} = le produit de l'étape.">
          <Textarea id="routine-script" value={script} maxLength={420} onChange={(event) => setScript(event.target.value)} />
        </Field>
      </div>

      <Alert tone="info" title="Comment chaque pharmacie choisit ses produits">
        {laboratoryMode
          ? "Pour chaque étape, PharmaBoost ne prend que des produits du laboratoire, du même type, dans le stock de la pharmacie : le produit choisi ici d'abord, puis la date courte, le challenge et la meilleure marge. Une étape sans produit du laboratoire en stock n'apparaît pas."
          : "Pour chaque étape, PharmaBoost prend un produit du même type dans le stock de la pharmacie : d'abord une gamme prioritaire du titulaire, puis le produit et la gamme choisis ici, puis la date courte, le challenge et la meilleure marge. Une étape sans produit en stock n'apparaît pas."}
      </Alert>
      {error && (
        <p role="alert" className="text-[13px] text-danger-600">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onDone} disabled={pending}>
          Annuler
        </Button>
        <Button onClick={submit} loading={pending} leadingIcon={initial ? <Check className="size-4" /> : <Plus className="size-4" />}>
          {initial ? "Enregistrer" : "Ajouter"}
        </Button>
      </div>
    </div>
  );
}
