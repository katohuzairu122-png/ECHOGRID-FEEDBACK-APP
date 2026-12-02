/**
 * CCP-12 — cashier scan flow (pure state machine; no I/O, clock, token crypto or database).
 *
 * Encodes one rule: A QR SCAN IS NEVER A PURCHASE. Scanning only identifies a customer (the token has already been verified by the
 * existing QR verifier, which is NOT reimplemented here). A purchase intent exists only after the cashier explicitly enters an exact
 * amount and confirms it, and the intent is a REQUEST for the existing purchase path; nothing here credits stamps, points or money.
 *
 * Money is exact integer thousandths (bigint) parsed with the existing exact-decimal helper; no floating point.
 * The caller supplies `now` (epoch ms) so behaviour is deterministic.
 */
import { MoneyTextError, toMilli } from '../loyalty/money-storage';

export const SCAN_DEDUP_WINDOW_MS = 5_000;
export const SCAN_FLOW_TTL_MS = 5 * 60_000;

export type ScanState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'identified'; readonly customerId: string; readonly scannedAt: number }
  | { readonly kind: 'amount_entered'; readonly customerId: string; readonly scannedAt: number; readonly amountMilli: bigint }
  | { readonly kind: 'confirmed'; readonly customerId: string; readonly amountMilli: bigint; readonly requestKey: string };

export type ScanEvent =
  | { readonly type: 'scan'; readonly customerId: string; readonly at: number }
  | { readonly type: 'enter_amount'; readonly amount: string; readonly at: number }
  | { readonly type: 'confirm'; readonly requestKey: string; readonly at: number }
  | { readonly type: 'cancel' };

export type ScanRefusal = 'no_customer' | 'invalid_amount' | 'zero_amount' | 'expired' | 'missing_request_key' | 'wrong_state' | 'duplicate_scan';

export interface ScanResult {
  readonly state: ScanState;
  readonly refusal?: ScanRefusal;
  /** True only for the single transition into 'confirmed'. A scan, an amount and a cancel never set it. */
  readonly purchaseRequested: boolean;
}

const same = (state: ScanState, refusal?: ScanRefusal): ScanResult => ({ state, ...(refusal ? { refusal } : {}), purchaseRequested: false });
const expired = (state: ScanState, at: number): boolean => 'scannedAt' in state && at - state.scannedAt > SCAN_FLOW_TTL_MS;

export function reduceScan(state: ScanState, event: ScanEvent): ScanResult {
  if (event.type === 'cancel') return same({ kind: 'idle' });

  if (event.type === 'scan') {
    if (!event.customerId) return same(state, 'no_customer');
    if ('customerId' in state && state.customerId === event.customerId && 'scannedAt' in state && event.at - state.scannedAt < SCAN_DEDUP_WINDOW_MS) {
      return same(state, 'duplicate_scan'); // a double read of the same code changes nothing
    }
    // A scan of a different customer (or a re-scan after the window) always restarts the flow: no amount carries over.
    return same({ kind: 'identified', customerId: event.customerId, scannedAt: event.at });
  }

  if (event.type === 'enter_amount') {
    if (state.kind !== 'identified' && state.kind !== 'amount_entered') return same(state, 'wrong_state');
    if (expired(state, event.at)) return same({ kind: 'idle' }, 'expired');
    let amountMilli: bigint;
    try {
      amountMilli = toMilli(event.amount);
    } catch (e) {
      if (e instanceof MoneyTextError) return same(state, 'invalid_amount');
      throw e;
    }
    if (amountMilli <= 0n) return same(state, 'zero_amount');
    return same({ kind: 'amount_entered', customerId: state.customerId, scannedAt: state.scannedAt, amountMilli });
  }

  // confirm
  if (state.kind !== 'amount_entered') return same(state, 'wrong_state');
  if (expired(state, event.at)) return same({ kind: 'idle' }, 'expired');
  if (!event.requestKey) return same(state, 'missing_request_key');
  return {
    state: { kind: 'confirmed', customerId: state.customerId, amountMilli: state.amountMilli, requestKey: event.requestKey },
    purchaseRequested: true,
  };
}
