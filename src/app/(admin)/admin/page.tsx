import type { Metadata } from "next";
import Link from "next/link";
import { Briefcase, Building2, Eye, Handshake, Megaphone, ShieldOff, Smartphone, Sparkles, Store } from "lucide-react";
import { partnersOverview } from "@/server/services/partners/partner-earnings";
import { prisma } from "@/server/db/client";
import { requirePlatformSession } from "@/server/auth/platform-session";
import { loadCockpit } from "@/server/services/admin/cockpit";
import { countSupportToAnswer } from "@/server/services/support";
import { countDepositsNeedingAttention } from "@/server/services/stock-deposits";
import { countSiteVisitors, type SiteVisitorCounts } from "@/server/services/site-visitors";
import { countAppStats, type AppStats } from "@/server/services/app-installs";
import { AdminPageHeader } from "@/components/admin/page-header";
import { resolvePeriod } from "@/components/admin/filters";
import { attentionHeadline, attentionTotal, formatLongDate, isAttentionDismissed } from "@/core/admin/metrics";
import { loadAttentionDismissed } from "@/server/services/admin/attention-dismissed";
import { cn } from "@/lib/utils";
import { AttentionBlock, attentionCards } from "./_cockpit/attention";
import { TodayBlock } from "./_cockpit/today";
import { FormsBlock } from "./_cockpit/forms";
import { listRecentFormSubmissions } from "@/server/services/sales/notifications";
import { FleetKpis, PeriodBlock, hasTrend } from "./_cockpit/indicators";

export const metadata: Metadata = { title: "Accueil" };

const QUICK_LINKS = [
  { href: "/admin/pharmacies", label: "Mes officines", icon: Store },
  { href: "/admin/pipeline?nouveau=prospect", label: "Ajouter un prospect", icon: Briefcase },
  { href: "/admin/pharmacies?nouveau=officine", label: "Nouvelle officine", icon: Building2 },
  { href: "/admin/conseils", label: "Conseils", icon: Sparkles },
  { href: "/admin/campagnes/nouvelle", label: "Nouvelle campagne", icon: Megaphone },
];

/**
 * L'accueil : un cockpit qui dit quoi faire, pas une galerie de compteurs. Dans l'ordre : ce qui demande une décision, ce qui
 * tombe aujourd'hui, les chiffres qui comptent, les accès rapides — et la tendance seulement quand il y a de quoi la tracer.
 *
 * RÈGLE STRUCTURELLE : cette page ne lit aucune donnée médicale. Elle ne connaît que des abonnements, des contrats, des
 * dossiers commerciaux, des connexions, des questions de support et l'état technique ; aucune requête ne touche les patients,
 * les ordonnances ni les analyses (voir `src/server/services/admin/cockpit.ts`).
 */
