"use client";

import { useTransition } from "react";
import { CheckCheck, Loader2, Sparkles } from "lucide-react";
import { prepareVidalProposalsAction, validateRobotProposalsAction } from "@/server/actions/admin-robot-proposals";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";

/**
 * Le filtre « Proposés par le robot » : préparer des suggestions à partir de VIDAL, et valider d'un clic toutes celles
 * qu'on voit (un groupe filtré par la recherche : « antibiotique », « nasal »…). Rien ne part au comptoir sans ce clic.
 */
export function VidalBar({ pendingIds }: { pendingIds: string[] }) {
  const [preparing, startPrepare] = useTransition();
  const [validating, startValidate] = useTransition();
  const { push } = useToast();

  const prepare = () =>
    startPrepare(async () => {
      const result = await prepareVidalProposalsAction();
      push({ tone: result.ok ? "success" : "error", title: result.ok ? (result.message ?? "Suggestions préparées") : result.error });
    });

  const validateAll = () => {
    if (pendingIds.length === 0) return;
    if (!window.confirm(`Valider les ${pendingIds.length} suggestions affichées pour toutes les pharmacies ? Elles passeront au comptoir dès la prochaine vente.`)) return;
    startValidate(async () => {
      const result = await validateRobotProposalsAction({ ids: pendingIds });
      push({ tone: result.ok ? "success" : "error", title: result.ok ? (result.message ?? "Validées") : result.error });
    });
  };

  return (
    <Card>
      <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
        <div className="min-w-64 flex-1 space-y-1">
          <p className="text-[14px] font-semibold text-text-primary">Suggestions préparées avec VIDAL</p>
          <p className="text-[13px] leading-5 text-text-secondary">
            Pour chaque médicament des stocks, PharmaBoost lit la fiche VIDAL (indications, effets indésirables, forme), choisit un produit dans le stock des pharmacies et fait vérifier l&apos;association par VIDAL. Filtrez un groupe avec la recherche (« nasal », « statine »…), puis validez tout ce que vous voyez d&apos;un clic.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={prepare} disabled={preparing} leadingIcon={preparing ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}>
            {preparing ? "Préparation… (une minute)" : "Préparer des suggestions avec VIDAL"}
          </Button>
          <Button onClick={validateAll} disabled={validating || pendingIds.length === 0} leadingIcon={validating ? <Loader2 className="size-4 animate-spin" /> : <CheckCheck className="size-4" />}>
            Valider les {pendingIds.length} suggestions affichées
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
