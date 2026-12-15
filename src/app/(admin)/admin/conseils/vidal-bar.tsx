"use client";

import { useTransition } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { prepareVidalProposalsAction } from "@/server/actions/admin-robot-proposals";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";

/**
 * Le filtre « Proposés par le robot » : préparer des suggestions à partir de VIDAL. Elles arrivent « à relire » et se valident
 * une à une (Donna, 15 déc. 2026 : plus de validation en masse).
 */
export function VidalBar() {
  const [preparing, startPrepare] = useTransition();
  const { push } = useToast();

  const prepare = () =>
    startPrepare(async () => {
      const result = await prepareVidalProposalsAction();
      push({ tone: result.ok ? "success" : "error", title: result.ok ? (result.message ?? "Suggestions préparées") : result.error });
    });


  return (
    <Card>
      <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
        <div className="min-w-64 flex-1 space-y-1">
          <p className="text-[14px] font-semibold text-text-primary">Suggestions préparées avec VIDAL</p>
          <p className="text-[13px] leading-5 text-text-secondary">
            Pour chaque médicament des stocks, PharmaBoost lit la fiche VIDAL (indications, effets indésirables, forme), choisit un produit dans le stock des pharmacies et fait vérifier l&apos;association par VIDAL. Chaque suggestion arrive « à relire » : lisez-la et validez-la une à une, rien ne part au comptoir sans vous.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={prepare} disabled={preparing} leadingIcon={preparing ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}>
            {preparing ? "Préparation… (une minute)" : "Préparer des suggestions avec VIDAL"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
