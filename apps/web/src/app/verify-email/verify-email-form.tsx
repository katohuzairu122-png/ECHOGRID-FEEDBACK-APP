'use client';

import { useActionState } from 'react';
import Link from 'next/link';
import { verifyEmailAction, type PasswordResetActionState } from '@/lib/actions/auth';
import { Button } from '@/components/ui';

export function VerifyEmailForm({ token, next }: { token: string; next: string }) {
  const [state, formAction, pending] = useActionState(verifyEmailAction, {} as PasswordResetActionState);
  if (state.success) {
    return <div className="flex flex-col gap-4"><p role="status" className="text-sm text-neutral-700">Your email is verified. You can now sign in to continue business onboarding.</p><Link href={`/login?next=${encodeURIComponent(state.next ?? next)}`} className="inline-flex h-10 items-center justify-center rounded-md bg-brand-700 px-4 text-sm font-medium text-white hover:opacity-90">Continue to login</Link></div>;
  }
  return <form action={formAction} className="flex flex-col gap-4"><input type="hidden" name="token" value={token} /><input type="hidden" name="next" value={next} />{state.error && <p role="alert" className="text-sm text-danger">{state.error}</p>}<Button type="submit" disabled={pending} className="w-full">{pending ? 'Verifying…' : 'Verify email'}</Button></form>;
}
