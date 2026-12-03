/** CONT-18: shape of GET /loyalty-analytics/summary. Money is decimal text (never a float); every figure group carries its basis. */
export interface AnalyticsCell { key: string; customers: number; total: string }
export interface AnalyticsBreakdown { basis: 'verified'; withheld: boolean; cells: AnalyticsCell[] }
export interface AnalyticsEstimate { basis: 'estimate'; value: string; assumption: string }
export interface LoyaltyAnalyticsDto {
  period: { from: string; to: string; inProgress: boolean };
  scope: 'business' | 'branch';
  verified: {
    basis: 'verified'; confirmedPurchases: number; confirmedCustomers: number; confirmedTotal: string;
    excludedRefunded: { purchases: number; total: string }; excludedReversed: { purchases: number; total: string };
  };
  estimates: { averageConfirmedPerCustomer: AnalyticsEstimate | null; projectedPeriodConfirmedTotal: AnalyticsEstimate | null };
  engagement: { basis: 'engagement'; countsAsSale: false; qrScans: number; checkIns: number; note: string } | null;
  byBranch: AnalyticsBreakdown;
  byChannel: AnalyticsBreakdown;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Period from `from`/`to` calendar days (UTC, `to` inclusive). Defaults to the last 30 days. Invalid input falls back to the default. */
export function resolvePeriod(from: string | undefined, to: string | undefined, now: Date): { from: Date; to: Date; fromDay: string; toDay: string } {
  const day = (d: Date) => d.toISOString().slice(0, 10);
  const parse = (s: string | undefined) => (s && DAY.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) ? new Date(`${s}T00:00:00Z`) : null);
  const f = parse(from);
  const t = parse(to);
  if (f && t && f <= t && (t.getTime() - f.getTime()) / 86_400_000 < 366) {
    return { from: f, to: new Date(t.getTime() + 86_400_000), fromDay: day(f), toDay: day(t) };
  }
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  const start = new Date(end.getTime() - 30 * 86_400_000);
  return { from: start, to: end, fromDay: day(start), toDay: day(new Date(end.getTime() - 86_400_000)) };
}
