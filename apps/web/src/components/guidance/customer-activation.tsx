'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { ActivationDialog } from './activation-dialog';
import { ScanBusinessCard } from '@/app/loyalty/dashboard/scan-business-card';
import { resolveGuidedQrAction, type GuidedQrResult } from '@/lib/actions/guidance-customer';
import { enrollFromQrAction } from '@/lib/actions/loyalty-customer';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { Button } from '@/components/ui';
import { JoinConsentField } from '@/components/join-consent-field';
import { JoinDisclosureCard } from '@/components/legal-center/join-disclosure-card';
import { CustomerQrDisplay } from '@/app/loyalty/dashboard/qr/customer-qr-display';

type Context = Exclude<GuidedQrResult, { status: 'unavailable' }>;

/** One modal from scanned QR to explicit consent to fresh membership and card
 * retrieval. No synthetic records, no client assertion of joining, no auto-enroll.
 * A protected verification flow or updated legal disclosure can still require
 * the established enrollment route. */
export function CustomerActivation({ scope, automatic = true }: { scope: string; automatic?: boolean }) {
  const t = useTranslations();
  const [context, setContext] = useState<Context | null>(null);
  const [lastTarget, setLastTarget] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const [phoneRequired, setPhoneRequired] = useState(false);
  const inFlight = useRef(false);
  // A refreshed wallet may become nonempty after enrollment; keep the mounted dialog
  // in place until the newly joined customer has actually received their card.
  const [initialAutomatic] = useState(automatic);

  async function resolve(target: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true); setError(false); setConsent(false); setPhoneRequired(false); setLastTarget(target);
    try {
      const result = await resolveGuidedQrAction(target);
      if (result.status === 'unavailable') { setContext(null); setError(true); }
      else setContext(result);
    } catch (e) { rethrowControlFlow(e); setError(true); }
    finally { setPending(false); inFlight.current = false; }
  }
  async function join() {
    if (!context || context.status !== 'join' || !consent || inFlight.current) return;
    inFlight.current = true; setPending(true); setError(false); setPhoneRequired(false);
    try {
      const result = await enrollFromQrAction(context.token, consent, context.disclosure?.digest);
      if (result.joined || result.code === 'JOIN_DISCLOSURE_STALE' || result.code === 'JOIN_DISCLOSURE_REQUIRED') {
        // A joined response is not enough: fetch live membership and card again.
        const verified = await resolveGuidedQrAction(context.token);
        if (verified.status === 'unavailable') { setContext(null); setError(true); }
        else { setContext(verified); if (result.joined && verified.status !== 'member') setError(true); }
        setConsent(false);
      } else { setError(!result.phoneRequired); setPhoneRequired(Boolean(result.phoneRequired)); }
    } catch (e) { rethrowControlFlow(e); setError(true); }
    finally { setPending(false); inFlight.current = false; }
  }

  return <ActivationDialog scope={scope} automatic={initialAutomatic} step={context?.status === 'member' ? 3 : context?.status === 'join' ? 2 : 1} total={3} title={t('loyalty.customer.wallet.title')}>
    {!context ? <>
      <p>{t('loyalty.customer.joinHub.findBody')}</p>
      <ScanBusinessCard onTarget={(target) => void resolve(target)} disabled={pending} />
      <Link className="text-sm underline" href="/loyalty/join">{t('loyalty.customer.joinHub.searchLabel')}</Link>
      {lastTarget && error && <Button type="button" variant="outline" disabled={pending} onClick={() => void resolve(lastTarget)}>{t('loyalty.customer.qrPage.retry')}</Button>}
    </> : <>
      <div><p className="font-medium" dir="auto">{context.businessName}</p><p className="text-sm" dir="auto">{context.branchName}</p></div>
      {context.status === 'join' ? <>
        {context.disclosure && <JoinDisclosureCard disclosure={context.disclosure} />}
        <JoinConsentField checked={consent} onChange={setConsent} disabled={pending} />
        <Button type="button" disabled={!consent || pending} onClick={() => void join()}>{t(pending ? 'loyalty.customer.join.joining' : 'loyalty.customer.join.button')}</Button>
        {phoneRequired && <p role="alert">{t('loyalty.customer.checkin.phoneRequired')} <Link className="underline" href={`/loyalty/dashboard/phone?next=${encodeURIComponent('/loyalty/' + context.token)}`}>{t('loyalty.customer.checkin.verifyPhoneLink')}</Link></p>}
      </> : <>
        <p role="status">{t('loyalty.customer.businessDashboard.points', { points: context.points })}</p>
        {context.rewards.length > 0 && <ul className="list-disc ps-5 text-sm">{context.rewards.map((reward, index) => <li key={index}>{reward.name}</li>)}</ul>}
        <p>{t('loyalty.customer.qrPage.instructions')}</p>
        <CustomerQrDisplay {...context.card} />
        <Link className="text-sm underline" href="/loyalty/dashboard/loyalties">{t('loyalty.customer.businessDashboard.backToWallet')}</Link>
      </>}
      <Button type="button" variant="outline" disabled={pending} onClick={() => { setContext(null); setConsent(false); setError(false); setLastTarget(null); }}>{t('common.workspace.back')}</Button>
    </>}
    {pending && <p role="status">{t('loyalty.customer.qrPage.loading')}</p>}
    {error && <p role="alert">{t('loyalty.customer.join.error')}</p>}
  </ActivationDialog>;
}
