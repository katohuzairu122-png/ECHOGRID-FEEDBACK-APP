'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import {
  requestOtpAction,
  type OtpRequestState,
} from '@/lib/actions/customer-auth';
import { Button, Input, Label } from '@/components/ui';
import { AuthSplitLayout } from '@/components/auth/auth-split-layout';
import styles from '@/app/login/login.module.css';

const requestInitial: OtpRequestState = {};

interface OtpLoginFormProps {
  next: string;
  /** Show the "sign in with email" entry (only when the email feature is on). */
  emailEnabled?: boolean | undefined;
  initialPhone?: string | undefined;
  verifyError?: string | undefined;
}

/**
 * Two-step SMS OTP sign-in. The request step is a Server Action. The verify
 * step is a native document POST: the route sets the httpOnly customer cookie
 * and redirects to the QR loyalty page in one response, so Cloudflare and the
 * browser cannot race a separate client navigation against cookie storage.
 */
export function OtpLoginForm({ next, emailEnabled, initialPhone, verifyError }: OtpLoginFormProps) {
  const [requestState, requestFormAction, requestPending] = useActionState(
    requestOtpAction,
    requestInitial,
  );
  const t = useTranslations('loyalty.customer.login');
  const emailT = useTranslations('loyalty.customer.emailAuth');
  const loginT = useTranslations('auth.login');
  const verificationPhone = requestState.sent ? requestState.phone : initialPhone;
  const codeSent = Boolean(verificationPhone);
  const currentVerifyError = requestState.sent ? undefined : verifyError;

  return (
    <AuthSplitLayout
      eyebrow={loginT('formEyebrow')}
      title={t('title')}
      description={
        codeSent ? t('codeSentDescription', { phone: verificationPhone ?? '' }) : t('phoneDescription')
      }
    >
          {!codeSent ? (
            <form action={requestFormAction} className={styles.form}>
              <div className={styles.field}>
                <Label htmlFor="phone">{t('phoneLabel')}</Label>
                <Input
                  className={styles.input}
                  id="phone"
                  name="phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="+15551234567"
                  required
                />
                <p className={styles.hint}>{t('phoneHint')}</p>
              </div>
              {(requestState.error || currentVerifyError) && (
                <p role="alert" className={styles.error}>
                  {requestState.error || currentVerifyError}
                </p>
              )}
              <Button type="submit" disabled={requestPending} className={styles.submit}>
                {requestPending ? t('sending') : t('sendCode')}
              </Button>
              {emailEnabled ? (
                <Link
                  href={`/loyalty/login?next=${encodeURIComponent(next)}`}
                  className={styles.textLink}
                >
                  {emailT('signInTitle')}
                </Link>
              ) : null}
              {emailEnabled ? (
                <Link href={`/loyalty/signup?next=${encodeURIComponent(next)}`} className={styles.textLink}>
                  {emailT('createAccountLink')}
                </Link>
              ) : null}
            </form>
          ) : (
            <form action="/api/customer-auth/otp/verify" method="post" className={styles.form}>
              <input type="hidden" name="next" value={next} />
              <div className={styles.field}>
                <Label htmlFor="code">{t('codeLabel')}</Label>
                <Input
                  className={styles.input}
                  id="code"
                  name="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  required
                />
              </div>
              {currentVerifyError && (
                <p role="alert" className={styles.error}>
                  {currentVerifyError}
                </p>
              )}
              <Button type="submit" className={styles.submit}>
                {t('verify')}
              </Button>
              <Link
                href={`/loyalty/login?next=${encodeURIComponent(next)}`}
                className={styles.textLink}
              >
                {t('sendCode')}
              </Link>
            </form>
          )}
            </AuthSplitLayout>
  );
}
