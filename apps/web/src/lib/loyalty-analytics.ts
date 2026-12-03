/** CONT-18: shape of GET /loyalty-analytics/summary. Money is decimal text (never a float); every figure group carries its basis. */
export interface AnalyticsCell { key: string; customers: number; total: string }
export interface AnalyticsBreakdown { basis: 'verified'; withheld: boolean; cells: AnalyticsCell[] }
export interface AnalyticsEstimate { basis: 'estimate'; value: string; assumption: string }
export interface LoyaltyAnalyticsDto {
  period: { from: string; to: string; inProgress: boolean; timezone: string; localDays: number | null };
  scope: 'business' | 'branch';
  verified: {
    basis: 'verified'; confirmedPurchases: number; confirmedCustomers: number; confirmedTotal: string;
    excludedRefunded: { purchases: number; total: string }; excludedReversed: { purchases: number; total: string };
  };
  estimates: { averageConfirmedPerCustomer: AnalyticsEstimate | null; projectedPeriodConfirmedTotal: AnalyticsEstimate | null };
  engagement: { basis: 'engagement'; countsAsSale: false; qrScans: number | null; checkIns: number | null; unavailable: ('qrScans' | 'checkIns')[]; note: string } | null;
  byBranch: AnalyticsBreakdown;
  byChannel: AnalyticsBreakdown;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The local calendar day (YYYY-MM-DD) of `now` in an IANA time zone. Falls back to UTC for an unknown zone. */
export function localDayOf(now: Date, timeZone: string): string {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now); }
  catch { return now.toISOString().slice(0, 10); }
}

const shiftDay = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * The reporting period as LOCAL calendar days in the business time zone (the server turns them into the exact UTC interval, so DST and local midnight are handled
 * there). `to` is inclusive. Defaults to the last 30 local days ending today. Invalid, reversed or over-long input falls back to the default.
 */
export function resolvePeriod(from: string | undefined, to: string | undefined, now: Date, timeZone = 'UTC'): { fromDay: string; toDay: string } {
  const valid = (s: string | undefined): s is string => !!s && DAY.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
  if (valid(from) && valid(to) && from <= to && (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 < 366) return { fromDay: from, toDay: to };
  const today = localDayOf(now, timeZone);
  return { fromDay: shiftDay(today, -29), toDay: today };
}
