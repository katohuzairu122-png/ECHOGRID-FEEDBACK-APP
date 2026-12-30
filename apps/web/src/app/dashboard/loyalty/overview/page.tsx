import Link from 'next/link';
import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { getActiveBusiness } from '@/lib/business';
import { managementGate } from '@/lib/workspace-guard';
import { canConfigureProgramme, getMyAccess } from '@/lib/permissions';
import { apiFetch } from '@/lib/api-client';
import type { ProgrammesOverviewDto } from '@/lib/loyalty-programmes';
import { RestrictedPanel } from '@/components/workspace/restricted-panel';
import { LoyaltySubnav, loyaltySections } from '../loyalty-subnav';

/** A background read, using the existing programme endpoint. No configuration details or synthetic counts. */
async function ProgrammeSummary({ businessId }: { businessId: string }) {
  const [t, unavailable, overview] = await Promise.all([
    getTranslations('loyalty.programmes'), getTranslations('loyalty.loyaltyAnalytics'),
    apiFetch<ProgrammesOverviewDto>('/loyalty/programmes', { businessId }).catch(() => null),
  ]);
  if (!overview) return <p role="status" className="rounded-lg border p-4">{unavailable('metricUnavailable')}</p>;
  const active = overview.programmes.find((p) => p.status === 'active');
  return <section className="rounded-lg border p-4" aria-label={t('title')}>
    <h2 className="font-semibold">{active ? t(`types.${active.type}.name`) : t('none.title')}</h2>
    {active ? <p className="text-sm">{t('status.active')}</p> : null}
  </section>;
}

/** Lightweight loyalty-specific overview: navigation streams before the optional programme summary. */
export default async function LoyaltyOverviewPage() {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const blocked = await managementGate();
  if (blocked) return blocked;
  const access = await getMyAccess();
  if (!access.permissions.has('loyalty:accounts:view')) return <RestrictedPanel variant="forbidden" />;
  const t = await getTranslations('loyalty.staff.subnav');
  const sections = loyaltySections(access).filter((section) => section.key !== 'sectionOverview');
  return (
    <section className="flex flex-col gap-4" data-testid="loyalty-overview">
      <h1 className="text-2xl font-semibold">{t('sectionOverview')}</h1>
      <LoyaltySubnav />
      {canConfigureProgramme(access) ? <Suspense fallback={<p role="status" aria-busy="true">{(await getTranslations('common.workspace'))('loading')}</p>}><ProgrammeSummary businessId={business.id} /></Suspense> : null}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {sections.map((section) => (
          <Link key={section.href} href={section.href} className="flex min-h-16 min-w-0 items-center justify-between gap-3 rounded-[var(--ds-radius)] border border-neutral-300 p-4 focus-visible:outline-2 focus-visible:outline-brand-600">
            <span className="min-w-0 break-words font-medium">{t(section.key)}</span>
            <span aria-hidden="true" className="shrink-0 rtl:rotate-180">›</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
