import type { Metadata } from "next";
import { requirePlatformSession } from "@/server/auth/platform-session";
import { listPharmacyModules, loadModuleCatalogue } from "@/server/services/advice-modules";
import { ModuleCatalogue } from "./module-catalogue";
import { AdminPageHeader } from "@/components/admin/page-header";
import { PharmacyModules } from "./pharmacy-modules";
import { ModuleAssociations } from "./module-associations";
import { listCentralAssociations, loadEditHistory, modifiedAssociations } from "@/server/services/central-advice";
import { listTriggerFamilies } from "@/server/services/trigger-families";

export const metadata: Metadata = { title: "Modules de conseil" };

/**
 * Les modules de conseil (fondateur, 29 oct. 2026) : « certains pharmaciens sont plus orientés huiles essentielles et
 * phytothérapie, d'autres médicaments conseils chimiques ». Chaque pharmacie choisit les siens (Paramètres → Laboratoires &
 * gammes → Mes modules) ; ici, l'équipe PharmaBoost les voit tous et peut les régler.
 */
export default async function AdviceModulesPage() {
  await requirePlatformSession();
  const [pharmacies, all, history, edits, families, catalogue] = await Promise.all([listPharmacyModules(), listCentralAssociations(), loadEditHistory(), modifiedAssociations(), listTriggerFamilies(), loadModuleCatalogue()]);
  const chosenBy = Object.fromEntries(catalogue.map((item) => [item.code, pharmacies.filter((pharmacy) => pharmacy.modules.includes(item.code)).length]));
  const associations = all
    .filter((association) => association.module !== null)
    .map((association) => {
      const edit = edits.get(association.id);
      return {
        ...association,
        decidedAt: association.decidedAt ? association.decidedAt.toISOString() : null,
        createdAt: association.createdAt.toISOString(),
        modified: edit ? { by: edit.by, at: edit.at.toISOString() } : null,
        history: (history.get(`association:${association.id}`) ?? []).map((entry) => ({ ...entry, at: entry.at.toISOString() })),
        fromRobot: false,
      };
    });
  return (
    <>
      <AdminPageHeader
        space={{ label: "Gestion", href: "/admin/conseils" }}
        title="Modules"
        description="Pour un même médicament, le conseil peut venir des plantes, des huiles essentielles ou d'un médicament conseil. Chaque pharmacie coche les modules qu'elle veut travailler : au comptoir, un produit de ses modules passe devant, s'il est adapté et sûr pour le patient et en stock."
      />
      <ModuleCatalogue modules={catalogue} counts={chosenBy} />
      <ModuleAssociations
        associations={associations}
        families={families.filter((family) => family.status !== "REMOVED").map((family) => ({ id: family.id, name: family.name, count: family.products.length }))}
        modules={catalogue.map(({ code, label, status }) => ({ code, label, status }))}
      />
      <PharmacyModules pharmacies={pharmacies} modules={catalogue.filter((item) => item.status === "VALIDATED").map(({ code, label, description, gammes }) => ({ code, label, description, gammes }))} />
    </>
  );
}
