import { redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { getActiveBusiness } from '@/lib/business';
import { managementGate } from '@/lib/workspace-guard';
import { apiFetch } from '@/lib/api-client';
import { ApiError } from '@/lib/api-error';
import { RestrictedPanel } from '@/components/workspace/restricted-panel';
import { CampaignComposer } from '@/components/communications/campaign-composer';
import { CampaignControls } from '@/components/communications/campaign-controls';
import { PolicyForm } from '@/components/communications/policy-form';
import type { CampaignDto, DeliveryStatsDto, PolicyDto } from '@/lib/communications';
import { LoyaltySubnav } from '../loyalty-subnav';

/**
 * CCP-FINAL-03: Loyalty > Communications. Drafts, audience, preview, recipient estimate, scheduling, cancellation, delivery history and failure reasons.
 * Delivery uses the SYNTHETIC provider only; a customer is never addressed unless consent, suppression, frequency, plan and volume checks pass at delivery time.
 * Fails closed with an explicit "not available" state while the API flag is off.
 */
export default async function LoyaltyCommunicationsPage() {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const blocked = await managementGate();
  if (blocked) return blocked;
  const t = await getTranslations('loyalty.communicationsCentre');
  const ts = await getTranslations('loyalty.rfmSegments.segment');
  const format = await getFormatter();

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

  let campaigns: CampaignDto[];
  let policy: PolicyDto | null;
  try {
    [campaigns, policy] = await Promise.all([
      apiFetch<CampaignDto[]>('/communications/campaigns', { businessId: business.id }),
      apiFetch<PolicyDto | null>('/communications/policy', { businessId: business.id }),
    ]);
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return <RestrictedPanel variant="forbidden" />;
    if (error instanceof ApiError && error.status === 404) return shell(<p role="status" className="rounded-md border p-4 text-sm" data-testid="communications-unavailable">{t('unavailable')}</p>);
    throw error;
  }
  const stamp = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium', timeStyle: 'short', timeZone: business.defaultTimezone });
  const stats = new Map<string, DeliveryStatsDto>();
  await Promise.all(campaigns.filter((c) => c.status !== 'draft').slice(0, 20).map(async (c) => {
    try { stats.set(c.id, (await apiFetch<{ deliveries: DeliveryStatsDto }>(`/communications/campaigns/${c.id}`, { businessId: business.id })).deliveries); } catch { /* history is best-effort */ }
  }));

  return shell(
    <>
      <p className="rounded-md border border-amber-300 bg-amber-50 text-amber-900 p-3 text-sm" role="note" data-testid="communications-notice">{t('syntheticOnly')}</p>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <CampaignComposer />
        <PolicyForm policy={policy} />
      </div>
      <section className="flex flex-col gap-3" aria-label={t('campaigns')}>
        <h2 className="text-lg font-semibold">{t('campaigns')}</h2>
        {campaigns.length === 0 ? <p className="text-sm text-neutral-600">{t('empty')}</p> : (
          <ul className="flex flex-col gap-3">
            {campaigns.map((c) => {
              const s = stats.get(c.id);
              const audience = c.audience.kind === 'all_members' ? t('composer.allMembers') : ts(c.audience.segment as never);
              return (
                <li key={c.id} className="flex flex-col gap-2 rounded-lg border p-4" data-testid="campaign-row">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="font-semibold">{c.name}</h3>
                      <p className="text-xs text-neutral-500">{t(`channel.${c.channel}`)} · {audience}{c.scheduledFor ? ` · ${stamp(c.scheduledFor)}` : ''}</p>
                    </div>
                    <span className="rounded bg-neutral-100 px-2 py-0.5 text-xs font-medium" data-testid="campaign-status">{t(`status.${c.status}`)}</span>
                  </div>
                  {s ? (
                    <p className="text-xs text-neutral-700" data-testid="campaign-delivery">
                      {Object.entries(s.byStatus).map(([k, n]) => `${t(`deliveryStatus.${k}`)}: ${format.number(n)}`).join(' · ') || t('noDeliveries')}
                      {Object.keys(s.blockedBy).length > 0 ? ` — ${Object.entries(s.blockedBy).map(([k, n]) => `${t(`blockReason.${k}`)}: ${format.number(n)}`).join(', ')}` : ''}
                    </p>
                  ) : null}
                  <CampaignControls id={c.id} status={c.status} timezone={business.defaultTimezone} />
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>,
  );
}
