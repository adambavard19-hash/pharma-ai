"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";

/**
 * La fenêtre « Votre stock n'est plus à jour » (fondateur, 27 déc. 2026 : « que sur l'espace titulaire, il puisse envoyer un
 * rappel ou un pop-up au titulaire de remettre son stock à jour »). Une fois par jour au plus, dans ce navigateur, pour celui
 * qui peut envoyer le stock ; jamais pendant une vente ni sur les pages du stock elles-mêmes.
 */
export function StockReminderPopup({ pharmacyId, days, today }: { pharmacyId: string; /** null : aucun stock reçu. */ days: number | null; /** « 2026-12-27 », heure de Paris. */ today: string }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const key = `pb-rappel-stock:${pharmacyId}`;
  const quiet = pathname.startsWith("/vente") || pathname.startsWith("/stock");

  useEffect(() => {
    if (quiet) return;
    let seen: string | null = null;
    try {
      seen = window.localStorage.getItem(key);
    } catch {
      seen = null;
    }
    if (seen === today) return;
    // Un instant après l'arrivée sur la page, pas par-dessus son premier affichage.
    const timer = window.setTimeout(() => setOpen(true), 800);
    return () => window.clearTimeout(timer);
  }, [key, today, quiet]);

  const close = () => {
    try {
      window.localStorage.setItem(key, today);
    } catch {
      /* navigation privée : la fenêtre reviendra, rien de grave */
    }
    setOpen(false);
  };

  if (quiet) return null;
  const age = days === null ? "PharmaBoost n'a encore reçu aucun stock de votre pharmacie." : `Votre stock date de ${days} jour${days > 1 ? "s" : ""}.`;
  return (
    <Modal
      open={open}
      onClose={close}
      size="sm"
      title={days === null ? "Envoyez votre stock à PharmaBoost" : "Votre stock n'est plus à jour"}
      footer={
        <>
          <Button variant="outline" onClick={close}>
            Plus tard
          </Button>
          <Button asChild onClick={close}>
            <Link href="/stock/mise-a-jour">Mettre à jour mon stock</Link>
          </Button>
        </>
      }
    >
      <div className="space-y-2 text-[14px] leading-6 text-text-secondary">
        <p className="font-medium text-text-primary">{age}</p>
        <p>
          Au comptoir, PharmaBoost ne propose que des produits en stock. Avec un stock ancien, il ne peut plus le vérifier : la
          bannière affiche « Stock à vérifier » ou le dernier chiffre connu, et les 3 choix ne sont plus sûrs.
        </p>
        <p>La mise à jour prend une minute.</p>
      </div>
    </Modal>
  );
}
