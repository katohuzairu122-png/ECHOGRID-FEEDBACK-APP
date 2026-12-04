'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui';
import { businessPublicProfileAction, type PublicProfileFormState } from '@/lib/actions/business-public-profile';

const initial: PublicProfileFormState = {};

/** A11: withdraw a live listing, or put a withdrawn one back (no new review needed: the approved content is unchanged). */
export function PublicProfileStatusActions({ intent, version }: { intent: 'withdraw' | 'republish'; version: number }) {
  const t = useTranslations('dashboard.publicProfile');
  const [state, formAction, pending] = useActionState(businessPublicProfileAction, initial);
  return (
    <form action={formAction} className="flex flex-col items-start gap-2" aria-busy={pending}>
      <input type="hidden" name="intent" value={intent} />
      <input type="hidden" name="version" value={version} />
      <Button type="submit" variant={intent === 'withdraw' ? 'outline' : 'primary'} disabled={pending}>
        {intent === 'withdraw' ? t('withdraw') : t('republish')}
      </Button>
      <p role="status" aria-live="polite" className="text-sm">
        {state.errorCode ? <span className="text-danger">{t(`errors.${state.errorCode}`)}</span> : null}
      </p>
    </form>
  );
}
