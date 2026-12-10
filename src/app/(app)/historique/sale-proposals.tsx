import { Check, Mail, Minus, X } from "lucide-react";
import type { ClosedSale, ProposalStatus } from "@/core/counter/sales-report";

/**
 * Tout ce qui a été proposé au comptoir dans une vente terminée (fondateur, 10 déc. 2026 : « le plus important, tous les
 * conseils proposés, pour voir s'il y a eu des erreurs ») : chaque conseil ou association avec le médicament qui l'a appelé,
 * chaque routine avec ses produits ; vendu en vert, non vendu barré, sans réponse en gris.
 */
const STATUS: Record<ProposalStatus, { label: string; className: string; icon: typeof Check }> = {
  SOLD: { label: "Vendu", className: "text-emerald-700", icon: Check },
  NOT_SOLD: { label: "Non vendu", className: "text-text-tertiary", icon: X },
  NONE: { label: "Sans réponse", className: "text-text-tertiary", icon: Minus },
};

function Status({ status }: { status: ProposalStatus }) {
  const { label, className, icon: Icon } = STATUS[status];
  return (
    <span className={`inline-flex shrink-0 items-center gap-0.5 text-[11px] font-semibold ${className}`}>
      <Icon className="size-3" aria-hidden="true" /> {label}
    </span>
  );
}

export function SaleProposalsCell({ sale }: { sale: ClosedSale }) {
  const proposals = sale.proposals;
  const count = (proposals?.advice.length ?? 0) + (proposals?.routines.reduce((sum, routine) => sum + routine.steps.length, 0) ?? 0);
  return (
    <div className="space-y-1.5">
      {count === 0 ? (
        sale.soldItems.length > 0 ? (
          <ul className="space-y-1">
            {sale.soldItems.map((item, index) => (
              <li key={`${item.name}-${index}`} className="flex items-baseline justify-between gap-2">
                <span className="font-medium text-text-primary">{item.name}</span>
                <Status status="SOLD" />
              </li>
            ))}
          </ul>
        ) : (
          <span className="text-text-tertiary">Aucun conseil proposé</span>
        )
      ) : (
        <>
          {proposals!.advice.map((item, index) => (
            <div key={`a-${index}`} data-proposition="" className="flex items-baseline justify-between gap-2">
              <span className="min-w-0">
                <span className={`font-medium ${item.status === "NOT_SOLD" ? "text-text-secondary" : "text-text-primary"}`}>{item.name}</span>
                {item.kind === "ASSOCIATION" && <span className="ml-1 rounded bg-sky-50 px-1 text-[10.5px] font-semibold text-sky-700">association</span>}
                {item.forDrug && <span className="block text-[11.5px] text-text-tertiary">pour {item.forDrug}</span>}
              </span>
              <Status status={item.status} />
            </div>
          ))}
          {proposals!.routines.map((routine, index) => (
            <div key={`r-${index}`} data-proposition="" className="rounded-md border-l-2 border-violet-400 bg-violet-50/60 px-2 py-1">
              <span className="block text-[11.5px] font-semibold text-violet-800">
                Routine · {routine.title}
                {routine.forDrug && <span className="font-normal text-violet-700/80"> · pour {routine.forDrug}</span>}
              </span>
              {routine.steps.map((step, stepIndex) => (
                <span key={stepIndex} className="flex items-baseline justify-between gap-2">
                  <span className="text-text-primary">{step.name}</span>
                  <Status status={step.status} />
                </span>
              ))}
            </div>
          ))}
        </>
      )}
      {sale.emailSent && (
        <span className="flex items-center gap-1 text-[11.5px] text-text-tertiary">
          <Mail className="size-3" aria-hidden="true" /> Bilan envoyé au patient
        </span>
      )}
    </div>
  );
}
