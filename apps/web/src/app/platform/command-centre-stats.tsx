import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { ApiError, apiFetch } from '@/lib/api-client';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';

/** PCC-04: the API's aggregate summary (counts only). Every group is optional because the API returns only what the caller's role may see. */
export interface CommandCentreSummary {
  generatedAt: string;
  businesses: { total: number; active: number; suspended: number; archived: number };
  subscriptions?: { active: number; trialing: number; attention: number };
  customers?: { total: number; restricted: number };
  attention?: { openAccountReports: number; businessVerificationsToReview: number; networkPostsAwaitingReview: number; openContentReports: number };
}

export interface StatTile { key: string; value: number; href: string; labelKey: string }

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;

/** Accepts only the documented shape; anything else is "unavailable", never a fabricated zero. */
export function parseSummary(value: unknown): CommandCentreSummary | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, Record<string, unknown> | string | undefined>;
  const b = v.businesses as Record<string, unknown> | undefined;
  if (typeof v.generatedAt !== 'string' || !b || !isCount(b.total) || !isCount(b.active) || !isCount(b.suspended) || !isCount(b.archived)) return null;
  const group = <T extends string>(g: unknown, keys: readonly T[]): Record<T, number> | undefined | null => {
    if (g === undefined) return undefined;
    if (!g || typeof g !== 'object') return null;
    const o = g as Record<string, unknown>;
    return keys.every((k) => isCount(o[k])) ? (Object.fromEntries(keys.map((k) => [k, o[k] as number])) as Record<T, number>) : null;
  };
  const subscriptions = group(v.subscriptions, ['active', 'trialing', 'attention'] as const);
  const customers = group(v.customers, ['total', 'restricted'] as const);
  const attention = group(v.attention, ['openAccountReports', 'businessVerificationsToReview', 'networkPostsAwaitingReview', 'openContentReports'] as const);
  if (subscriptions === null || customers === null || attention === null) return null;
  return {
    generatedAt: v.generatedAt as string, businesses: { total: b.total, active: b.active, suspended: b.suspended, archived: b.archived },
    ...(subscriptions ? { subscriptions } : {}), ...(customers ? { customers } : {}), ...(attention ? { attention } : {}),
  };
}

export function tilesFor(s: CommandCentreSummary): StatTile[] {
  const tiles: StatTile[] = [
    { key: 'businesses', value: s.businesses.total, href: '/platform/businesses', labelKey: 'businesses' },
    { key: 'activeBusinesses', value: s.businesses.active, href: '/platform/businesses', labelKey: 'activeBusinesses' },
  ];
  if (s.customers) tiles.push({ key: 'customers', value: s.customers.total, href: '/platform/customers', labelKey: 'customers' }, { key: 'restricted', value: s.customers.restricted, href: '/platform/customers', labelKey: 'restricted' });
  if (s.subscriptions) tiles.push({ key: 'subscriptions', value: s.subscriptions.active, href: '/platform/billing', labelKey: 'subscriptions' }, { key: 'billingAttention', value: s.subscriptions.attention, href: '/platform/billing', labelKey: 'billingAttention' });
  if (s.attention) {
    tiles.push(
      { key: 'accountReports', value: s.attention.openAccountReports, href: '/platform/customers', labelKey: 'accountReports' },
      { key: 'verifications', value: s.attention.businessVerificationsToReview, href: '/platform/business-verifications', labelKey: 'verifications' },
      { key: 'postsAwaiting', value: s.attention.networkPostsAwaitingReview, href: '/platform/network-moderation', labelKey: 'postsAwaiting' },
      { key: 'contentReports', value: s.attention.openContentReports, href: '/platform/network-moderation/reports', labelKey: 'contentReports' },
    );
  }
  return tiles;
}

export async function CommandCentreStats() {
  const t = await getTranslations('platform.console.cc');
  let summary: CommandCentreSummary | null = null;
  try {
    summary = parseSummary(await apiFetch<unknown>('/platform/command-centre/summary', { cache: 'no-store' }));
  } catch (error) {
    rethrowControlFlow(error);
    if (!(error instanceof ApiError)) throw error;
  }
  return (
    <section aria-labelledby="cc-title" data-testid="command-centre-stats">
      <h2 id="cc-title" className="text-base font-semibold text-neutral-900">{t('title')}</h2>
      {summary ? (
        <ul className="mt-2 grid grid-cols-3 gap-2 lg:grid-cols-6">
          {tilesFor(summary).map((tile) => (
            <li key={tile.key}>
              <Link href={tile.href} data-testid={`stat-${tile.key}`} className="block min-h-11 rounded-lg border border-neutral-200 px-2 py-2 hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600">
                <span className="block text-xl font-semibold leading-tight text-neutral-900">{tile.value}</span>
                <span className="block text-xs text-neutral-600">{t(tile.labelKey as 'businesses')}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p role="status" className="mt-2 text-sm text-neutral-600" data-testid="command-centre-unavailable">{t('unavailable')}</p>
      )}
    </section>
  );
}
