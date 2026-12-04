"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Pencil, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { moduleOperationAction } from "@/server/actions/advice-modules";
import type { ModuleDefinition } from "@/core/ai/advice-modules";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";

const GAMME_IDEAS: Record<string, string[]> = {
  AROMATHERAPIE: ["Pranarôm", "Puressentiel", "Florame", "Phytosun Arôms", "Ladrôme"],
  PHYTOTHERAPIE: ["Arkopharma", "Prescription Nature", "Naturactive", "Superdiet", "Pileje"],
  MEDICAMENT_CONSEIL: ["Biogaran Conseil", "Arrow Conseil", "Mylan Conseil"],
};

/**
 * Le catalogue des modules (fondateur, 4 déc. 2026) : « donne-moi la possibilité de créer d'autres modules, pas en ligne tant
 * que je ne les ai pas validés un par un, et d'y insérer les laboratoires et les gammes ». Un produit d'une gamme du module
 * compte dans le module, chez les pharmacies qui l'ont choisi.
 */
export function ModuleCatalogue({ modules, counts }: { modules: ModuleDefinition[]; /** Combien de pharmacies ont choisi chaque module. */ counts: Record<string, number> }) {
  const [editing, setEditing] = useState<ModuleDefinition | "new" | null>(null);
  return (
    <section className="mb-6 space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[17px] font-semibold text-text-primary">Les modules</h2>
          <p className="mt-0.5 max-w-3xl text-[13px] leading-5 text-text-secondary">Un module créé reste en <strong>brouillon</strong> : aucune pharmacie ne le voit tant que vous ne l&apos;avez pas validé. Ajoutez à chaque module ses laboratoires et ses gammes : leurs produits comptent dans le module.</p>
        </div>
        <Button onClick={() => setEditing("new")} leadingIcon={<Plus className="size-4" />}>
          Créer un module
        </Button>
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {modules.map((item) => (
          <ModuleCard key={item.code} module={item} pharmacies={counts[item.code] ?? 0} onEdit={() => setEditing(item)} />
        ))}
      </div>
      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing === "new" ? "Créer un module" : editing ? `Modifier « ${editing.label} »` : ""} description={editing === "new" ? "Il naît en brouillon : validez-le quand il est prêt." : editing && editing.builtIn ? "Module PharmaBoost : complétez ses laboratoires et ses gammes." : undefined} size="lg">
        {editing && <ModuleForm module={editing === "new" ? null : editing} onDone={() => setEditing(null)} />}
      </Modal>
    </section>
  );
}

function ModuleCard({ module, pharmacies, onEdit }: { module: ModuleDefinition; pharmacies: number; onEdit: () => void }) {
  const router = useRouter();
  const { push } = useToast();
  const [pending, start] = useTransition();
  const run = (kind: "VALIDATE" | "UNVALIDATE" | "DELETE") =>
    start(async () => {
      if (kind === "DELETE" && !window.confirm(`Supprimer le module « ${module.label} » ?`)) return;
      const result = await moduleOperationAction({ kind, code: module.code });
      push({ tone: result.ok ? "success" : "error", title: result.ok ? (result.message ?? "Enregistré") : result.error });
      if (result.ok) router.refresh();
    });
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-border-subtle bg-surface-card p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[15px] font-semibold text-text-primary">{module.label}</p>
        {module.status === "VALIDATED" ? <Badge tone="success">En ligne</Badge> : <Badge tone="warning">Brouillon</Badge>}
      </div>
      {module.description && <p className="text-[13px] leading-5 text-text-secondary">{module.description}</p>}
      <div className="flex flex-wrap gap-1">
        {module.gammes.length === 0 ? (
          <span className="text-[12px] text-text-tertiary">Aucune gamme ajoutée{module.builtIn ? " (reconnaissance automatique seulement)" : ""}.</span>
        ) : (
          module.gammes.map((gamme) => (
            <span key={gamme} className="rounded-full bg-surface-sunken px-2 py-0.5 text-[12px] font-medium text-text-secondary">
              {gamme}
            </span>
          ))
        )}
      </div>
      <p className="text-[12px] text-text-tertiary tabular-nums">{pharmacies} pharmacie(s) l&apos;ont choisi{module.builtIn ? " · module PharmaBoost" : ""}</p>
      <div className="mt-auto flex flex-wrap justify-end gap-1.5 pt-1">
        {!module.builtIn && module.status === "DRAFT" && (
          <Button size="sm" disabled={pending} onClick={() => run("VALIDATE")} leadingIcon={<Check className="size-3.5" />}>
            Valider
          </Button>
        )}
        <Button size="sm" variant="outline" disabled={pending} onClick={onEdit} leadingIcon={<Pencil className="size-3.5" />}>
          {module.builtIn ? "Gammes" : "Modifier"}
        </Button>
        {!module.builtIn && module.status === "VALIDATED" && (
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => run("UNVALIDATE")} leadingIcon={<RotateCcw className="size-3.5" />}>
            Brouillon
          </Button>
        )}
        {!module.builtIn && (
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => run("DELETE")} leadingIcon={<Trash2 className="size-3.5" />}>
            Supprimer
          </Button>
        )}
      </div>
    </div>
  );
}

