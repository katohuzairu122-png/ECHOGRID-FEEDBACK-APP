'use client';

import Link from 'next/link';
import { useActionState, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { acceptStaffInvitationAction, type AcceptStaffInvitationState } from '@/lib/actions/staff-invitation';
import { Button, buttonVariants, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';

const STORAGE_KEY = 'tentaship.staffInvitationToken';
const TOKEN_PATTERN = /^psi_[A-Za-z0-9_-]{43}$/;
const RETURN_PATH = '/platform/staff/accept';
const initialState: AcceptStaffInvitationState = {};

/** Reads the token from the fragment once, keeps it only in sessionStorage (survives sign-in), and removes it from the address bar. */
export function readInvitationToken(win: Pick<Window, 'location' | 'history' | 'sessionStorage'>): string | null {
  const fromHash = new URLSearchParams(win.location.hash.replace(/^#/, '')).get('token');
  if (fromHash !== null) {
    win.history.replaceState(null, '', win.location.pathname + win.location.search);
    if (TOKEN_PATTERN.test(fromHash)) {
      try { win.sessionStorage.setItem(STORAGE_KEY, fromHash); } catch { /* storage unavailable: token is used for this page view only */ }
      return fromHash;
    }
  }
  try {
    const stored = win.sessionStorage.getItem(STORAGE_KEY);
    return stored !== null && TOKEN_PATTERN.test(stored) ? stored : null;
  } catch { return null; }
}

function Accept({ token }: { token: string }) {
  const t = useTranslations('auth.staffInvitation');
  const [state, action, pending] = useActionState(acceptStaffInvitationAction.bind(null, token), initialState);
  useEffect(() => {
    if (state.accepted) {
      try { window.sessionStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
      window.location.assign('/platform');
    }
  }, [state.accepted]);
  return (
    <form action={action} className="flex flex-col gap-3">
      <Button className="w-full" type="submit" disabled={pending || state.accepted === true}>{pending ? t('accepting') : t('accept')}</Button>
      {state.accepted && <p role="status" className="text-sm text-neutral-700">{t('success')}</p>}
      {state.errorCode && <p role="alert" className="text-sm text-danger">{t(`errors.${state.errorCode === 'signIn' ? 'invalid' : state.errorCode}`)}</p>}
    </form>
  );
}

export function StaffInvitationAccept({ signedIn }: { signedIn: boolean }) {
  const t = useTranslations('auth.staffInvitation');
  const [token, setToken] = useState<string | null | undefined>(undefined);
  useEffect(() => { setToken(readInvitationToken(window)); }, []);
  const next = encodeURIComponent(RETURN_PATH);
  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent>
        {token === undefined ? null : token === null ? (
          <p role="alert" className="text-sm text-danger">{t('missingToken')}</p>
        ) : signedIn ? (
          <Accept token={token} />
        ) : (
          <div className="flex flex-col gap-3">
            <Link className={buttonVariants()} href={`/login?next=${next}`}>{t('login')}</Link>
            <Link className={buttonVariants({ variant: 'outline' })} href={`/signup?next=${next}`}>{t('signup')}</Link>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
