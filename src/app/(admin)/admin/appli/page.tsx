import type { Metadata } from "next";
import { requirePlatformSession } from "@/server/auth/platform-session";
import { countAppStats, listAppSpaces } from "@/server/services/app-installs";
import { AdminPageHeader, AdminSection } from "@/components/admin/page-header";
import { EmptyState } from "@/components/ui/feedback";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Appli PharmaBoost" };

const NUMBER = new Intl.NumberFormat("fr-FR");

/**
 * L'appli PharmaBoost de l'App Store dans la console (fondateur, 2 déc. 2026) : les téléchargements, et chaque espace créé —
 * l'adresse e-mail, la pharmacie d'où vient le patient, la date. Aucune donnée de santé : l'appli n'en garde pas chez nous.
 */
export default async function AppSpacesPage() {
  await requirePlatformSession();
  const [stats, spaces] = await Promise.all([countAppStats(), listAppSpaces()]);
  const byPharmacy = new Map<string, number>();
  for (const space of spaces) {
    const key = space.pharmacy ?? (space.declaredPharmacy ? `${space.declaredPharmacy} — hors PharmaBoost` : "Pas encore choisie");
    byPharmacy.set(key, (byPharmacy.get(key) ?? 0) + 1);
  }
  const pharmacies = [...byPharmacy.entries()].sort((a, b) => b[1] - a[1]);
  const cards = [
    { label: "Téléchargements", value: stats.downloads, hint: stats.downloadsToday > 0 ? `+${NUMBER.format(stats.downloadsToday)} aujourd’hui` : "téléphones qui ont ouvert l’appli" },
    { label: "Espaces créés", value: stats.spaces, hint: stats.spacesToday > 0 ? `+${NUMBER.format(stats.spacesToday)} aujourd’hui` : "adresse e-mail confirmée" },
    { label: "Actifs sur 7 jours", value: stats.activeWeek, hint: "téléphones qui ont ouvert l’appli" },
  ];

  return (
    <>
      <AdminPageHeader parent={{ label: "Accueil", href: "/admin" }} title="Appli PharmaBoost" description="Les téléchargements de l'appli de l'App Store, et chaque espace créé : qui, depuis quelle pharmacie, et quand." />
      <div data-appli-chiffres="" className="mb-8 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {cards.map((card) => (
          <div key={card.label} className="rounded-2xl border border-border-subtle bg-surface-card p-4">
            <p className="text-[12.5px] font-medium text-text-tertiary">{card.label}</p>
            <p className="mt-1 text-[28px] leading-none font-bold tabular-nums text-text-primary">{NUMBER.format(card.value)}</p>
            <p className="mt-1.5 text-[12px] text-text-tertiary">{card.hint}</p>
          </div>
        ))}
      </div>

      {pharmacies.length > 0 && (
        <AdminSection title="Par pharmacie" description="La pharmacie de référence choisie par le patient dans l'appli.">
          <ul data-appli-pharmacies="" className="divide-y divide-border-subtle">
            {pharmacies.map(([name, count]) => (
              <li key={name} className="flex items-center justify-between gap-4 py-2 text-[14px]">
                <span className="truncate text-text-primary">{name}</span>
                <span className="font-semibold tabular-nums text-text-primary">{NUMBER.format(count)}</span>
              </li>
            ))}
          </ul>
        </AdminSection>
      )}

      <AdminSection title="Les espaces créés" description="Du plus récent au plus ancien.">
        {spaces.length === 0 ? (
          <EmptyState title="Aucun espace pour l'instant" description="Les espaces apparaissent ici dès qu'un patient confirme son adresse dans l'appli." />
        ) : (
          <div className="overflow-x-auto">
            <table data-appli-espaces="" className="w-full min-w-[640px] text-left text-[13.5px]">
              <thead className="text-[12px] text-text-tertiary">
                <tr className="border-b border-border-subtle">
                  <th className="py-2 pr-4 font-medium">Adresse e-mail</th>
                  <th className="py-2 pr-4 font-medium">Pharmacie</th>
                  <th className="py-2 pr-4 font-medium">Espace créé le</th>
                  <th className="py-2 pr-4 font-medium">Dernière visite</th>
                  <th className="py-2 font-medium">Offres</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {spaces.map((space) => (
                  <tr key={space.id}>
                    <td className="py-2.5 pr-4 font-medium text-text-primary">{space.email}</td>
                    <td className="py-2.5 pr-4 text-text-secondary">
                      {space.pharmacy ? (
                        <>
                          {space.pharmacy}
                          {space.pharmacyCity && <span className="text-text-tertiary"> · {space.pharmacyCity}</span>}
                        </>
                      ) : space.declaredPharmacy ? (
                        <span>
                          {space.declaredPharmacy} <span className="text-text-tertiary">(hors PharmaBoost)</span>
                        </span>
                      ) : (
                        <span className="text-text-tertiary">Pas encore choisie</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-4 tabular-nums text-text-secondary">{formatDateTime(space.createdAt)}</td>
                    <td className="py-2.5 pr-4 tabular-nums text-text-secondary">{space.lastSeenAt ? formatDateTime(space.lastSeenAt) : "—"}</td>
                    <td className="py-2.5 text-text-secondary">{space.offers ? "Oui" : "Non"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </AdminSection>
    </>
  );
}
