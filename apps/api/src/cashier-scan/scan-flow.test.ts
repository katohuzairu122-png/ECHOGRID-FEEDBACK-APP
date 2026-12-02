import { describe, expect, it } from 'vitest';
import { SCAN_DEDUP_WINDOW_MS, SCAN_FLOW_TTL_MS, reduceScan, type ScanEvent, type ScanState } from './scan-flow';

const run = (events: ScanEvent[], start: ScanState = { kind: 'idle' }) => {
  let r = { state: start, purchaseRequested: false } as ReturnType<typeof reduceScan>;
  const requested: boolean[] = [];
  for (const e of events) { r = reduceScan(r.state, e); requested.push(r.purchaseRequested); }
  return { ...r, requested };
};

describe('cashier scan flow', () => {
  it('a scan alone identifies a customer and NEVER requests a purchase', () => {
    const r = run([{ type: 'scan', customerId: 'c1', at: 1000 }]);
    expect(r.state).toEqual({ kind: 'identified', customerId: 'c1', scannedAt: 1000 });
    expect(r.requested).toEqual([false]);
  });
  it('requests a purchase only on confirm, with the exact amount and the request key', () => {
    const r = run([
      { type: 'scan', customerId: 'c1', at: 0 },
      { type: 'enter_amount', amount: '12.345', at: 10 },
      { type: 'confirm', requestKey: 'k1', at: 20 },
    ]);
    expect(r.requested).toEqual([false, false, true]);
    expect(r.state).toEqual({ kind: 'confirmed', customerId: 'c1', amountMilli: 12345n, requestKey: 'k1' });
  });
  it('refuses a confirm before an amount and an amount before a scan', () => {
    expect(run([{ type: 'confirm', requestKey: 'k', at: 1 }]).refusal).toBe('wrong_state');
    expect(run([{ type: 'enter_amount', amount: '1.000', at: 1 }]).refusal).toBe('wrong_state');
    expect(run([{ type: 'scan', customerId: 'c', at: 0 }, { type: 'confirm', requestKey: 'k', at: 1 }]).requested.at(-1)).toBe(false);
  });
  it('refuses malformed, over-precise, negative and zero amounts without changing state', () => {
    const base = run([{ type: 'scan', customerId: 'c', at: 0 }]).state;
    for (const amount of ['abc', '1.2345', '-5', '1e3', ' ', '']) expect(run([{ type: 'enter_amount', amount, at: 1 }], base).refusal).toBe('invalid_amount');
    expect(run([{ type: 'enter_amount', amount: '0.000', at: 1 }], base).refusal).toBe('zero_amount');
    expect(run([{ type: 'enter_amount', amount: '0.000', at: 1 }], base).state).toEqual(base);
  });
  it('is exact beyond float precision', () => {
    const r = run([{ type: 'scan', customerId: 'c', at: 0 }, { type: 'enter_amount', amount: '999999999999.999', at: 1 }]);
    expect((r.state as { amountMilli: bigint }).amountMilli).toBe(999999999999999n);
  });
  it('ignores a double read of the same code inside the dedup window and keeps the entered amount', () => {
    const r = run([
      { type: 'scan', customerId: 'c', at: 0 },
      { type: 'enter_amount', amount: '5.000', at: 1 },
      { type: 'scan', customerId: 'c', at: SCAN_DEDUP_WINDOW_MS - 1 },
    ]);
    expect(r.refusal).toBe('duplicate_scan');
    expect(r.state.kind).toBe('amount_entered');
  });
  it('a different customer restarts the flow and drops any amount', () => {
    const r = run([
      { type: 'scan', customerId: 'c1', at: 0 },
      { type: 'enter_amount', amount: '5.000', at: 1 },
      { type: 'scan', customerId: 'c2', at: 2 },
    ]);
    expect(r.state).toEqual({ kind: 'identified', customerId: 'c2', scannedAt: 2 });
    expect(r.requested.at(-1)).toBe(false);
  });
  it('expires an abandoned flow', () => {
    const r = run([{ type: 'scan', customerId: 'c', at: 0 }, { type: 'enter_amount', amount: '5.000', at: SCAN_FLOW_TTL_MS + 1 }]);
    expect(r.refusal).toBe('expired');
    expect(r.state).toEqual({ kind: 'idle' });
  });
  it('requires a request key and an identified customer id', () => {
    const amountState = run([{ type: 'scan', customerId: 'c', at: 0 }, { type: 'enter_amount', amount: '5.000', at: 1 }]).state;
    expect(run([{ type: 'confirm', requestKey: '', at: 2 }], amountState).refusal).toBe('missing_request_key');
    expect(run([{ type: 'scan', customerId: '', at: 0 }]).refusal).toBe('no_customer');
  });
  it('cancel always returns to idle', () => {
    expect(run([{ type: 'scan', customerId: 'c', at: 0 }, { type: 'cancel' }]).state).toEqual({ kind: 'idle' });
  });
  it('after confirm, only a new scan can start another flow (no second purchase from the same state)', () => {
    const confirmed = run([{ type: 'scan', customerId: 'c', at: 0 }, { type: 'enter_amount', amount: '5.000', at: 1 }, { type: 'confirm', requestKey: 'k', at: 2 }]).state;
    expect(run([{ type: 'confirm', requestKey: 'k2', at: 3 }], confirmed).requested).toEqual([false]);
  });
});
