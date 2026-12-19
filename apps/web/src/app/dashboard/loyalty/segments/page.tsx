import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { getActiveBusiness } from '@/lib/business';
import { managementGate } from '@/lib/workspace-guard';
import { apiFetch } from '@/lib/api-client';
import { ApiError } from '@/lib/api-error';
import { RestrictedPanel } from '@/components/workspace/restricted-panel';
import { RfmConfigForm } from '@/components/rfm/rfm-config-form';
import { RfmLifecycle } from '@/components/rfm/rfm-lifecycle';
import { isSegment, sortedSegments, type RfmConfigRowDto, type RfmSegmentsDto } from '@/lib/rfm';
import { LoyaltySubnav } from '../loyalty-subnav';

/**
 * CONT-11: Loyalty > Segments. Customer segmentation (RFM) from CONFIRMED purchases only; a QR scan is never a purchase. Segmentation exists only under the
 * business's own ACTIVE configuration; there are no default thresholds. Members shown are this business's own customers (no contact details).
 */
export default async function LoyaltySegmentsPage({ searchParams }: { searchParams: Promise<{ segment?: string }> }) {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const blocked = await managementGate();
  if (blocked) return blocked;
  const t = await getTranslations('loyalty.rfmSegments');
  const format = await getFormatter();
  const { segment: rawSegment } = await searchParams;
  const segment = isSegment(rawSegment) ? rawSegment : undefined;

  const shell = (body: React.ReactNode) => (
    <div className="flex flex-col gap-6">
      <header>
        <p data-business-eyebrow="" className="text-sm text-neutral-500">{business.name}</p>
        <h1 className="text-2xl font-semibold text-neutral-900">{t('title')}</h1>
        <p className="text-sm text-neutral-600">{t('subtitle')}</p>
      </header>
      <LoyaltySubnav />
      {body}
    </div>
  );

  let configs: RfmConfigRowDto[];
  try {
    configs = await apiFetch<RfmConfigRowDto[]>('/customer-intelligence/rfm/configs', { businessId: business.id });
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return <RestrictedPanel variant="forbidden" />;
    // The API answers 404 while CUSTOMER_INTELLIGENCE_ENABLED is off: fail closed with an explicit "not available" state.
    if (error instanceof ApiError && error.status === 404) return shell(<p role="status" className="rounded-md border p-4 text-sm" data-testid="rfm-unavailable">{t('unavailable')}</p>);
    throw error;
  }

  const active = configs.find((c) => c.status === 'active');
  let data: RfmSegmentsDto | null = null;
  if (active) {
    try {
      data = await apiFetch<RfmSegmentsDto>(`/customer-intelligence/rfm/segments${segment ? `?segment=${segment}&limit=50` : ''}`, { businessId: business.id });
    } catch (error) {
      if (!(error instanceof ApiError && (error.status === 409 || error.status === 422))) throw error;
    }
  }
  const stamp = (iso: string | null) => (iso ? format.dateTime(new Date(iso), { dateStyle: 'medium' }) : '-');

  return shell(
    <>
      <section aria-labelledby="rfm-dist" className="flex flex-col gap-3">
        <h2 id="rfm-dist" className="text-lg font-semibold">{t('distribution')}</h2>
        {!active ? (
          <p role="status" className="rounded-md border p-4 text-sm" data-testid="rfm-not-configured">{t('notConfigured')}</p>
        ) : !data ? (
          <p role="status" className="rounded-md border p-4 text-sm" data-testid="rfm-too-large">{t('tooLarge')}</p>
        ) : (
          <>
            <p className="text-xs text-neutral-500">{t('asOf', { date: format.dateTime(new Date(data.distribution.asOf), { dateStyle: 'medium', timeStyle: 'short' }) })} · {t('measured')}</p>
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5" data-testid="rfm-counts">
              {sortedSegments(data.distribution.counts).map((r) => (
                <li key={r.segment} className="rounded-md border p-3">
                  <Link href={`/dashboard/loyalty/segments?segment=${r.segment}`} aria-current={segment === r.segment ? 'true' : undefined} className="text-sm font-medium">{t(`segment.${r.segment}`)}</Link>
                  <p className="text-xl font-semibold"><bdi>{r.count}</bdi></p>
                </li>
              ))}
            </ul>
            {segment ? (
              <div className="overflow-x-auto" data-testid="rfm-members">
                <h3 className="text-base font-medium">{t('members', { segment: t(`segment.${segment}`) })}</h3>
                {data.members.length === 0 ? <p className="text-sm">{t('noMembers')}</p> : (
                  <table className="w-full text-sm">
                    <caption className="sr-only">{t('members', { segment: t(`segment.${segment}`) })}</caption>
                    <thead><tr><th scope="col" className="p-2 text-start">{t('col.customer')}</th><th scope="col" className="p-2 text-start">{t('col.recency')}</th><th scope="col" className="p-2 text-start">{t('col.frequency')}</th><th scope="col" className="p-2 text-start">{t('col.spend')}</th></tr></thead>
                    <tbody>
                      {data.members.map((m) => (
                        <tr key={m.membershipId} className="border-t">
                          <td className="p-2" dir="ltr"><bdi>{m.customerId.slice(0, 8)}</bdi></td>
                          <td className="p-2">{m.result.recencyDays === null ? '-' : t('days', { n: m.result.recencyDays })}</td>
                          <td className="p-2"><bdi>{m.result.frequency}</bdi></td>
                          <td className="p-2" dir="ltr"><bdi>{m.result.monetary}</bdi></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            ) : null}
          </>
        )}
      </section>

      <section aria-labelledby="rfm-versions" className="flex flex-col gap-3">
        <h2 id="rfm-versions" className="text-lg font-semibold">{t('versions')}</h2>
        {configs.length === 0 ? <p className="text-sm" data-testid="rfm-no-versions">{t('noVersions')}</p> : (
          <ul className="flex flex-col gap-2" data-testid="rfm-versions-list">
            {configs.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
                <span>{t('version', { n: c.version })} · {t(`status.${c.status}`)} · {t('created', { date: stamp(c.createdAt) })}{c.activatedAt ? ` · ${t('activated', { date: stamp(c.activatedAt) })}` : ''}{c.archivedAt ? ` · ${t('archivedOn', { date: stamp(c.archivedAt) })}` : ''}</span>
                <RfmLifecycle configId={c.id} status={c.status} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <RfmConfigForm />
    </>,
  );
}
