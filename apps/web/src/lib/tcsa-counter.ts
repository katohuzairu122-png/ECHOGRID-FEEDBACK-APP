import { currencyExponent } from '@echo-grid-feedback/shared-types';

/** Cashier counter tickets (TCSA). Pure parsing and money formatting; the API is the authority for every rule. A figure that cannot be read is dropped, never shown as zero. */
export interface CounterTicket { id: string; rewardMinor: number; currency: string; minRedeemMinor: number }
export interface CounterRedemption { discountMinor: number; payableMinor: number }

const int = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null);

export function parseCounterTickets(body: unknown): CounterTicket[] | null {
  if (!Array.isArray(body)) return null;
  const out: CounterTicket[] = [];
  for (const row of body as Array<Record<string, unknown>>) {
    const reward = int(row?.rewardMinor); const min = int(row?.minRedeemMinor);
    if (typeof row?.id !== 'string' || !reward || min === null || typeof row.currency !== 'string' || !/^[A-Z]{3}$/.test(row.currency)) continue;
    out.push({ id: row.id, rewardMinor: reward, currency: row.currency, minRedeemMinor: min });
  }
  return out;
}

export function parseCounterRedemption(body: unknown): CounterRedemption | null {
  const b = body as Record<string, unknown> | null;
  const d = int(b?.discountMinor); const p = int(b?.payableMinor);
  return b?.state === 'redeemed' && d !== null && p !== null ? { discountMinor: d, payableMinor: p } : null;
}

/** Minor units to a plain decimal for the currency's own exponent (the caller localises the display). */
export function minorToAmount(minor: number, currency: string): number {
  return minor / 10 ** currencyExponent(currency);
}
