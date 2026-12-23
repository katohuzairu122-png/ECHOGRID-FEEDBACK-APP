'use client';

import { useActionState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { currencyExponent } from '@echo-grid-feedback/shared-types';
import { saveDiscoveryPreferencesAction, type TcsaDiscoveryState } from '@/lib/actions/tcsa';
import type { TcsaDiscoveryOffer, TcsaDiscoveryPrefs, TcsaLoad } from '@/lib/tcsa-types';
import { Button } from '@/components/ui/button';

const INITIAL: TcsaDiscoveryState = {};

/**
 * TCSA-09E: customer-controlled discovery. Both switches start off. Discovered offers are read-only: nothing is claimed, nothing is sent to the customer, and this
 * setting never grants marketing consent (external messages keep their own explicit consent).
 */
export function DiscoveryPanel({ prefs, offers }: { prefs: TcsaLoad<TcsaDiscoveryPrefs>; offers: TcsaLoad<TcsaDiscoveryOffer[]> }) {
  const t = useTranslations('loyalty.customer.offers.discovery');
  const format = useFormatter();
  const [state, action, pending] = useActionState(saveDiscoveryPreferencesAction, INITIAL);
  if (prefs.status === 'off' || prefs.status === 'forbidden') return null;
  if (prefs.status !== 'ready') return <p role="status" data-testid="discovery-unavailable" className="text-sm">{t('unavailable')}</p>;
  const money = (minor: number, currency: string) => format.number(minor / 10 ** currencyExponent(currency), { style: 'currency', currency });
  const list = offers.status === 'ready' ? offers.data : [];
  return (
    <section aria-labelledby="discovery-h" data-testid="discovery-panel" className="flex flex-col gap-3">
      <h2 id="discovery-h" className="text-lg font-semibold">{t('title')}</h2>
      <p className="text-sm text-neutral-600">{t('hint')}</p>
      <form action={action} className="flex flex-col gap-2">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="discoverCommunity" defaultChecked={prefs.data.discoverCommunity} />{t('community')}</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="discoverNetwork" defaultChecked={prefs.data.discoverNetwork} />{t('network')}</label>
        <Button type="submit" disabled={pending} className="self-start">{t('save')}</Button>
        {state.ok ? <p role="status" className="text-sm">{t('saved')}</p> : null}
        {state.error ? <p role="alert" className="text-sm">{t('unavailable')}</p> : null}
      </form>
      {list.length === 0 ? <p data-testid="discovery-empty" className="text-sm">{t('empty')}</p> : (
        <ul className="flex flex-col gap-2">
          {list.map((o) => (
            <li key={o.id} data-testid={`discovered-${o.id}`} className="rounded-md border border-neutral-200 p-3 text-sm">
              {o.product ? <><p className="font-medium"><bdi>{o.product.name}</bdi></p><p>{money(o.product.promoUnitMinor, o.currency)}</p></> : <p>{money(o.rewardMinor, o.currency)}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
