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

/** TCSA-06-R01: product promotions the identified customer holds a ticket for. Merchant-attested: the cashier confirms what was bought; the API decides every price and limit. */
export interface CounterProductOffer { ticketId: string; currency: string; remainingUnits: number; product: { name: string; description?: string; regularUnitMinor: number; promoUnitMinor: number; maxPerCustomer: number } }
export interface CounterProductSale { saleId: string; units: number; discountMinor: number; payableMinor: number; currency: string }

export function parseProductOffers(body: unknown): CounterProductOffer[] | null {
  if (!Array.isArray(body)) return null;
  const out: CounterProductOffer[] = [];
  for (const row of body as Array<Record<string, unknown>>) {
    const p = row?.product as Record<string, unknown> | undefined;
    const regular = int(p?.regularUnitMinor); const promo = int(p?.promoUnitMinor); const max = int(p?.maxPerCustomer); const left = int(row?.remainingUnits);
    if (typeof row?.ticketId !== 'string' || typeof row.currency !== 'string' || !/^[A-Z]{3}$/.test(row.currency) || typeof p?.name !== 'string' || !regular || promo === null || promo >= regular || !max || !left) continue;
    out.push({ ticketId: row.ticketId, currency: row.currency, remainingUnits: left, product: { name: p.name, ...(typeof p.description === 'string' ? { description: p.description } : {}), regularUnitMinor: regular, promoUnitMinor: promo, maxPerCustomer: max } });
  }
  return out;
}

export function parseProductSale(body: unknown): CounterProductSale | null {
  const b = body as Record<string, unknown> | null;
  const units = int(b?.units); const d = int(b?.discountMinor); const p = int(b?.payableMinor);
  return typeof b?.saleId === 'string' && b.evidenceClass === 'MERCHANT_ATTESTED' && typeof b.currency === 'string' && units && d !== null && p !== null ? { saleId: b.saleId, units, discountMinor: d, payableMinor: p, currency: b.currency } : null;
}
