import { redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { getActiveBusiness } from '@/lib/business';
import { managementGate } from '@/lib/workspace-guard';
import { apiFetch } from '@/lib/api-client';
import { ApiError } from '@/lib/api-error';
import { RestrictedPanel } from '@/components/workspace/restricted-panel';
import { IntegrationControls } from '@/components/integrations/integration-controls';
import type { IntegrationDto, IntegrationEventDto } from '@/lib/integrations';
import { LoyaltySubnav } from '../loyalty-subnav';

/**
 * CCP-FINAL-05: Loyalty > Integrations. Catalogue, connection state, credential REFERENCE NAMES (never secrets), synthetic connection testing, health, failure history and
 * revocation. Real provider activation is not offered: a paid provider needs the platform Owner. Fails closed with an explicit "not available" state while the API flag is off.
 */
export default async function LoyaltyIntegrationsPage() {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const blocked = await managementGate();
  if (blocked) return blocked;
  const t = await getTranslations('loyalty.integrationsCentre');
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

  let items: IntegrationDto[];
  try {
    items = await apiFetch<IntegrationDto[]>('/integrations', { businessId: business.id });
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return <RestrictedPanel variant="forbidden" />;
    if (error instanceof ApiError && error.status === 404) return shell(<p role="status" className="rounded-md border p-4 text-sm" data-testid="integrations-unavailable">{t('unavailable')}</p>);
    throw error;
  }
  const stamp = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium', timeStyle: 'short', timeZone: business.defaultTimezone });
  const histories = new Map<string, IntegrationEventDto[]>();
  await Promise.all(items.filter((i) => i.state !== 'not_connected' || i.health.recentFailures > 0).map(async (i) => {
    try { histories.set(i.providerId, (await apiFetch<IntegrationEventDto[]>(`/integrations/${i.providerId}/history`, { businessId: business.id })).slice(0, 10)); } catch { histories.set(i.providerId, []); }
  }));

  return shell(
    <>
      <p className="rounded-md border border-amber-300 bg-amber-50 text-amber-900 p-3 text-sm" role="note" data-testid="integrations-notice">{t('realProvidersOff')}</p>
      <ul className="flex flex-col gap-4">
        {items.map((i) => {
          const history = histories.get(i.providerId) ?? [];
          return (
            <li key={i.providerId} className="flex flex-col gap-3 rounded-lg border p-4" data-testid="integration-row">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="font-semibold">{i.label}</h2>
                  <p className="text-xs text-neutral-500">{[i.paid ? t('paid') : t('free'), i.sendsMessages ? t('sendsMessages') : null, i.movesMoney ? t('blockedMoney') : null].filter(Boolean).join(' · ')}</p>
                </div>
                <span className="rounded bg-neutral-100 px-2 py-0.5 text-xs font-medium" data-testid="integration-state">{t(`state.${i.state}`)}</span>
              </div>
              <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
                <div><dt className="text-neutral-500">{t('credentialRef')}</dt><dd dir="ltr" className="text-start">{i.credentialRef ?? t('none')}</dd></div>
                <div><dt className="text-neutral-500">{t('health')}</dt><dd data-testid="integration-health">{t(`healthStatus.${i.health.status}`)}{i.health.lastTestAt ? ` · ${stamp(i.health.lastTestAt)}` : ''}</dd></div>
                <div><dt className="text-neutral-500">{t('recentFailures')}</dt><dd>{format.number(i.health.recentFailures)}</dd></div>
              </dl>
              {i.movesMoney ? <p className="text-xs text-neutral-600">{t('moneyBlocked')}</p> : <IntegrationControls integration={i} />}
              {history.length > 0 ? (
                <details className="text-sm">
                  <summary className="cursor-pointer text-neutral-700">{t('historyTitle')}</summary>
                  <ul className="mt-2 flex flex-col gap-1" data-testid="integration-history">
                    {history.map((e, n) => (
                      <li key={`${e.createdAt}-${n}`} className="flex flex-wrap justify-between gap-2 rounded border p-2 text-xs">
                        <span>{t(`event.${e.kind}`)} · {e.outcome === 'ok' ? t('outcome.ok') : t('outcome.failed')} · {e.detail}</span>
                        <span className="text-neutral-500">{stamp(e.createdAt)}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </li>
          );
        })}
      </ul>
    </>,
  );
}
