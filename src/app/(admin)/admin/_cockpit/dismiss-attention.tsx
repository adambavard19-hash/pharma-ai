"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { RotateCcw, Trash2 } from "lucide-react";
import { dismissAttentionAction } from "@/server/actions/platform-sales";
import { useToast } from "@/components/ui/toast";

/**
 * La petite corbeille d'un sujet « À traiter » (fondateur, 7 déc. 2026) : le sujet quitte l'accueil et revient seul dès qu'une
 * nouvelle demande arrive. `restore` : le bouton qui le remet tout de suite.
 */
export function DismissAttentionButton({ cardKey, count, title, restore = false }: { cardKey: string; count: number; title: string; restore?: boolean }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const { push } = useToast();
  const label = restore ? `Remettre « ${title} » dans À traiter` : `Mettre « ${title} » à la corbeille`;
  return (
    <button
      type="button"
      aria-label={label}
      title={restore ? "Remettre" : "Corbeille : retirer jusqu'à la prochaine demande"}
      disabled={pending}
      data-attention-corbeille={restore ? undefined : cardKey}
      onClick={() =>
        start(async () => {
          const result = await dismissAttentionAction(cardKey, restore ? null : count);
          push(result.ok ? { tone: "success", title: result.message ?? "C'est fait." } : { tone: "error", title: result.error });
          router.refresh();
        })
      }
      className={
        restore
          ? "inline-flex items-center gap-1 rounded-md px-1 text-text-tertiary hover:text-text-primary disabled:opacity-40"
          : "grid size-9 shrink-0 place-items-center rounded-full text-text-tertiary transition-colors hover:bg-danger-50 hover:text-danger-700 focus-visible:outline-2 focus-visible:outline-brand-500 disabled:opacity-40 dark:hover:bg-danger-700/20"
      }
    >
      {restore ? <RotateCcw className="size-3.5" aria-hidden="true" /> : <Trash2 className="size-4" aria-hidden="true" />}
      {restore && <span>Remettre</span>}
    </button>
  );
}
