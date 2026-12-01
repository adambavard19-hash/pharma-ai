"use client";

import { useTransition } from "react";
import { CheckCheck, Loader2, RotateCcw, Search, X } from "lucide-react";
import { decideEquivalentsAction, searchEquivalentsAction } from "@/server/actions/admin-robot-proposals";
import type { EquivalentGroupView } from "@/server/services/advice-equivalents";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";

/**
 * « Équivalents » (fondateur, 1er déc. 2026) : pour chaque conseil, tous les produits qui répondent au même besoin, toutes
 * gammes confondues, trouvés avec VIDAL. Validés, chaque pharmacie propose celui qu'elle a en stock et qui lui rapporte le plus.
 */
export function EquivalentsPanel({ groups, searchedTargets, query }: { groups: EquivalentGroupView[]; searchedTargets: number; query: string }) {
  const [searching, startSearch] = useTransition();
  const { push } = useToast();
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = groups.filter((group) => words.every((word) => `${group.targetLabel} ${group.items.map((item) => `${item.label} ${item.brand ?? ""}`).join(" ")}`.toLowerCase().includes(word)));

  const searchAll = () =>
    startSearch(async () => {
      const result = await searchEquivalentsAction({});
      push({ tone: result.ok ? "success" : "error", title: result.ok ? (result.message ?? "Recherche faite") : result.error });
    });

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
          <div className="min-w-64 flex-1 space-y-1">
            <p className="text-[14px] font-semibold text-text-primary">Tous les produits qui font la même chose</p>
            <p className="text-[13px] leading-5 text-text-secondary">
              Pour chaque conseil en ligne, PharmaBoost cherche dans les stocks de toutes les pharmacies les produits équivalents (même usage, même public), toutes marques confondues, et les compare avec leur fiche VIDAL. Une fois validés, chaque pharmacie propose celui qu&apos;elle a en stock et qui lui rapporte le plus. {searchedTargets} conseil{searchedTargets > 1 ? "s" : ""} déjà parcouru{searchedTargets > 1 ? "s" : ""}.
            </p>
          </div>
          <Button onClick={searchAll} disabled={searching} leadingIcon={searching ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}>
            {searching ? "Recherche… (une à deux minutes)" : "Chercher les équivalents avec VIDAL"}
          </Button>
        </CardContent>
      </Card>
      {shown.length === 0 ? (
        <Card>
          <EmptyState title={query ? "Aucun équivalent ne correspond" : "Aucun équivalent pour l'instant"} description={query ? "Essayez un autre mot." : "Cliquez « Chercher les équivalents avec VIDAL »."} />
        </Card>
      ) : (
        <ul className="space-y-3">
          {shown.map((group) => (
            <li key={group.targetKey}>
              <EquivalentGroup group={group} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function EquivalentGroup({ group }: { group: EquivalentGroupView }) {
  const [pending, startTransition] = useTransition();
  const { push } = useToast();
  const toReview = group.items.filter((item) => item.status === "ACTIVE");
  const decide = (ids: string[], decision: "VALIDATED" | "REMOVED" | "ACTIVE") =>
    startTransition(async () => {
      const result = await decideEquivalentsAction({ ids, decision });
      push({ tone: result.ok ? "success" : "error", title: result.ok ? (result.message ?? "Enregistré") : result.error });
    });
  const research = () =>
    startTransition(async () => {
      const result = await searchEquivalentsAction({ targetKey: group.targetKey });
      push({ tone: result.ok ? "success" : "error", title: result.ok ? (result.message ?? "Recherche faite") : result.error });
    });
  return (
    <Card>
      <CardContent className="space-y-3 py-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-[15px] font-semibold text-text-primary">{group.targetLabel}</h3>
            <p className="text-[12.5px] text-text-tertiary">
              {group.items.filter((item) => item.status === "VALIDATED").length} validé(s) · {toReview.length} à relire
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={research} disabled={pending} leadingIcon={<Search className="size-3.5" />}>
              Rechercher encore
            </Button>
            {toReview.length > 0 && (
              <Button size="sm" onClick={() => decide(toReview.map((item) => item.id), "VALIDATED")} disabled={pending} leadingIcon={pending ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCheck className="size-3.5" />}>
                Valider les {toReview.length} équivalents
              </Button>
            )}
          </div>
        </div>
        <ul className="divide-y divide-border-subtle">
          {group.items
            .filter((item) => item.status !== "REMOVED")
            .map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-medium text-text-primary">
                    {item.label} {item.status === "VALIDATED" ? <Badge tone="success">Validé</Badge> : <Badge tone="warning">À relire</Badge>}
                  </p>
                  <p className="text-[12.5px] text-text-secondary">{item.reason}</p>
                </div>
                <div className="flex gap-1.5">
                  {item.status === "ACTIVE" && (
                    <Button size="sm" variant="outline" onClick={() => decide([item.id], "VALIDATED")} disabled={pending}>
                      Valider
                    </Button>
                  )}
                  {item.status === "VALIDATED" && (
                    <Button size="sm" variant="ghost" onClick={() => decide([item.id], "ACTIVE")} disabled={pending} leadingIcon={<RotateCcw className="size-3.5" />}>
                      Annuler
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => decide([item.id], "REMOVED")} disabled={pending} leadingIcon={<X className="size-3.5" />}>
                    Écarter
                  </Button>
                </div>
              </li>
            ))}
        </ul>
      </CardContent>
    </Card>
  );
}