export default async function AdminCockpitPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requirePlatformSession();
  const params = await searchParams;
  const period = resolvePeriod(typeof params.periode === "string" ? params.periode : null);

  const [admin, cockpit, supportToAnswer, stockToDecide, visitors, partners, forms, app, dismissed] = await Promise.all([
    prisma.platformAdmin.findUnique({ where: { id: session.admin.id }, select: { firstName: true } }),
    loadCockpit(period),
    countSupportToAnswer(),
    countDepositsNeedingAttention(),
    countSiteVisitors(),
    partnersOverview(),
    listRecentFormSubmissions(8),
    countAppStats().catch(() => null),
    loadAttentionDismissed(),
  ]);

  const firstName = admin?.firstName.trim() || session.admin.fullName.split(" ")[0];
  const cards = attentionCards(cockpit.attention, { supportToAnswer, stockToDecide }).map((card) => ({ ...card, dismissed: isAttentionDismissed(card, dismissed) }));
  const shown = cards.filter((card) => !card.dismissed);
  const total = attentionTotal(shown);
  const urgent = shown.some((card) => card.tone === "danger" && card.count > 0);

  return (
    <>
      <AdminPageHeader
        title={`Bonjour ${firstName}`}
        actions={
          <div className="flex flex-wrap gap-3">
            <PartnersCounter overview={partners} />
            <SiteVisitorsCounter counts={visitors} />
            {app && <AppCounter stats={app} />}
          </div>
        }
        description={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>{formatLongDate(cockpit.now)}</span>
            <span aria-hidden="true" className="text-text-tertiary">
              ·
            </span>
            <span className={cn("inline-flex items-center gap-1.5 font-medium", total === 0 ? "text-success-700 dark:text-success-500" : urgent ? "text-danger-700 dark:text-danger-500" : "text-warning-700 dark:text-warning-500")}>
              <span className="size-2 rounded-full bg-current" aria-hidden="true" />
              {attentionHeadline(total)}
            </span>
          </span>
        }
      />

      <FormsBlock items={forms} now={cockpit.now} />

      <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_400px]">
        <AttentionBlock cards={cards} />
        <TodayBlock items={cockpit.today} now={cockpit.now} />
      </div>

      <FleetKpis kpis={cockpit.kpis} />

      <nav aria-label="Accès rapides" className="space-y-3">
        <h2 className="text-[17px] leading-6 font-semibold tracking-[-0.01em] text-text-primary">Accès rapides</h2>
        <ul className="flex flex-wrap gap-2.5">
          {QUICK_LINKS.map((link) => (
            <li key={link.href}>
              <Link href={link.href} className="inline-flex items-center gap-2 rounded-xl bg-surface-card px-4 py-2.5 text-[13.5px] font-medium text-text-primary shadow-xs ring-1 ring-border-subtle transition-all hover:-translate-y-px hover:ring-brand-300 motion-reduce:transform-none">
                <link.icon className="size-4 text-text-tertiary" aria-hidden="true" />
                {link.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {hasTrend(cockpit.series) ? (
        <PeriodBlock period={period} kpis={cockpit.kpis} series={cockpit.series} />
      ) : (
        <p className="text-[13px] text-text-tertiary">Les courbes d&apos;évolution (revenu, nouveaux abonnements, résiliations) apparaîtront au premier paiement encaissé.</p>
      )}

      <p className="flex items-center justify-center gap-2 pt-2 text-center text-[12px] leading-5 text-text-tertiary">
        <ShieldOff className="size-3.5 shrink-0" aria-hidden="true" />
        Aucun accès aux données médicales : cette console ne lit que des données de compte, d&apos;abonnement et d&apos;activité.
      </p>
    </>
  );
}

const NUMBER = new Intl.NumberFormat("fr-FR");

/** Le compteur des partenaires (17 oct. 2026) : les partenaires actifs, ce qu'ils ont rapporté cette année ; un clic ouvre la liste. */
function PartnersCounter({ overview }: { overview: { active: number; total: number; yearCents: number } }) {
  return (
    <Link href="/admin/partenaires/liste" data-compteur-partenaires="" title="Voir les partenaires et leur rémunération" className="flex items-center gap-3 rounded-2xl bg-surface-card px-4 py-2.5 shadow-xs ring-1 ring-border-subtle transition-all hover:-translate-y-px hover:ring-brand-300 motion-reduce:transform-none">
      <span className="grid size-9 place-items-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-300">
        <Handshake className="size-4" aria-hidden="true" />
      </span>
      <div>
        <p className="text-[24px] leading-7 font-bold tabular-nums text-text-primary">{NUMBER.format(overview.active)}</p>
        <p className="text-[12px] leading-4 text-text-secondary">
          {overview.active > 1 ? "partenaires actifs" : "partenaire actif"}
          {overview.total > overview.active ? ` sur ${NUMBER.format(overview.total)}` : ""} · {(overview.yearCents / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 })} cette année
        </p>
      </div>
    </Link>
  );
}

/** Le compteur des visiteurs du site public : une personne par adresse IP, les visites répétées ne comptent pas deux fois. */
/** L'appli PharmaBoost de l'App Store (fondateur, 2 déc. 2026) : les téléchargements, puis les espaces créés. */
function AppCounter({ stats }: { stats: AppStats }) {
  const today = (count: number) => (count > 0 ? ` · +${NUMBER.format(count)} aujourd’hui` : "");
  return (
    <Link href="/admin/appli" data-compteur-appli="" title={`${NUMBER.format(stats.activeWeek)} téléphone(s) ont ouvert l’appli ces 7 derniers jours`} className="flex items-center gap-3 rounded-2xl bg-surface-card px-4 py-2.5 shadow-xs ring-1 ring-border-subtle transition-all hover:-translate-y-px hover:ring-brand-300 motion-reduce:transform-none">
      <span className="grid size-9 place-items-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-300">
        <Smartphone className="size-4" aria-hidden="true" />
      </span>
      <div className="flex gap-4">
        <div>
          <p className="text-[24px] leading-7 font-bold tabular-nums text-text-primary">{NUMBER.format(stats.downloads)}</p>
          <p className="text-[12px] leading-4 text-text-secondary">{stats.downloads > 1 ? "téléchargements" : "téléchargement"} de l’appli{today(stats.downloadsToday)}</p>
        </div>
        <div>
          <p className="text-[24px] leading-7 font-bold tabular-nums text-text-primary">{NUMBER.format(stats.spaces)}</p>
          <p className="text-[12px] leading-4 text-text-secondary">{stats.spaces > 1 ? "espaces créés" : "espace créé"}{today(stats.spacesToday)}</p>
        </div>
      </div>
    </Link>
  );
}

function SiteVisitorsCounter({ counts }: { counts: SiteVisitorCounts }) {
  return (
    <Link href="/admin/visiteurs" data-compteur-visiteurs="" title="Voir de quelles villes ils viennent" className="flex items-center gap-3 rounded-2xl bg-surface-card px-4 py-2.5 shadow-xs ring-1 ring-border-subtle transition-all hover:-translate-y-px hover:ring-brand-300 motion-reduce:transform-none">
      <span className="grid size-9 place-items-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-300">
        <Eye className="size-4" aria-hidden="true" />
      </span>
      <div>
        <p className="text-[24px] leading-7 font-bold tabular-nums text-text-primary">{NUMBER.format(counts.total)}</p>
        <p className="text-[12px] leading-4 text-text-secondary">
          {counts.total > 1 ? "visiteurs" : "visiteur"} du site{counts.today > 0 ? ` · ${NUMBER.format(counts.today)} aujourd\u2019hui` : ""}
        </p>
      </div>
    </Link>
  );
}