function ModuleForm({ module, onDone }: { module: ModuleDefinition | null; onDone: () => void }) {
  const router = useRouter();
  const { push } = useToast();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [label, setLabel] = useState(module?.label ?? "");
  const [description, setDescription] = useState(module?.description ?? "");
  const [gammes, setGammes] = useState<string[]>(module?.gammes ?? []);
  const [input, setInput] = useState("");
  const builtIn = module?.builtIn ?? false;
  const add = (names: string[]) => {
    const clean = names.map((name) => name.trim()).filter((name) => name.length >= 2);
    setGammes((list) => [...list, ...clean.filter((name) => !list.some((known) => known.toLowerCase() === name.toLowerCase()))].slice(0, 60));
  };
  const submit = () => {
    setError(null);
    const pendingGammes = input.split(/[,;\n]/).map((name) => name.trim()).filter((name) => name.length >= 2);
    const draft = { label, description, gammes: [...gammes, ...pendingGammes.filter((name) => !gammes.some((known) => known.toLowerCase() === name.toLowerCase()))] };
    start(async () => {
      const result = module ? await moduleOperationAction({ kind: "UPDATE", code: module.code, draft }) : await moduleOperationAction({ kind: "CREATE", draft });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      push({ tone: "success", title: result.message ?? "Enregistré" });
      router.refresh();
      onDone();
    });
  };
  const ideas = (module ? GAMME_IDEAS[module.code] : undefined)?.filter((idea) => !gammes.some((known) => known.toLowerCase() === idea.toLowerCase())) ?? [];
  return (
    <div className="space-y-4">
      {!builtIn && (
        <>
          <Field label="Nom du module" htmlFor="module-label">
            <Input id="module-label" value={label} maxLength={60} onChange={(event) => setLabel(event.target.value)} placeholder="Homéopathie, Micronutrition, Bébé…" />
          </Field>
          <Field label="En une phrase (ce que voit le titulaire)" htmlFor="module-description">
            <Textarea id="module-description" value={description} maxLength={240} onChange={(event) => setDescription(event.target.value)} placeholder="Granules et complexes homéopathiques." />
          </Field>
        </>
      )}
      <Field label="Laboratoires et gammes du module" htmlFor="module-gammes" hint="Écrivez-les comme sur les boîtes. Entrée ou virgule pour ajouter. Un produit de ces gammes compte dans le module.">
        <div className="flex gap-2">
          <Input
            id="module-gammes"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === ",") {
                event.preventDefault();
                add(input.split(/[,;]/));
                setInput("");
              }
            }}
            placeholder="Pranarôm, Puressentiel…"
          />
          <Button
            variant="outline"
            onClick={() => {
              add(input.split(/[,;]/));
              setInput("");
            }}
            disabled={input.trim().length < 2}
            leadingIcon={<Plus className="size-4" />}
          >
            Ajouter
          </Button>
        </div>
      </Field>
      {ideas.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
          <span className="text-text-tertiary">Idées :</span>
          {ideas.map((idea) => (
            <button key={idea} type="button" onClick={() => add([idea])} className="rounded-full border border-border-subtle bg-surface-card px-2 py-0.5 font-medium text-text-secondary hover:border-brand-300 hover:text-brand-700">
              + {idea}
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-1.5">
        {gammes.map((gamme) => (
          <button key={gamme} type="button" onClick={() => setGammes((list) => list.filter((known) => known !== gamme))} className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-1 text-[12.5px] font-medium text-brand-800" aria-label={`Retirer ${gamme}`}>
            {gamme} <X className="size-3" aria-hidden="true" />
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-[13px] text-danger-600">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onDone} disabled={pending}>
          Annuler
        </Button>
        <Button onClick={submit} loading={pending} leadingIcon={<Check className="size-4" />}>
          {module ? "Enregistrer" : "Créer en brouillon"}
        </Button>
      </div>
    </div>
  );
}
