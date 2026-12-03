import { describe, expect, it } from 'vitest';
import { purchaseToEvents, type PurchaseForEvents } from './automation-events';

const p = (over: Partial<PurchaseForEvents> = {}): PurchaseForEvents => ({ id: 'e1', customerId: 'c1', branchId: 'b1', paymentStatus: 'confirmed', qualifyingAmount: '12.500', isFirstConfirmedPurchase: false, ...over });

describe('CONT-14 purchaseToEvents', () => {
  it('a confirmed purchase yields a qualifying_purchase event with exact thousandths and a deterministic id', () => {
    const [e, ...rest] = purchaseToEvents(p());
    expect(rest).toHaveLength(0);
    expect(e).toMatchObject({ trigger: 'qualifying_purchase', customerId: 'c1', sourceEventId: 'purchase:e1', facts: { purchaseAmountMinor: '12500', branchId: 'b1' } });
  });
  it('the first confirmed purchase also yields first_purchase, with the same source id', () => {
    const events = purchaseToEvents(p({ isFirstConfirmedPurchase: true }));
    expect(events.map((e) => e.trigger)).toEqual(['qualifying_purchase', 'first_purchase']);
    expect(new Set(events.map((e) => e.sourceEventId)).size).toBe(1);
  });
  it('refunded and reversed purchases start nothing', () => {
    expect(purchaseToEvents(p({ paymentStatus: 'refunded' }))).toEqual([]);
    expect(purchaseToEvents(p({ paymentStatus: 'reversed' }))).toEqual([]);
  });
  it('omits branch when none, never uses floats, and the id is safe for the service (no pipe, short)', () => {
    const [e] = purchaseToEvents(p({ branchId: null, qualifyingAmount: '0.001' }));
    expect(e!.facts).toEqual({ purchaseAmountMinor: '1' });
    expect(e!.sourceEventId).not.toContain('|');
    expect(e!.sourceEventId.length).toBeLessThanOrEqual(100);
  });
});
