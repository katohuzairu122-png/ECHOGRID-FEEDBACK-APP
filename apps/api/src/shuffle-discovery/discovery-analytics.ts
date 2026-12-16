import type { CommunityFigure } from '@echo-grid-feedback/shared-types';
import { DISCOVERY_MODE_LIST, type RankingMode } from './ranking';

/**
 * TSH-R08: aggregated discovery analytics for a business. Pure suppression rules; the SQL lives in DiscoveryService.
 *
 * Privacy contract (same governance as the Business Community insights, minimum group size reused from `resolveMinimumGroupSize`, floor 10):
 *  - every figure is an AGGREGATE over distinct customers; no customer, exposure or follow row is ever returned;
 *  - the whole result is suppressed when fewer than k distinct customers saw the business in the window;
 *  - each secondary figure (opened, followed, per-mode reach) is suppressed individually when its own distinct-customer group is smaller than k,
 *    so a small subgroup cannot be inferred from a shown total;
 *  - a follow is counted as a conversion only when it happened within CONVERSION_WINDOW_DAYS after the customer was shown the business.
 * Nothing here is a reward, prize or paid-ranking input.
 */
export const DISCOVERY_ANALYTICS_RANGES = [7, 30, 90] as const;
export type DiscoveryAnalyticsRange = (typeof DISCOVERY_ANALYTICS_RANGES)[number];
export const CONVERSION_WINDOW_DAYS = 7;

export interface RawDiscoveryCounts {
  /** Distinct customers shown the business in the window. */
  reach: number;
  /** Total exposures (a customer can be shown the business more than once). */
  impressions: number;
  /** Distinct customers who opened the profile from a suggestion. */
  openedCustomers: number;
  /** Distinct customers who followed within the conversion window after an exposure. */
  followedCustomers: number;
  byMode: Record<RankingMode, number>;
}

export interface BasicDiscoveryAnalytics { rangeDays: DiscoveryAnalyticsRange; minimumGroupSize: number; reach: CommunityFigure; impressions: CommunityFigure }
export interface AdvancedDiscoveryAnalytics extends BasicDiscoveryAnalytics {
  opened: CommunityFigure; followed: CommunityFigure;
  /** Whole-percent conversion (followed / reach); shown only when both figures are shown. */
  followRatePercent: CommunityFigure;
  byMode: Record<RankingMode, CommunityFigure>;
  conversionWindowDays: number;
}

const shown = (value: number): CommunityFigure => ({ state: 'shown', value });
const SUPPRESSED: CommunityFigure = { state: 'suppressed' };
const gate = (n: number, k: number): CommunityFigure => (n >= k ? shown(n) : SUPPRESSED);

export const normalizeDiscoveryRange = (v: unknown): DiscoveryAnalyticsRange => {
  const n = Number(v);
  return (DISCOVERY_ANALYTICS_RANGES as readonly number[]).includes(n) ? (n as DiscoveryAnalyticsRange) : 30;
};

export function summarizeBasic(raw: RawDiscoveryCounts, rangeDays: DiscoveryAnalyticsRange, k: number): BasicDiscoveryAnalytics {
  const groupOk = raw.reach >= k;
  return { rangeDays, minimumGroupSize: k, reach: gate(raw.reach, k), impressions: groupOk ? shown(raw.impressions) : SUPPRESSED };
}

export function summarizeAdvanced(raw: RawDiscoveryCounts, rangeDays: DiscoveryAnalyticsRange, k: number): AdvancedDiscoveryAnalytics {
  const basic = summarizeBasic(raw, rangeDays, k);
  const groupOk = raw.reach >= k;
  const opened = groupOk ? gate(raw.openedCustomers, k) : SUPPRESSED;
  const followed = groupOk ? gate(raw.followedCustomers, k) : SUPPRESSED;
  const byMode = Object.fromEntries(DISCOVERY_MODE_LIST.map((m) => [m, groupOk ? gate(raw.byMode[m] ?? 0, k) : SUPPRESSED])) as Record<RankingMode, CommunityFigure>;
  return {
    ...basic, opened, followed, byMode, conversionWindowDays: CONVERSION_WINDOW_DAYS,
    followRatePercent: followed.state === 'shown' && basic.reach.state === 'shown' && basic.reach.value > 0 ? shown(Math.round((followed.value / basic.reach.value) * 100)) : SUPPRESSED,
  };
}
