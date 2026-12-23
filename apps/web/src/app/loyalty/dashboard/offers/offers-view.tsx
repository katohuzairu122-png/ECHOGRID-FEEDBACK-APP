import { useFormatter, useTranslations } from 'next-intl';
import { currencyExponent } from '@echo-grid-feedback/shared-types';
import type { TcsaLoad, TcsaOffer, TcsaTicket } from '@/lib/tcsa-types';
import { OfferActionButton } from './offer-action-button';

/** Offers a business has made to its own members, and the customer's tickets. A failed read is stated, never shown as "no offers". */
export function OffersView({ offers, tickets }: { offers: TcsaLoad<TcsaOffer[]>; tickets: TcsaLoad<TcsaTicket[]> }) {
  const t = useTranslations('loyalty.customer.offers');
  const format = useFormatter();
  if (offers.status === 'off' || tickets.status === 'off') return <p role="status" data-state="off">{t('off')}</p>;
  if (offers.status !== 'ready' || tickets.status !== 'ready') return <p role="status" data-state="unavailable">{offers.status === 'forbidden' || tickets.status === 'forbidden' ? t('forbidden') : t('unavailable')}</p>;
  const money = (minor: number, currency: string) => format.number(minor / 10 ** currencyExponent(currency), { style: 'currency', currency });
  const held = new Set(tickets.data.filter((x) => x.state === 'claimed' || x.state === 'active').map((x) => x.publicationId));
  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="offers-h" className="flex flex-col gap-3">
        <h2 id="offers-h" className="text-lg font-semibold">{t('available')}</h2>
        <p className="text-sm text-neutral-600">{t('merchantNote')}</p>
        {offers.data.length === 0 ? <p data-testid="offers-empty" className="text-sm">{t('none')}</p> : (
          <ul className="flex flex-col gap-3">
            {offers.data.map((o) => (
              <li key={o.id} data-testid={`offer-${o.id}`} className="flex flex-col gap-2 rounded-md border border-neutral-200 p-4">
                {o.product ? (
                  <div data-testid={`product-${o.id}`} className="flex flex-col gap-1">
                    <p className="font-medium"><bdi>{o.product.name}</bdi></p>
                    {o.product.description ? <p className="text-sm text-neutral-700"><bdi>{o.product.description}</bdi></p> : null}
                    <p className="text-sm">{t('product.promo', { amount: money(o.product.promoUnitMinor, o.currency) })}</p>
                    <p className="text-sm text-neutral-600">{t('product.regular', { amount: money(o.product.regularUnitMinor, o.currency) })}</p>
                    <p className="text-xs text-neutral-600">{t('product.limit', { count: o.product.maxPerCustomer })}</p>
                  </div>
                ) : <p className="font-medium">{t('reward', { amount: money(o.rewardMinor, o.currency) })}</p>}
                <ul className="text-sm text-neutral-700">{o.rules.filter((r) => !(o.product && r.kind === 'purchase')).map((r) => <li key={r.kind}>{t(`rule.${r.kind}`, { count: r.count })}</li>)}</ul>
                <p className="text-xs text-neutral-600">{t('window', { from: format.dateTime(new Date(o.starts), 'short'), to: format.dateTime(new Date(o.ends), 'short') })}</p>
                {held.has(o.id) ? <span className="text-sm">{t('alreadyClaimed')}</span> : <OfferActionButton kind="claim" id={o.id} />}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="tickets-h" className="flex flex-col gap-3">
        <h2 id="tickets-h" className="text-lg font-semibold">{t('myTickets')}</h2>
        {tickets.data.length === 0 ? <p data-testid="tickets-empty" className="text-sm">{t('noTickets')}</p> : (
          <ul className="flex flex-col gap-3">
            {tickets.data.map((k) => (
              <li key={k.id} data-testid={`ticket-${k.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-neutral-200 p-4">
                <span className="text-sm">{t(`state.${k.state}`)}</span>
                {k.state === 'claimed' ? <OfferActionButton kind="activate" id={k.id} /> : null}
                {k.state === 'active' ? <span className="text-xs text-neutral-600">{t('showAtCounter')}</span> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
