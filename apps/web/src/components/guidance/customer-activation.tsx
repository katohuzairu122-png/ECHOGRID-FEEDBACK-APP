'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { ActivationDialog } from './activation-dialog';
import { ScanBusinessCard } from '@/app/loyalty/dashboard/scan-business-card';
import { listParticipatingBusinessesAction, resolveGuidedQrAction, type GuidedQrResult } from '@/lib/actions/guidance-customer';
import { enrollFromQrAction } from '@/lib/actions/loyalty-customer';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { Button, Input, Label } from '@/components/ui';
import { useOnline } from '@/lib/guidance/use-online';
import { JoinConsentField } from '@/components/join-consent-field';
import { JoinDisclosureCard } from '@/components/legal-center/join-disclosure-card';
import { CustomerQrDisplay } from '@/app/loyalty/dashboard/qr/customer-qr-display';

type Context = Exclude<GuidedQrResult, { status: 'unavailable' }>;

/** One modal from scanned QR to explicit consent to fresh membership and card
 * retrieval. No synthetic records, no client assertion of joining, no auto-enroll.
 * A protected verification flow or updated legal disclosure can still require
 * the established enrollment route. */
export function CustomerActivation({ scope, automatic = true, joinToken, complete = false }: {
  scope: string; automatic?: boolean;
  /** The customer already holds a membership: no unfinished onboarding task, so no "Continue getting started" button. */
  complete?: boolean;
  /** UGS-02: a business's join link opens the guide with that business found. The token is resolved by the API like a scanned code. */
  joinToken?: string | undefined;
}) {
  const t = useTranslations();
  const g = useTranslations('loyalty.guidance.customer');
  const guide = useTranslations('loyalty.guidance');
  const online = useOnline();
  const [search, setSearch] = useState<{ open: boolean; names: string[] | null; failed: boolean; query: string; picked: string | null }>({ open: false, names: null, failed: false, query: '', picked: null });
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
  const opened = useRef(false);
  useEffect(() => {
    if (!joinToken || opened.current) return;
    opened.current = true;
    void resolve(joinToken);
  }, [joinToken]); // resolve the link once, on arrival
  async function openSearch() {
    setSearch((value) => ({ ...value, open: true, picked: null }));
    if (search.names) return;
    try {
      const result = await listParticipatingBusinessesAction();
      setSearch((value) => ({ ...value, names: result.status === 'ok' ? result.names : [], failed: result.status !== 'ok' }));
    } catch (e) { rethrowControlFlow(e); setSearch((value) => ({ ...value, names: [], failed: true })); }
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

  const query = search.query.trim().toLocaleLowerCase();
  const matches = search.names && query ? search.names.filter((name) => name.toLocaleLowerCase().includes(query)).slice(0, 8) : [];
  const step = context?.status === 'member' ? 3 : context?.status === 'join' ? 2 : 1;
  const ids = ['find', 'join', 'card'] as const;
  return <ActivationDialog
    scope={scope}
    automatic={initialAutomatic}
    step={step}
    total={3}
    title={g('title')}
    intro={step === 1 ? `${guide('identity')} ${g('intro')}` : undefined}
    steps={ids.map((id, index) => ({ id, label: g(`steps.${id}.title`), done: index + 1 < step || (id === 'card' && context?.status === 'member') }))}
    testId="ugs-customer-activation-dialog"
    pauseLabel={g('browse')}
    forceOpen={Boolean(joinToken)}
    showResume={!complete}
  >
    {!online && <p role="status" className="text-sm">{guide('offline')}</p>}
    <h3 className="text-base font-semibold">{context?.status === 'member' ? g('done') : g(`steps.${ids[step - 1]}.title`)}</h3>
    {!context ? <>
      <p className="text-sm">{g('steps.find.body')}</p>
      <ScanBusinessCard onTarget={(target) => void resolve(target)} disabled={pending || !online} />
      {!search.open ? <Button type="button" variant="outline" onClick={() => void openSearch()}>{g('steps.find.search')}</Button> : (
        <div className="space-y-2" data-testid="ugs-business-search">
          <Label htmlFor="ugs-business-search">{g('steps.find.searchLabel')}</Label>
          <Input id="ugs-business-search" type="search" autoComplete="off" maxLength={80} value={search.query} onChange={(event) => setSearch((value) => ({ ...value, query: event.target.value, picked: null }))} />
          {search.failed ? <p role="status" className="text-sm">{g('steps.find.loadFailed')}</p> : null}
          {query && search.names && !search.failed && matches.length === 0 ? <p role="status" className="text-sm">{g('steps.find.noResults')}</p> : null}
          {matches.length > 0 ? (
            <ul className="flex flex-col gap-1">
              {matches.map((name) => <li key={name}><Button type="button" variant="ghost" className="h-auto min-h-11 w-full justify-start whitespace-normal text-start" aria-pressed={search.picked === name} onClick={() => setSearch((value) => ({ ...value, picked: name }))}><span dir="auto">{name}</span></Button></li>)}
            </ul>
          ) : null}
          {search.picked ? <p role="status" className="text-sm font-medium">{g('steps.find.scanToJoin', { name: search.picked })}</p> : null}
        </div>
      )}
      {lastTarget && error && <Button type="button" variant="outline" disabled={pending} onClick={() => void resolve(lastTarget)}>{t('loyalty.customer.qrPage.retry')}</Button>}
    </> : <>
      <div><p className="font-medium" dir="auto">{context.businessName}</p><p className="text-sm" dir="auto">{context.branchName}</p></div>
      {context.status === 'join' ? <>
        <p className="text-sm">{g('steps.join.body')}</p>
        {context.disclosure && <JoinDisclosureCard disclosure={context.disclosure} />}
        <JoinConsentField checked={consent} onChange={setConsent} disabled={pending} />
        <Button type="button" disabled={!consent || pending || !online} onClick={() => void join()}>{t(pending ? 'loyalty.customer.join.joining' : 'loyalty.customer.join.button')}</Button>
        {phoneRequired && <p role="alert">{t('loyalty.customer.checkin.phoneRequired')} <Link className="underline" href={`/loyalty/dashboard/phone?next=${encodeURIComponent('/loyalty/' + context.token)}`}>{t('loyalty.customer.checkin.verifyPhoneLink')}</Link></p>}
      </> : <>
        <p className="text-sm">{g('steps.card.body')}</p>
        <p role="status">{t('loyalty.customer.businessDashboard.points', { points: context.points })}</p>
        {context.rewards.length > 0 && <ul className="list-disc ps-5 text-sm">{context.rewards.map((reward, index) => <li key={index} dir="auto">{reward.name}</li>)}</ul>}
        <CustomerQrDisplay {...context.card} />
        <Link className="text-sm underline" href="/loyalty/dashboard/loyalties">{t('loyalty.customer.businessDashboard.backToWallet')}</Link>
      </>}
      <Button type="button" variant="outline" disabled={pending} onClick={() => { setContext(null); setConsent(false); setError(false); setLastTarget(null); }}>{guide('back')}</Button>
    </>}
    {pending && <p role="status">{t('loyalty.customer.qrPage.loading')}</p>}
    {error && <p role="alert">{t('loyalty.customer.join.error')}</p>}
  </ActivationDialog>;
}
