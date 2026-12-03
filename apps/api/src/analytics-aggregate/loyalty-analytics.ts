/**
 * CONT-18 — loyalty analytics that never blur an estimate with a verified figure (pure; no I/O, clock, environment or database).
 *
 * Every figure carries its `basis`:
 *  - 'verified'  : computed only from purchase events whose paymentStatus is 'confirmed'; exact integer thousandths (bigint), no floating point.
 *  - 'estimate'  : a projection or derivation; always carries the stated assumption so no reader can mistake it for a recorded fact.
 *  - 'engagement': interest signals (QR scans, kiosk check-ins). A scan or check-in is NEVER a sale: `countsAsSale` is the literal false and no
 *                  engagement figure is ever added to, or compared as, revenue.
 * Refunded and reversed events are reported separately and excluded from verified revenue (not netted, so nothing is guessed about which sale they undo).
 * Breakdowns reuse the privacy aggregator with a caller-supplied minimum cell size; output never contains a customer identifier.
 */
import { aggregate, type AggregateCell } from './privacy-aggregate';
import { toMilli } from '../loyalty/money-storage';

export type PaymentStatus = 'confirmed' | 'refunded' | 'reversed';

export interface PurchaseFact {
  readonly customerId: string;
  readonly branchId: string | null;
  readonly channel: string;
  readonly paymentStatus: PaymentStatus;
  /** Decimal text, at most three decimals. */
  readonly amount: string;
}

/** A count the platform does not record is passed as null: it is reported as unavailable, never as zero. */
export interface EngagementCounts { readonly qrScans: number | null; readonly checkIns: number | null }

export interface PeriodContext {
  /** Whole days of the reporting period that have already elapsed, and the period's total whole days. Both caller-supplied (this module has no clock). */
  readonly elapsedDays: number;
  readonly periodDays: number;
}

export interface VerifiedFigures {
  readonly basis: 'verified';
  readonly confirmedPurchases: number;
  readonly confirmedCustomers: number;
  readonly confirmedTotalMilli: bigint;
  readonly excludedRefunded: { readonly purchases: number; readonly totalMilli: bigint };
  readonly excludedReversed: { readonly purchases: number; readonly totalMilli: bigint };
}

export interface EstimateFigure { readonly basis: 'estimate'; readonly valueMilli: bigint; readonly assumption: string }

export interface EngagementFigures { readonly basis: 'engagement'; readonly countsAsSale: false; readonly qrScans: number | null; readonly checkIns: number | null; readonly unavailable: readonly ('qrScans' | 'checkIns')[]; readonly note: string }

export interface Breakdown { readonly basis: 'verified'; readonly withheld: boolean; readonly cells: readonly AggregateCell[] }

export interface LoyaltyAnalytics {
  readonly verified: VerifiedFigures;
  readonly estimates: { readonly averageConfirmedPerCustomer: EstimateFigure | null; readonly projectedPeriodConfirmedTotal: EstimateFigure | null };
  readonly engagement: EngagementFigures | null;
  readonly byBranch: Breakdown;
  readonly byChannel: Breakdown;
}

export class LoyaltyAnalyticsInputError extends Error {}

const NO_BRANCH = 'unassigned';

function breakdown(facts: readonly PurchaseFact[], dimension: (f: PurchaseFact) => string, minCellSize: number, maxTopSharePercent: number | undefined): Breakdown {
  const result = aggregate(facts.map((f) => ({ customerId: f.customerId, dimension: dimension(f), amount: f.amount })), minCellSize, { maxTopSharePercent });
  return { basis: 'verified', withheld: result.withheld, cells: result.cells };
}

export function summariseLoyaltyAnalytics(
  facts: readonly PurchaseFact[],
  options: { readonly minCellSize: number; readonly maxTopSharePercent?: number | undefined; readonly engagement?: EngagementCounts | undefined; readonly period?: PeriodContext | undefined },
): LoyaltyAnalytics {
  const confirmed: PurchaseFact[] = [];
  const refunded = { purchases: 0, totalMilli: 0n };
  const reversed = { purchases: 0, totalMilli: 0n };
  for (const f of facts) {
    const milli = toMilli(f.amount);
    if (f.paymentStatus === 'confirmed') confirmed.push(f);
    else if (f.paymentStatus === 'refunded') { refunded.purchases += 1; refunded.totalMilli += milli; }
    else if (f.paymentStatus === 'reversed') { reversed.purchases += 1; reversed.totalMilli += milli; }
    else throw new LoyaltyAnalyticsInputError('Unknown payment status.');
  }

  const customers = new Set(confirmed.map((f) => f.customerId));
  const total = confirmed.reduce((sum, f) => sum + toMilli(f.amount), 0n);
  const verified: VerifiedFigures = {
    basis: 'verified', confirmedPurchases: confirmed.length, confirmedCustomers: customers.size, confirmedTotalMilli: total,
    excludedRefunded: refunded, excludedReversed: reversed,
  };

  const average: EstimateFigure | null = customers.size > 0
    ? { basis: 'estimate', valueMilli: total / BigInt(customers.size), assumption: 'Confirmed total divided by distinct confirmed customers, rounded down to the nearest thousandth.' }
    : null;

  const p = options.period;
  let projected: EstimateFigure | null = null;
  if (p) {
    if (!Number.isInteger(p.elapsedDays) || !Number.isInteger(p.periodDays) || p.elapsedDays < 1 || p.periodDays < p.elapsedDays) {
      throw new LoyaltyAnalyticsInputError('Period needs whole days with 1 <= elapsedDays <= periodDays.');
    }
    projected = {
      basis: 'estimate', valueMilli: (total * BigInt(p.periodDays)) / BigInt(p.elapsedDays),
      assumption: `Linear run-rate: the confirmed total so far (${p.elapsedDays} of ${p.periodDays} days) scaled to the full period. A projection, not a recorded figure.`,
    };
  }

  const e = options.engagement;
  const bad = (n: number | null) => n !== null && (!Number.isInteger(n) || n < 0);
  if (e && (bad(e.qrScans) || bad(e.checkIns))) throw new LoyaltyAnalyticsInputError('Engagement counts must be non-negative integers or null (unavailable).');
  const engagement: EngagementFigures | null = e
    ? {
      basis: 'engagement', countsAsSale: false, qrScans: e.qrScans, checkIns: e.checkIns,
      unavailable: [...(e.qrScans === null ? (['qrScans'] as const) : []), ...(e.checkIns === null ? (['checkIns'] as const) : [])],
      note: 'Scans and check-ins show interest or a visit. They are not purchases and are never included in sales figures. A figure marked unavailable is not recorded by the platform, not zero.',
    }
    : null;

  return {
    verified,
    estimates: { averageConfirmedPerCustomer: average, projectedPeriodConfirmedTotal: projected },
    engagement,
    byBranch: breakdown(confirmed, (f) => f.branchId ?? NO_BRANCH, options.minCellSize, options.maxTopSharePercent),
    byChannel: breakdown(confirmed, (f) => f.channel, options.minCellSize, options.maxTopSharePercent),
  };
}
