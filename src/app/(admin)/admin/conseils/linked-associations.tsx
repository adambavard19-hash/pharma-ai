"use client";

import { Fragment, useMemo, useState } from "react";
import { ArrowRight, ChevronDown, ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { AssociationItem, type AssociationCard } from "./advice-control";

const KIND_LABELS: Record<AssociationCard["triggerKind"], string> = { MEDICINE: "Médicament", ATC: "Famille de médicaments", FAMILY: "Famille de produits", PRODUCT: "Produit" };

/**
 * « Associations en place » (Donna, 15 déc. 2026 : « je veux voir les associations qui existent déjà, tout ce qui est déjà
 * relié, dans un onglet à part ») : chaque lien « ceci → ce produit », une ligne chacun, rangé par ce qui le déclenche.
 * « Au comptoir » = validé par Adam ou Donna ; « En attente » = n'est proposé nulle part tant qu'il n'est pas validé.
 * Un clic sur une ligne ouvre l'association entière : Modifier, Valider, Supprimer.
 */
export function LinkedAssociations({ associations }: { associations: AssociationCard[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const sorted = useMemo(
    () => [...associations].sort((a, b) => a.triggerLabel.localeCompare(b.triggerLabel, "fr", { sensitivity: "base" }) || a.adviceLabel.localeCompare(b.adviceLabel, "fr", { sensitivity: "base" })),
    [associations],
  );
  const live = sorted.filter((item) => item.status === "VALIDATED").length;

  return (
    <div className="space-y-3">
      <p className="text-[13px] text-text-secondary">
        <strong className="text-text-primary">{sorted.length}</strong> association{sorted.length > 1 ? "s" : ""} en place : <strong className="text-success-700">{live}</strong> au comptoir, <strong className="text-warning-700">{sorted.length - live}</strong> en attente de validation (proposées nulle part). Cliquez sur une ligne pour la modifier ou la supprimer.
      </p>
      <Card className="overflow-hidden p-0">
        <table className="w-full text-left text-[13px]">
          <thead className="bg-surface-sunken text-[11.5px] font-semibold tracking-[0.04em] text-text-tertiary uppercase">
            <tr>
              <th className="px-3 py-2">Quand ceci est dans la vente</th>
              <th className="px-3 py-2">PharmaBoost propose</th>
              <th className="px-3 py-2">État</th>
              <th className="hidden px-3 py-2 md:table-cell">Validée par</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((item) => {
              const expanded = open === item.id;
              return (
                <Fragment key={item.id}>
                  <tr
                    data-association-ligne={item.id}
                    onClick={() => setOpen(expanded ? null : item.id)}
                    className={cn("cursor-pointer border-t border-border-subtle align-top hover:bg-surface-sunken/60", expanded && "bg-brand-50/60")}
                  >
                    <td className="px-3 py-2.5">
                      <span className="flex items-start gap-1.5">
                        {expanded ? <ChevronDown className="mt-0.5 size-4 shrink-0 text-text-tertiary" aria-hidden="true" /> : <ChevronRight className="mt-0.5 size-4 shrink-0 text-text-tertiary" aria-hidden="true" />}
                        <span>
                          <span className="font-medium text-text-primary">{item.triggerLabel}</span>
                          <span className="block text-[11.5px] text-text-tertiary">{KIND_LABELS[item.triggerKind]}{item.module ? ` · module ${item.module.replace(/^PERSO_/, "").replace(/_/g, " ").toLowerCase()}` : ""}</span>
                        </span>
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="flex items-start gap-1.5 font-medium text-text-primary">
                        <ArrowRight className="mt-0.5 size-3.5 shrink-0 text-text-tertiary" aria-hidden="true" />
                        {item.adviceLabel}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">{item.status === "VALIDATED" ? <Badge tone="success">Au comptoir</Badge> : <Badge tone="warning">En attente</Badge>}</td>
                    <td className="hidden px-3 py-2.5 text-text-secondary md:table-cell">{item.status === "VALIDATED" ? (item.decidedBy ?? "—") : "—"}</td>
                  </tr>
                  {expanded && (
                    <tr className="border-t border-border-subtle bg-surface-sunken/40">
                      <td colSpan={4} className="p-3">
                        <ul>
                          <AssociationItem association={item} />
                        </ul>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
