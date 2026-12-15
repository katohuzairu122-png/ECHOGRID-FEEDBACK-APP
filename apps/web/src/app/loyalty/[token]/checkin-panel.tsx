'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { JoinDisclosureDto } from '@echo-grid-feedback/shared-types';
import { enrollFromQrAction } from '@/lib/actions/loyalty-customer';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { navigateWithCommittedCookies } from '@/lib/browser-navigation';
import { Button, buttonVariants, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';
import { PoweredByFooter } from '@/components/brand';
import { JoinConsentField } from '@/components/join-consent-field';
import { JoinDisclosureCard } from '@/components/legal-center/join-disclosure-card';

interface CheckinPanelProps {
  token: string;
  branchName: string;
  businessName: string;
  signedIn: boolean;
  canJoin: boolean;
  /** LEGAL-CENTER-01E: present only while the API gate is on. */
  disclosure?: Extract<JoinDisclosureDto, { active: true }> | null;
}

/** Legacy URL compatibility: enrollment only, never a visit or purchase award. */
export function CheckinPanel({ token, branchName, businessName, signedIn, canJoin, disclosure = null }: CheckinPanelProps) {
  const [disclosureProblem, setDisclosureProblem] = useState<'required' | 'stale' | null>(null);
  const [pending, startTransition] = useTransition();
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState(false);
  const [phoneRequired, setPhoneRequired] = useState(false);
  const t = useTranslations('loyalty.customer.checkin');
  const join = useTranslations('loyalty.customer.join');
  const activity = useTranslations('loyalty.customer.qrActivity');
  const invite = useTranslations('loyalty.customer.invite');
  const d = useTranslations('legal.joinDisclosure');
  const here = `/loyalty/${encodeURIComponent(token)}`;
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-neutral-50 p-4 sm:p-8">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>{t('welcome', { branchName })}</CardTitle>
          <CardDescription>{businessName}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {!signedIn ? (
            <>
              <Link href={`/loyalty/login?next=${encodeURIComponent(here)}`} className={buttonVariants({ size: 'lg' })}>{invite('signIn')}</Link>
              <Link href={`/loyalty/signup?next=${encodeURIComponent(here)}`} className={buttonVariants({ variant: 'outline', size: 'lg' })}>{invite('createAccount')}</Link>
            </>
          ) : canJoin ? (
            <>
              {disclosure ? <JoinDisclosureCard disclosure={disclosure} /> : null}
              <JoinConsentField checked={consent} onChange={setConsent} disabled={pending} />
              <Button disabled={!consent || pending} onClick={() => {
                if (!consent) return;
                setError(false);
                setPhoneRequired(false);
                setDisclosureProblem(null);
                startTransition(async () => {
                  try {
                    const result = await (disclosure ? enrollFromQrAction(token, consent, disclosure.digest) : enrollFromQrAction(token, consent));
                    if (result.joined) navigateWithCommittedCookies('/loyalty/dashboard/qr');
                    else if (result.phoneRequired) setPhoneRequired(true);
                    else if (result.code === 'JOIN_DISCLOSURE_STALE' || result.code === 'JOIN_DISCLOSURE_REQUIRED') {
                      setDisclosureProblem(result.code === 'JOIN_DISCLOSURE_STALE' ? 'stale' : 'required');
                      navigateWithCommittedCookies(here);
                    }
                    else setError(true);
                  } catch (err) {
                    rethrowControlFlow(err);
                    setError(true);
                  }
                });
              }}>{pending ? join('joining') : join('button')}</Button>
              {disclosureProblem && <p role="alert">{d(`errors.${disclosureProblem}`)}</p>}
              {error && <p role="alert">{join('error')}</p>}
              {phoneRequired && <div role="alert"><p>{t('phoneRequired')}</p><Link href={`/loyalty/dashboard/phone?next=${encodeURIComponent(here)}`}>{t('verifyPhoneLink')}</Link></div>}
            </>
          ) : <p role="alert">{join('error')}</p>}
          {signedIn && <Link href="/loyalty/dashboard/community">{activity('community')}</Link>}
        </CardContent>
      </Card>
      <PoweredByFooter />
    </main>
  );
}
