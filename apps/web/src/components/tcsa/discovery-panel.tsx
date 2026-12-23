'use client';

import { useActionState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { currencyExponent } from '@echo-grid-feedback/shared-types';
import { useState, useTransition } from 'react';
import { offerJoinDisclosureAction, joinOfferAction, saveDiscoveryPreferencesAction, type TcsaDiscoveryState, type TcsaJoinState } from '@/lib/actions/tcsa';
import { JoinConsentField } from '@/components/join-consent-field';
import { JoinDisclosureCard } from '@/components/legal-center/join-disclosure-card';
import type { TcsaDiscoveryOffer, TcsaDiscoveryPrefs, TcsaLoad } from '@/lib/tcsa-types';
import { Button } from '@/components/ui/button';

const INITIAL: TcsaDiscoveryState = {};

/** TCSA-10: join to claim. Opening it loads the programme disclosure (while that control is on); nothing is sent until the customer ticks the consent box, and joining claims nothing. */
function JoinOffer({ offerId }: { offerId: string }) {
  const t = useTranslations('loyalty.customer.offers.discovery');
  const d = useTranslations('legal.joinDisclosure');
  const [phase, setPhase] = useState<'closed' | 'open' | 'joined'>('closed');
  const [disclosure, setDisclosure] = useState<TcsaJoinState['disclosure']>(null);
  const [error, setError] = useState<TcsaJoinState['error'] | null>(null);
  const [consent, setConsent] = useState(false);
  const [pending, start] = useTransition();
  if (phase === 'joined') return <p role="status" className="mt-2 text-sm">{t('joined')}</p>;
  if (phase === 'closed') {
    return (
      <Button type="button" size="sm" className="mt-2" disabled={pending} onClick={() => start(async () => {
        const r = await offerJoinDisclosureAction(offerId);
        setError(r.error ?? null); setDisclosure(r.disclosure ?? null); if (!r.error) setPhase('open');
      })}>{t('join')}</Button>
    );
  }
  return (
    <div className="mt-2 flex flex-col gap-2" data-testid={`join-${offerId}`}>
      <p className="text-sm text-neutral-600">{t('joinHint')}</p>
      {disclosure ? <JoinDisclosureCard disclosure={disclosure} /> : null}
      <JoinConsentField checked={consent} onChange={setConsent} disabled={pending} />
      <Button type="button" size="sm" className="self-start" disabled={pending || !consent} onClick={() => start(async () => {
        const r = await joinOfferAction(offerId, consent, disclosure?.digest);
        setError(r.error ?? null); if (r.ok) setPhase('joined');
      })}>{pending ? t('joining') : t('join')}</Button>
      {error === 'consent' ? <p role="alert" className="text-sm">{t('consentNeeded')}</p> : null}
      {error === 'stale' ? <p role="alert" className="text-sm">{d('errors.stale')}</p> : null}
      {error === 'unavailable' ? <p role="alert" className="text-sm">{t('joinFailed')}</p> : null}
    </div>
  );
}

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
              <JoinOffer offerId={o.id} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
