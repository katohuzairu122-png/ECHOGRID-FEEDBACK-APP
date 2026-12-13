'use client';

import { useActionState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { verifyEmailAction, type VerifyEmailActionState } from '@/lib/actions/auth';
import { Button } from '@/components/ui';

export function VerifyEmailForm({ token, next }: { token: string; next: string }) {
  const t = useTranslations('auth.businessVerification');
  const [state, formAction, pending] = useActionState(verifyEmailAction, {} as VerifyEmailActionState);
  if (state.success) {
    return <div className="flex flex-col gap-4"><p role="status" className="text-sm text-neutral-700">{t('success')}</p><Link href={`/login?next=${encodeURIComponent(state.next ?? next)}`} className="inline-flex h-10 items-center justify-center rounded-md bg-brand-700 px-4 text-sm font-medium text-white hover:opacity-90">{t('login')}</Link></div>;
  }
  return <form action={formAction} className="flex flex-col gap-4"><input type="hidden" name="token" value={token} /><input type="hidden" name="next" value={next} />{state.errorCode && <p role="alert" className="text-sm text-danger">{t(`errors.${state.errorCode}`)}</p>}<Button type="submit" disabled={pending} className="w-full">{pending ? t('verifying') : t('verify')}</Button></form>;
}
