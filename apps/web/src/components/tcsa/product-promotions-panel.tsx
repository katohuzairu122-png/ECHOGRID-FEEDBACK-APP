'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { confirmProductSaleAction, productOffersAction, type ProductOffersState, type ProductSaleState } from '@/lib/actions/unified-qr';
import { minorToAmount, type CounterProductOffer } from '@/lib/tcsa-counter';

/**
 * TCSA-06-R01: product promotions for the identified customer, confirmed by the cashier (merchant-attested). Hidden while the feature is off or the customer holds no
 * product ticket. The cashier chooses the product and the units; the promotional price shown is the campaign's and the API rejects any other. Never touches points.
 */
export function ProductPromotionsPanel({ lookupToken, businessId, branchId }: { lookupToken: string; businessId: string; branchId: string }) {
  const t = useTranslations('loyalty.staff.serve.productPromos');
  const format = useFormatter();
  const [list, setList] = useState<ProductOffersState | null>(null);
  const [selected, setSelected] = useState<string>('');
  const [units, setUnits] = useState(1);
  const [result, setResult] = useState<ProductSaleState>({ status: 'idle' });
  const [pending, start] = useTransition();
  const attempt = useRef<string>(crypto.randomUUID());
  useEffect(() => {
    let live = true;
    void productOffersAction(lookupToken, businessId, branchId).then((r) => { if (live) { setList(r); if (r.status === 'ready' && r.offers[0]) setSelected(r.offers[0].ticketId); } });
    return () => { live = false; };
  }, [lookupToken, businessId, branchId]);
  if (!list || list.status === 'off') return null;
  const money = (minor: number, currency: string) => format.number(minorToAmount(minor, currency), { style: 'currency', currency });
  if (list.status === 'error') return <p role="alert" className="text-sm text-red-700">{t('unavailable')}</p>;
  if (result.status === 'confirmed') return <p role="status" data-testid="product-sale-confirmed" className="text-sm font-medium">{t('done', { discount: money(result.discountMinor, result.currency), payable: money(result.payableMinor, result.currency) })}</p>;
  if (list.offers.length === 0) return null;
  const offer: CounterProductOffer = list.offers.find((o) => o.ticketId === selected) ?? list.offers[0]!;
  const max = offer.remainingUnits;
  const n = Math.min(Math.max(units, 1), max);
  return (
    <section aria-label={t('title')} className="space-y-2" data-testid="product-promotions">
      <h3 className="text-base font-semibold">{t('title')}</h3>
      <p className="text-xs text-neutral-600">{t('note')}</p>
      {list.offers.length > 1 ? (
        <select aria-label={t('title')} className="min-h-11 w-full rounded-md border border-neutral-300 px-2" value={offer.ticketId} onChange={(e) => { setSelected(e.target.value); setUnits(1); attempt.current = crypto.randomUUID(); }}>
          {list.offers.map((o) => <option key={o.ticketId} value={o.ticketId}>{o.product.name}</option>)}
        </select>
      ) : <p className="text-sm font-medium"><bdi>{offer.product.name}</bdi></p>}
      <p className="text-sm">{t('price', { promo: money(offer.product.promoUnitMinor, offer.currency), regular: money(offer.product.regularUnitMinor, offer.currency) })}</p>
      <label className="flex items-center gap-2 text-sm">
        <span>{t('units')}</span>
        <input type="number" inputMode="numeric" min={1} max={max} value={n} onChange={(e) => { setUnits(Number(e.target.value) || 1); attempt.current = crypto.randomUUID(); }} className="min-h-11 w-24 rounded-md border border-neutral-300 px-2" />
      </label>
      <p className="text-xs text-neutral-600">{t('remaining', { count: max })}</p>
      <button type="button" disabled={pending} className="min-h-11 rounded-md border border-neutral-300 px-3 text-sm font-medium disabled:opacity-60"
        onClick={() => start(async () => { setResult(await confirmProductSaleAction(lookupToken, offer.ticketId, n, offer.product.promoUnitMinor, attempt.current, businessId, branchId)); })}>
        {pending ? t('confirming') : t('confirm')}
      </button>
      {result.status === 'exhausted' ? <p role="alert" className="text-sm text-red-700">{t('exhausted')}</p> : null}
      {result.status === 'denied' ? <p role="alert" className="text-sm text-red-700">{t('denied')}</p> : null}
      {result.status === 'error' ? <p role="alert" className="text-sm text-red-700">{t('unavailable')}</p> : null}
    </section>
  );
}
