'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { joinLoyaltyAction } from '@/lib/actions/loyalty-customer';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { navigateWithCommittedCookies } from '@/lib/browser-navigation';
import { Button, buttonVariants, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';
import { PoweredByFooter } from '@/components/brand';
import { JoinConsentField } from '@/components/join-consent-field';

interface CheckinPanelProps {
  token: string;
  branchName: string;
  businessName: string;
  signedIn: boolean;
  canJoin: boolean;
}

/** Legacy URL compatibility: enrollment only, never a visit or purchase award. */
export function CheckinPanel({ token, branchName, businessName, signedIn, canJoin }: CheckinPanelProps) {
  const [pending, startTransition] = useTransition();
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState(false);
  const t = useTranslations('loyalty.customer.checkin');
  const join = useTranslations('loyalty.customer.join');
  const invite = useTranslations('loyalty.customer.invite');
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
              <JoinConsentField checked={consent} onChange={setConsent} disabled={pending} />
              <Button disabled={!consent || pending} onClick={() => {
                if (!consent) return;
                setError(false);
                startTransition(async () => {
                  try {
                    await joinLoyaltyAction(token, consent);
                    navigateWithCommittedCookies('/loyalty/dashboard/qr');
                  } catch (err) {
                    rethrowControlFlow(err);
                    setError(true);
                  }
                });
              }}>{pending ? join('joining') : join('button')}</Button>
              {error && <p role="alert">{join('error')}</p>}
              {error && <Link href={`/loyalty/dashboard/phone?next=${encodeURIComponent(here)}`}>{t('verifyPhoneLink')}</Link>}
            </>
          ) : <p role="alert">{join('error')}</p>}
          {signedIn && <Link href="/loyalty/dashboard/community">Community</Link>}
        </CardContent>
      </Card>
      <PoweredByFooter />
    </main>
  );
}
