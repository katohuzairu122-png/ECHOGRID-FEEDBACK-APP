import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { ApiError, apiFetch } from '@/lib/api-client';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { MetricPanel } from '@/components/ds/metric-panel';
import { FigureText, figureOf, type Figure } from '@/components/ds/state';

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

const ATTENTION_KEYS = new Set(['accountReports', 'verifications', 'postsAwaiting', 'contentReports']);
const PLATFORM_KEYS = ['businesses', 'activeBusinesses', 'customers', 'restricted', 'subscriptions', 'billingAttention'] as const;
const ATTENTION_ORDER = ['verifications', 'accountReports', 'contentReports', 'postsAwaiting'] as const;

/**
 * ADMIN-UX-01C / GLOBAL-UX-02E: grouped operational metrics (one panel) and the actionable items needing attention (one list). A figure is shown only
 * when the API returned it; a failed read shows every figure as unavailable (a dash), never as zero. A group the API omitted for this role is not shown
 * (the role may not see it), which is distinct from unavailable. Confirmed zeros come straight from the aggregate queries over the authoritative tables.
 */
export async function CommandCentreStats() {
  const t = await getTranslations('platform.console.cc');
  let summary: CommandCentreSummary | null = null;
  try {
    summary = parseSummary(await apiFetch<unknown>('/platform/command-centre/summary', { cache: 'no-store' }));
  } catch (error) {
    rethrowControlFlow(error);
    if (!(error instanceof ApiError)) throw error;
  }
  const tiles = new Map((summary ? tilesFor(summary) : []).map((tile) => [tile.key, tile]));
  const hrefs: Record<string, string> = { businesses: '/platform/businesses', activeBusinesses: '/platform/businesses', customers: '/platform/customers', restricted: '/platform/customers', subscriptions: '/platform/billing', billingAttention: '/platform/billing', accountReports: '/platform/customers/reports', verifications: '/platform/business-verifications', postsAwaiting: '/platform/network-moderation', contentReports: '/platform/network-moderation/reports' };
  const figureFor = (key: string): Figure => {
    const tile = tiles.get(key);
    return tile ? figureOf(tile.value) : { state: 'unavailable' };
  };
  // Failed read: show the full admin set as unavailable. Successful read: show only what the API returned for this role.
  const visible = (keys: readonly string[]) => keys.filter((k) => !summary || tiles.has(k));
  const labels = { unavailable: t('unavailable') };
  const platformItems = visible(PLATFORM_KEYS).map((key) => ({ key, label: t(key as 'businesses'), figure: figureFor(key), href: tiles.get(key)?.href ?? hrefs[key]! }));
  const attention = visible(ATTENTION_ORDER).filter((k) => ATTENTION_KEYS.has(k));
  return (
    <div className="flex flex-col gap-3" data-testid="command-centre-stats">
      {platformItems.length > 0 && (
        <MetricPanel id="cc-title" title={t('title')} items={platformItems} stateLabels={labels} note={!summary ? <p role="status" data-testid="command-centre-unavailable">{t('unavailable')}</p> : null} />
      )}
      {attention.length > 0 && (
        <section aria-labelledby="cc-attention" data-testid="attention-list">
          <h2 id="cc-attention" className="mb-1 text-[length:var(--ds-h2)] font-semibold">{t('attentionTitle')}</h2>
          <ul className="divide-y divide-neutral-200 rounded-[var(--ds-radius)] border border-neutral-200">
            {attention.map((key) => (
              <li key={key}>
                <Link href={tiles.get(key)?.href ?? hrefs[key]!} data-testid={`stat-${key}`} className="flex min-h-[var(--ds-control)] items-center justify-between gap-3 px-3 text-[length:var(--ds-text-body)] hover:bg-current/5 focus-visible:outline-[length:2px] focus-visible:outline-offset-[-2px] focus-visible:outline-brand-600">
                  <span className="min-w-0">{t(key as 'verifications')}</span>
                  <span className="flex items-center gap-2 font-semibold"><FigureText figure={figureFor(key)} labels={labels} /><span aria-hidden="true" className="opacity-60">›</span></span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
