"use client";

import { useTransition } from "react";
import { Check, Loader2, X } from "lucide-react";
import { addRuleProductAction } from "@/server/actions/admin-central-advice";
import { decideEquivalentsAction } from "@/server/actions/admin-robot-proposals";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { SearchField } from "./advice-control";

export type RuleProduct = { id: string; label: string; brand: string | null; ean: string; status: "ACTIVE" | "VALIDATED" | "REMOVED"; decidedByName: string | null };
type KnownProduct = { ean: string; name: string; brand: string | null };

/**
 * « Produits proposés au comptoir » (Donna, 15 déc. 2026, après l'ACCU-CHEK proposé pour la rosuvastatine) : un conseil ne
 * propose plus « un besoin » rempli au hasard par le stock, mais SEULEMENT les produits précis choisis ici, un par un. Les
 * produits trouvés par VIDAL arrivent « à relire » : chacun se valide ou s'écarte, un par un. Sans produit validé, le conseil
 * ne se valide pas.
 */
export function RuleProducts({ ruleKey, ruleTitle, products }: { ruleKey: string; ruleTitle: string; products: RuleProduct[] }) {
  const [pending, startTransition] = useTransition();
  const { push } = useToast();
  const validated = products.filter((item) => item.status === "VALIDATED");
  const toReview = products.filter((item) => item.status === "ACTIVE");

  const decide = (id: string, decision: "VALIDATED" | "REMOVED") =>
    startTransition(async () => {
      const result = await decideEquivalentsAction({ ids: [id], decision });
      push({ tone: result.ok ? "success" : "error", title: result.ok ? (decision === "VALIDATED" ? "Produit validé" : "Produit retiré") : result.error });
    });
  const add = (product: KnownProduct) =>
    startTransition(async () => {
      const result = await addRuleProductAction({ ruleKey, ruleTitle, product });
      push({ tone: result.ok ? "success" : "error", title: result.ok ? (result.message ?? "Ajouté") : result.error });
    });

  return (
    <div data-produits-conseil={ruleKey} className="space-y-2 rounded-xl border border-border-subtle bg-surface-sunken/40 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] font-semibold text-text-primary">Produits proposés au comptoir</p>
        {pending && <Loader2 className="size-4 animate-spin text-text-tertiary" aria-label="Enregistrement" />}
      </div>
      {validated.length === 0 ? (
        <p className="text-[12.5px] text-warning-700">Aucun produit choisi : ce conseil ne propose rien au comptoir et ne peut pas être validé. Ajoutez le ou les produits précis.</p>
      ) : (
        <ul className="flex flex-wrap gap-1.5">
          {validated.map((item) => (
            <li key={item.id} className="inline-flex items-center gap-1.5 rounded-full border border-success-200 bg-success-50 py-1 pr-1 pl-3 text-[12.5px] text-success-800">
              <span>
                {item.label}
                {item.decidedByName && <span className="opacity-70"> · {item.decidedByName}</span>}
              </span>
              <button type="button" disabled={pending} onClick={() => decide(item.id, "REMOVED")} aria-label={`Retirer ${item.label}`} className="grid size-5 place-items-center rounded-full hover:bg-success-100">
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {toReview.length > 0 && (
        <div className="space-y-1">
          <p className="text-[12px] text-text-secondary">Trouvés par VIDAL, à relire un par un :</p>
          <ul className="space-y-1">
            {toReview.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-card px-2.5 py-1.5 text-[12.5px]">
                <span className="text-text-primary">
                  {item.label}
                  {item.brand && <span className="text-text-tertiary"> · {item.brand}</span>}
                </span>
                <span className="flex gap-1.5">
                  <Button size="sm" disabled={pending} onClick={() => decide(item.id, "VALIDATED")} leadingIcon={<Check className="size-3.5" />}>
                    Valider
                  </Button>
                  <Button size="sm" variant="ghost" disabled={pending} onClick={() => decide(item.id, "REMOVED")} leadingIcon={<X className="size-3.5" />}>
                    Écarter
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <SearchField<KnownProduct>
        label="Ajouter un produit précis"
        endpoint="/api/admin/conseils/produits"
        minLength={2}
        placeholder="Nom, marque ou code-barres…"
        value={null}
        onChange={(item) => item && add(item)}
        keyOf={(item) => item.ean}
        title={(item) => item.name}
        subtitle={(item) => [item.brand, item.ean].filter(Boolean).join(" · ")}
      />
    </div>
  );
}
