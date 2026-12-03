'use client';

import { useActionState, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { loginWithEmailAction, type EmailAuthState } from '@/lib/actions/customer-email-auth';
import { Button, Input, Label } from '@/components/ui';
import { AuthSplitLayout } from '@/components/auth/auth-split-layout';
import styles from '@/app/login/login.module.css';

const initial: EmailAuthState = {};

/** Email and password sign-in. The action sets the HttpOnly cookies; the client then loads `next` as a fresh document. */
export function EmailLoginForm({
  next,
  recoveryEnabled = false,
}: {
  next: string;
  recoveryEnabled?: boolean;
}) {
  const [state, formAction, pending] = useActionState(loginWithEmailAction, initial);
  const [showPassword, setShowPassword] = useState(false);
  const t = useTranslations('loyalty.customer.emailAuth');
  const tl = useTranslations('auth.login');

  useEffect(() => {
    if (state.success && state.next) window.location.assign(state.next);
  }, [state]);

  return (
    <AuthSplitLayout
      eyebrow={tl('formEyebrow')}
      title={t('signInTitle')}
      description={t('signInDescription')}
    >
      <form action={formAction} className={styles.form} aria-busy={pending}>
        <input type="hidden" name="next" value={next} />
        <div className={styles.field}>
          <Label htmlFor="email">{t('emailLabel')}</Label>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            className={styles.input}
            disabled={pending}
            required
          />
        </div>
        <div className={styles.field}>
          <Label htmlFor="password">{t('passwordLabel')}</Label>
          <Input
            id="password"
            name="password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="current-password"
            className={styles.input}
            disabled={pending}
            required
          />
          <button
            type="button"
            className={styles.textLink}
            aria-pressed={showPassword}
            onClick={() => setShowPassword((visible) => !visible)}
          >
            {showPassword ? tl('hidePassword') : tl('showPassword')}
          </button>
        </div>
        {recoveryEnabled && (
          <Link href="/account/recovery" className={styles.textLink}>
            {t('passwordRecoveryLink')}
          </Link>
        )}
        {state.error && (
          <p role="alert" className={styles.error}>
            {t(`errors.${state.error}`)}
          </p>
        )}
        <Button
          type="submit"
          disabled={pending || state.success === true}
          className={styles.submit}
        >
          {pending ? t('signingIn') : t('signInButton')}
        </Button>
      </form>
      <p className={styles.signup}>
        <Link href={`/loyalty/signup?next=${encodeURIComponent(next)}`}>
          {t('createAccountLink')}
        </Link>
      </p>
      <p className={styles.signup}>
        <Link href={`/loyalty/login?method=phone&next=${encodeURIComponent(next)}`}>
          {t('usePhoneInstead')}
        </Link>
      </p>
    </AuthSplitLayout>
  );
}
