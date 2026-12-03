import { describe, expect, it } from 'vitest';
import { summariseLoyaltyAnalytics, LoyaltyAnalyticsInputError, type PurchaseFact } from './loyalty-analytics';

const f = (customerId: string, amount: string, paymentStatus: PurchaseFact['paymentStatus'] = 'confirmed', channel = 'branch', branchId: string | null = 'b1'): PurchaseFact => ({ customerId, branchId, channel, paymentStatus, amount });

describe('CONT-18 loyalty analytics', () => {
  const facts = [f('c1', '10.500'), f('c2', '4.250'), f('c3', '1.000'), f('c1', '2.000', 'refunded'), f('c2', '3.000', 'reversed')];

  it('verified figures use confirmed events only and report refunds/reversals separately', () => {
    const r = summariseLoyaltyAnalytics(facts, { minCellSize: 2 });
    expect(r.verified).toMatchObject({ basis: 'verified', confirmedPurchases: 3, confirmedCustomers: 3, confirmedTotalMilli: 15750n });
    expect(r.verified.excludedRefunded).toEqual({ purchases: 1, totalMilli: 2000n });
    expect(r.verified.excludedReversed).toEqual({ purchases: 1, totalMilli: 3000n });
  });

  it('exact money: no floating point drift', () => {
    const many = Array.from({ length: 10 }, (_, i) => f(`c${i}`, '0.100'));
    expect(summariseLoyaltyAnalytics(many, { minCellSize: 2 }).verified.confirmedTotalMilli).toBe(1000n);
  });

  it('estimates are labelled with an assumption and are absent without data', () => {
    const r = summariseLoyaltyAnalytics(facts, { minCellSize: 2, period: { elapsedDays: 10, periodDays: 30 } });
    expect(r.estimates.averageConfirmedPerCustomer).toMatchObject({ basis: 'estimate', valueMilli: 5250n });
    expect(r.estimates.projectedPeriodConfirmedTotal).toMatchObject({ basis: 'estimate', valueMilli: 47250n });
    expect(r.estimates.projectedPeriodConfirmedTotal!.assumption).toMatch(/projection/i);
    const empty = summariseLoyaltyAnalytics([], { minCellSize: 2 });
    expect(empty.estimates.averageConfirmedPerCustomer).toBeNull();
    expect(empty.estimates.projectedPeriodConfirmedTotal).toBeNull();
  });

  it('a QR scan or check-in is never a sale', () => {
    const r = summariseLoyaltyAnalytics(facts, { minCellSize: 2, engagement: { qrScans: 500, checkIns: 40 } });
    expect(r.engagement).toMatchObject({ basis: 'engagement', countsAsSale: false, qrScans: 500, checkIns: 40 });
    expect(r.verified.confirmedPurchases).toBe(3);
    expect(r.verified.confirmedTotalMilli).toBe(15750n);
    expect(summariseLoyaltyAnalytics(facts, { minCellSize: 2 }).engagement).toBeNull();
  });

  it('breakdowns fold small cells and never expose customer identifiers', () => {
    const r = summariseLoyaltyAnalytics([f('c1', '1.000', 'confirmed', 'online', 'b2'), f('c2', '2.000'), f('c3', '3.000'), f('c4', '4.000')], { minCellSize: 2 });
    expect(JSON.stringify(r, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))).not.toMatch(/"c[0-9]"/);
    expect(r.byBranch.cells.map((c) => c.key)).toEqual(['other']);
    expect(r.byChannel.cells.every((c) => c.customers >= 2)).toBe(true);
  });

  it('requires a policy minimum cell size and valid period/engagement input', () => {
    expect(() => summariseLoyaltyAnalytics(facts, { minCellSize: 1 })).toThrow();
    expect(() => summariseLoyaltyAnalytics(facts, { minCellSize: 2, period: { elapsedDays: 0, periodDays: 30 } })).toThrow(LoyaltyAnalyticsInputError);
    expect(() => summariseLoyaltyAnalytics(facts, { minCellSize: 2, engagement: { qrScans: -1, checkIns: 0 } })).toThrow(LoyaltyAnalyticsInputError);
    expect(() => summariseLoyaltyAnalytics(facts, { minCellSize: 2, engagement: { qrScans: 1.5, checkIns: 0 } })).toThrow(LoyaltyAnalyticsInputError);
  });
});

describe('CCP-FINAL-06 unmeasured engagement is unavailable, not zero', () => {
  it('reports a null count as unavailable and keeps measured counts', () => {
    const r = summariseLoyaltyAnalytics([], { minCellSize: 2, engagement: { qrScans: null, checkIns: 12 } });
    expect(r.engagement).toMatchObject({ qrScans: null, checkIns: 12, unavailable: ['qrScans'], countsAsSale: false });
    const none = summariseLoyaltyAnalytics([], { minCellSize: 2, engagement: { qrScans: null, checkIns: null } });
    expect(none.engagement?.unavailable).toEqual(['qrScans', 'checkIns']);
  });
});
