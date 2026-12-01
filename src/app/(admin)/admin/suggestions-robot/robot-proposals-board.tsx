"use client";

import { useState, useTransition } from "react";
import { Check, Loader2, Pencil, Save, Search, X } from "lucide-react";
import { decideEquivalentsAction, modifyRobotProposalAction, refuseRobotProposalAction, searchRobotEquivalentsAction, validateRobotProposalAction } from "@/server/actions/admin-robot-proposals";
import type { RobotProposalView } from "@/server/services/robot-proposals";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";
import { formatDate } from "@/lib/format";
import { Field, Textarea } from "@/components/ui/field";
import { SearchField } from "../conseils/advice-control";

export type RobotProposalCard = Omit<RobotProposalView, "decidedAt" | "createdAt"> & { decidedAt: string | null; createdAt: string };

/**
 * « Suggestions du robot » : une carte par (médicament, produit). Le robot continue de la proposer, marquée « à confirmer »,
 * tant qu'elle n'est pas tranchée ; validée, elle devient un conseil central ; refusée, elle ne revient plus jamais.
 */
export function RobotProposalsBoard({ pending, recent }: { pending: RobotProposalCard[]; recent: RobotProposalCard[] }) {
  return (
    <div className="space-y-6">
      <Alert tone="info" title="Comment ça marche">
        Le robot ne voit que le médicament et une liste fermée de produits en stock dans la pharmacie, jamais le patient. Ce qu&apos;il choisit passe par les mêmes garde-fous que tout conseil
        (vigilances, contre-indications, exclusions de la pharmacie, stock), et la carte du comptoir ressemble à tout autre conseil : le pharmacien ne voit pas d&apos;où il vient. Validée ici, la proposition devient un
        conseil pour toutes les pharmacies ; refusée, ce produit n&apos;est plus jamais suggéré pour ce médicament.
      </Alert>

      {pending.length === 0 ? (
        <EmptyState title="Aucune proposition à relire" description="Le robot n'a rien proposé de nouveau. Les médicaments bipés sont couverts par les règles, ou il n'a rien trouvé d'utile dans le stock." />
      ) : (
        <ul className="space-y-3">
          {pending.map((proposal) => (
            <li key={proposal.id}>
              <ProposalCard proposal={proposal} />
            </li>
          ))}
        </ul>
      )}

      {recent.length > 0 && (
        <details className="rounded-xl border border-border-subtle bg-surface-card p-4">
          <summary className="cursor-pointer text-[14px] font-semibold text-text-primary">Déjà tranchées ({recent.length})</summary>
          <ul className="mt-3 space-y-1.5 text-[13px] text-text-secondary">
            {recent.map((proposal) => (
              <li key={proposal.id} className="flex flex-wrap items-center gap-2">
                <Badge tone={proposal.status === "VALIDATED" || proposal.replaced ? "success" : "neutral"}>{proposal.status === "VALIDATED" ? "Validée" : proposal.replaced ? "Modifiée" : "Refusée"}</Badge>
                <span className="text-text-primary">
                  {proposal.drugLabel.replace(/,.*$/, "")} → {proposal.productName}
                </span>
                {proposal.decidedBy && (
                  <span className="text-text-tertiary">
                    · {proposal.decidedBy}, {formatDate(proposal.decidedAt)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export function ProposalCard({ proposal }: { proposal: RobotProposalCard }) {
  const [pending, startTransition] = useTransition();
  const { push } = useToast();
  const run = (action: () => Promise<{ ok: boolean; message?: string; error?: string }>) =>
    startTransition(async () => {
      const result = await action();
      push({ tone: result.ok ? "success" : "error", title: result.ok ? (result.message ?? "Enregistré") : (result.error ?? "Erreur") });
    });
  const [editing, setEditing] = useState(false);
  const manual = proposal.central.kind === "MANUAL";
  const feedback = proposal.feedback;
  return (
    <Card>
      <CardContent className="space-y-3 py-4">
        <div className="space-y-1">
          <h3 className="text-[15px] font-semibold text-text-primary">
            {proposal.drugLabel.replace(/,.*$/, "")} → {proposal.productName}
          </h3>
          <p className="flex flex-wrap items-center gap-2 text-[12.5px] text-text-secondary">
            <Badge tone="accent">{proposal.needLabel}</Badge>
            <span>{[proposal.substance, proposal.atcCode ? `ATC ${proposal.atcCode}` : null].filter(Boolean).join(" · ")}</span>
            <span>
              · {proposal.categoryLabel}
              {proposal.productBrand ? ` · ${proposal.productBrand}` : ""}
            </span>
          </p>
          <p className="text-[12.5px] text-text-tertiary">
            Proposé dans {proposal.occurrences} pharmacie{proposal.occurrences > 1 ? "s" : ""}
            {proposal.pharmacies.length > 0 ? ` (${proposal.pharmacies.slice(0, 4).join(", ")}${proposal.pharmacies.length > 4 ? "…" : ""})` : ""}
            {feedback && feedback.decided > 0 ? ` · au comptoir : ${feedback.retained} retenu${feedback.retained > 1 ? "s" : ""} sur ${feedback.decided}, ${feedback.bought} acheté${feedback.bought > 1 ? "s" : ""}` : " · pas encore tranché au comptoir"}
          </p>
        </div>
        <dl className="grid gap-2 text-[13.5px] sm:grid-cols-[9rem_1fr]">
          <dt className="text-text-tertiary">Pourquoi (pharmacien)</dt>
          <dd className="text-text-primary">{proposal.reason}</dd>
          <dt className="text-text-tertiary">Phrase de comptoir</dt>
          <dd className="text-text-primary">« {proposal.script} »</dd>
          <dt className="text-text-tertiary">Une fois validée</dt>
          <dd className={manual ? "text-warning-700" : "text-text-secondary"}>{proposal.central.summary}</dd>
        </dl>
        <SimilarProducts proposal={proposal} />
        <div className="flex flex-wrap gap-2">
          <Button variant="success" size="sm" disabled={pending || manual} onClick={() => run(() => validateRobotProposalAction({ id: proposal.id }))}>
            {pending ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Check className="size-3.5" aria-hidden />}
            Valider pour toutes les pharmacies
          </Button>
          <Button variant="outline" size="sm" disabled={pending} onClick={() => run(() => refuseRobotProposalAction({ id: proposal.id }))}>
            <X className="size-3.5" aria-hidden />
            Refuser — ne plus le proposer
          </Button>
          <Button variant="outline" size="sm" disabled={pending} aria-expanded={editing} onClick={() => setEditing((open) => !open)}>
            <Pencil className="size-3.5" aria-hidden />
            Modifier
          </Button>
        </div>
        {editing && <ModifyForm proposal={proposal} onDone={() => setEditing(false)} />}
      </CardContent>
    </Card>
  );
}

/**
 * « Produits similaires » (Donna, 2 déc. 2026) : tous les produits des stocks qui font la même chose que le produit proposé,
 * toutes gammes confondues, comparés avec leur fiche VIDAL. Donna décoche ceux qu'elle ne veut pas ; à la validation, les
 * produits cochés suivent : une pharmacie qui n'a pas le produit proposé propose un similaire qu'elle a en stock.
 */
function SimilarProducts({ proposal }: { proposal: RobotProposalCard }) {
  const [pending, startTransition] = useTransition();
  const { push } = useToast();
  const { searched, items } = proposal.equivalents ?? { searched: false, items: [] };
  const kept = items.filter((item) => item.kept).length;
  const search = () =>
    startTransition(async () => {
      const result = await searchRobotEquivalentsAction({ id: proposal.id });
      push({ tone: result.ok ? "success" : "error", title: result.ok ? (result.message ?? "Recherche faite") : result.error });
    });
  const toggle = (id: string, keep: boolean) =>
    startTransition(async () => {
      const result = await decideEquivalentsAction({ ids: [id], decision: keep ? "ACTIVE" : "REMOVED" });
      if (!result.ok) push({ tone: "error", title: result.error });
    });
  return (
    <div className="rounded-xl border border-border-subtle bg-surface-sunken/60 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] font-semibold text-text-primary">
          Produits similaires{items.length > 0 ? ` · ${kept} gardé${kept > 1 ? "s" : ""} sur ${items.length}` : ""}
        </p>
        <Button size="sm" variant="outline" onClick={search} disabled={pending} leadingIcon={pending ? <Loader2 className="size-3.5 animate-spin" /> : <Search className="size-3.5" />}>
          {pending ? "Recherche avec VIDAL…" : searched ? "Chercher encore" : "Chercher les produits similaires avec VIDAL"}
        </Button>
      </div>
      <p className="mt-1 text-[12px] text-text-tertiary">
        Tout le catalogue VIDAL. Si une pharmacie n&apos;a pas « {proposal.productName} », PharmaBoost propose un produit coché qu&apos;elle a en stock, celui qui lui rapporte le plus.
      </p>
      {searched && items.length === 0 && <p className="mt-2 text-[12.5px] text-text-secondary">Aucun produit similaire trouvé dans le catalogue VIDAL.</p>}
      {items.length > 1 && (
        <div className="mt-2 flex gap-2">
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => startTransition(async () => void (await decideEquivalentsAction({ ids: items.map((item) => item.id), decision: "ACTIVE" })))}>
            Tout cocher
          </Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => startTransition(async () => void (await decideEquivalentsAction({ ids: items.map((item) => item.id), decision: "REMOVED" })))}>
            Tout décocher
          </Button>
        </div>
      )}
      {items.length > 0 && (
        <ul className="mt-2 grid max-h-96 gap-1.5 overflow-y-auto sm:grid-cols-2">
          {items.map((item) => (
            <li key={item.id}>
              <label className="flex cursor-pointer items-start gap-2 rounded-lg bg-surface-card px-2.5 py-2 text-[12.5px]">
                <input type="checkbox" className="mt-0.5 size-4 accent-brand-600" checked={item.kept} disabled={pending} onChange={(event) => toggle(item.id, event.target.checked)} />
                <span>
                  <span className="font-medium text-text-primary">{item.label}</span>
                  <span className="block text-text-tertiary">{item.reason}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type KnownProduct = { ean: string; name: string; brand: string | null };

/**
 * « Modifier » (fondateur, 21 oct. 2026) : la base du robot reste — le médicament, la phrase du comptoir —, seul le produit
 * conseil change. Enregistré, il vaut pour toutes les pharmacies, et le produit du robot n'est plus proposé pour ce médicament.
 */
function ModifyForm({ proposal, onDone }: { proposal: RobotProposalCard; onDone: () => void }) {
  const [product, setProduct] = useState<KnownProduct | null>(null);
  const [sentence, setSentence] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const { push } = useToast();
  const drug = proposal.drugLabel.replace(/,.*$/, "");
  const submit = () => {
    setError(null);
    if (!product) {
      setError("Choisissez le produit à proposer.");
      return;
    }
    startTransition(async () => {
      const result = await modifyRobotProposalAction({ id: proposal.id, product: { ean: product.ean, name: product.name }, sentence: sentence.trim() || null });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      push({ tone: "success", title: result.message ?? "Enregistré" });
      onDone();
    });
  };
  return (
    <div data-robot-modifier="" className="space-y-3 rounded-xl border border-border-subtle bg-surface-sunken p-3">
      <p className="text-[13px] text-text-secondary">
        Pour <span className="font-medium text-text-primary">{drug}</span>, à la place de <span className="font-medium text-text-primary">{proposal.productName}</span> :
      </p>
      <SearchField<KnownProduct>
        label="Le produit conseil"
        endpoint="/api/admin/conseils/produits"
        minLength={2}
        placeholder="Nom, marque ou code-barres…"
        value={product}
        onChange={setProduct}
        keyOf={(item) => item.ean}
        title={(item) => item.name}
        subtitle={(item) => [item.brand, item.ean].filter(Boolean).join(" · ")}
      />
      <Field label="Ce que dit le pharmacien (facultatif)" htmlFor={`robot-modifier-${proposal.id}`} hint="Vide : la phrase du robot, avec le nom du produit choisi.">
        <Textarea id={`robot-modifier-${proposal.id}`} value={sentence} maxLength={280} placeholder={proposal.script} onChange={(event) => setSentence(event.target.value)} />
      </Field>
      {error && (
        <p role="alert" className="text-[13px] text-danger-600">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onDone} disabled={pending}>
          Annuler
        </Button>
        <Button size="sm" onClick={submit} loading={pending} leadingIcon={<Save className="size-4" />}>
          Enregistrer pour toutes les pharmacies
        </Button>
      </div>
    </div>
  );
}
