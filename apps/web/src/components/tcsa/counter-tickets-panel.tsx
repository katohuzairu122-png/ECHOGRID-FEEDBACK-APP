'use client';

import { useEffect, useState, useTransition } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { counterRedeemAction, counterTicketsAction, type CounterRedeemState, type CounterTicketsState } from '@/lib/actions/unified-qr';
import { minorToAmount } from '@/lib/tcsa-counter';

/**
 * TCSA: campaign tickets for the customer just served. Shown only after the purchase is recorded (a ticket is applied to that purchase) and only when the API says
 * the feature is on and the customer has an active ticket for this branch, so with the feature off the counter looks exactly as before. Applying a ticket never
 * changes points; the business funds it. The result the API returns (discount, payable) is shown as is.
 */
export function CounterTicketsPanel({ lookupToken, businessId, branchId, purchaseKey, purchaseCompleted }: { lookupToken: string; businessId: string; branchId: string; purchaseKey: string; purchaseCompleted: boolean }) {
  const t = useTranslations('loyalty.staff.serve.tickets');
  const format = useFormatter();
  const [list, setList] = useState<CounterTicketsState | null>(null);
  const [result, setResult] = useState<CounterRedeemState>({ status: 'idle' });
  const [pending, start] = useTransition();
  useEffect(() => {
    if (!purchaseCompleted) return;
    let live = true;
    void counterTicketsAction(lookupToken, businessId, branchId).then((r) => { if (live) setList(r); });
    return () => { live = false; };
  }, [purchaseCompleted, lookupToken, businessId, branchId]);
  if (!purchaseCompleted || !list || list.status === 'off') return null;
  const money = (minor: number, currency: string) => format.number(minorToAmount(minor, currency), { style: 'currency', currency });
  if (list.status === 'error') return <p role="alert" className="text-sm text-red-700">{t('unavailable')}</p>;
  if (result.status === 'redeemed') {
    const cur = list.tickets[0]?.currency ?? '';
    return <p role="status" className="text-sm font-medium" data-testid="ticket-applied">{t('applied', { discount: money(result.discountMinor, cur), payable: money(result.payableMinor, cur) })}</p>;
  }
  if (list.tickets.length === 0) return null;
  return (
    <section aria-label={t('title')} className="space-y-2" data-testid="counter-tickets">
      <h3 className="text-base font-semibold">{t('title')}</h3>
      <p className="text-xs text-neutral-600">{t('fundedNote')}</p>
      <ul className="space-y-2">
        {list.tickets.map((k) => (
          <li key={k.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-neutral-200 p-3">
            <span className="text-sm">
              {t('reward', { amount: money(k.rewardMinor, k.currency) })}
              {k.minRedeemMinor > 0 ? <span className="block text-xs text-neutral-600">{t('minPurchase', { amount: money(k.minRedeemMinor, k.currency) })}</span> : null}
            </span>
            <button type="button" disabled={pending} className="min-h-11 rounded-md border border-neutral-300 px-3 text-sm font-medium disabled:opacity-60"
              onClick={() => start(async () => { setResult(await counterRedeemAction(lookupToken, k.id, purchaseKey, businessId, branchId)); })}>
              {pending ? t('applying') : t('apply')}
            </button>
          </li>
        ))}
      </ul>
      {result.status === 'denied' || result.status === 'error' ? <p role="alert" className="text-sm text-red-700">{result.status === 'denied' ? t('denied') : t('unavailable')}</p> : null}
    </section>
  );
}
