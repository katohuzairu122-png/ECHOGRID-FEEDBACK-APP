'use client';

import { useActionState, useEffect, useState } from 'react';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { signupAction, requestEmailVerificationAction, type AuthActionState, type ResendVerificationActionState } from '@/lib/actions/auth';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label } from '@/components/ui';
import { LogoMark, HomeLogoLink } from '@/components/brand';
import { safeInternalPath } from '@/lib/safe-redirect';

const initialState: AuthActionState = {};
const initialResendState: ResendVerificationActionState = {};

export function SignupForm() {
  const [next, setNext] = useState('/dashboard');
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get('next');
    setNext(safeInternalPath(requested, '/dashboard'));
  }, []);
  const [state, formAction, pending] = useActionState(signupAction, initialState);
  const [resendState, resendAction, resendPending] = useActionState(requestEmailVerificationAction, initialResendState);
  // i18n & Multi-Currency Block 4 -- see login/page.tsx's identical note on
  // state.error staying untranslated.
  const t = useTranslations('auth.signup');
  const verification = useTranslations('auth.businessVerification');
  const format = useFormatter();

  return (
    <main data-ws-root="" className="relative isolate flex min-h-screen flex-col items-center justify-center gap-8 overflow-hidden bg-neutral-50 px-4 py-8 sm:px-8">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 grid place-items-center overflow-hidden text-brand-700 opacity-[0.06] forced-colors:hidden print:hidden">
        <LogoMark monochrome size={720} className="h-auto w-[115vw] max-w-[45rem]" />
      </div>
      <HomeLogoLink iconSize={40} />
      <Card className="w-full max-w-sm">
        <CardHeader>
          <p className="w-fit rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">{t('businessBadge')}</p>
          <CardTitle>{t('title')}</CardTitle>
          <CardDescription>{t('description')}</CardDescription>
        </CardHeader>
        <CardContent>
          {state.verificationSent ? (
            <div className="flex flex-col gap-4">
              <p role="status" className="text-sm text-neutral-700">
                {t('verificationDelivery')} {state.email && <bdi dir="ltr" className="font-semibold">{state.email}</bdi>}{' '}
                {t('verificationExpiry', { minutes: format.number(60) })}
              </p>
              {resendState.verificationSent ? (
                <p role="status" className="text-sm text-neutral-600">{t('resendAccepted')}</p>
              ) : (
                <form action={resendAction} className="flex flex-col gap-3">
                  <input type="hidden" name="email" value={state.email ?? ''} />
                  <input type="hidden" name="next" value={state.next ?? '/dashboard'} />
                  {resendState.errorCode && <p role="alert" className="text-sm text-danger">{verification(`errors.${resendState.errorCode}`)}</p>}
                  <Button type="submit" variant="outline" disabled={resendPending} className="w-full">
                    {resendPending ? t('resendingVerification') : t('resendVerification')}
                  </Button>
                </form>
              )}
              <Link href={`/login?next=${encodeURIComponent(state.next ?? '/dashboard')}`} className="text-center text-sm font-medium text-brand-700 hover:underline">{verification('login')}</Link>
            </div>
          ) : (
          <form action={formAction} className="flex flex-col gap-4">
            <input type="hidden" name="next" value={next} />
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="fullName">{t('fullNameLabel')}</Label>
              <Input id="fullName" name="fullName" autoComplete="name" required />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="email">{t('emailLabel')}</Label>
              <Input id="email" name="email" type="email" autoComplete="email" required />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="password">{t('passwordLabel')}</Label>
              <Input
                id="password"
                name="password"
                type="password"
                autoComplete="new-password"
                minLength={12}
                required
              />
              <p className="text-xs text-neutral-500">{t('passwordHint')}</p>
            </div>
            <div className="flex items-start gap-2">
              <input
                id="acceptTerms"
                name="acceptTerms"
                type="checkbox"
                required
                className="mt-1 h-4 w-4 rounded border-neutral-300 text-brand-700"
              />
              <Label htmlFor="acceptTerms" className="text-sm font-normal leading-5 text-neutral-600">
                {t('acceptTermsPrefix')}{' '}
                <Link href="/terms" target="_blank" className="font-medium text-brand-700 hover:underline">
                  {t('termsLink')}
                </Link>{' '}
                {t('and')}{' '}
                <Link href="/privacy" target="_blank" className="font-medium text-brand-700 hover:underline">
                  {t('privacyLink')}
                </Link>
                .
              </Label>
            </div>
            {state.error && (
              <p role="alert" className="text-sm text-danger">
                {state.error}
              </p>
            )}
            <Button type="submit" disabled={pending} className="w-full">
              {pending ? t('submitPending') : t('submit')}
            </Button>
          </form>
          )}
          <p className="mt-4 text-center text-sm text-neutral-500">
            {t('customerPrompt')}{' '}
            <Link href="/loyalty/join" className="font-medium text-brand-700 hover:underline">
              {t('customerLink')}
            </Link>
          </p>
          <p className="mt-2 text-center text-sm text-neutral-500">
            {t('hasAccount')}{' '}
            <Link href={`/login?next=${encodeURIComponent(next)}`} className="font-medium text-brand-700 hover:underline">
              {t('loginLink')}
            </Link>
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
