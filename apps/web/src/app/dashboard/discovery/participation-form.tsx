'use client';

import { useActionState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui';
import { setDiscoveryParticipationAction, type DiscoveryFormState } from '@/lib/actions/discovery';

const INITIAL: DiscoveryFormState = {};

/** Explicit opt-in (with an unticked acknowledgement) and one-click withdrawal. Nothing is pre-ticked and nothing is enabled by default. */
export function ParticipationForm({ participating, eligible }: { participating: boolean; eligible: boolean }) {
  const t = useTranslations('common.discovery.business');
  const router = useRouter();
  const [state, action, pending] = useActionState(async (previous: DiscoveryFormState, form: FormData) => {
    const next = await setDiscoveryParticipationAction(previous, form);
    if (next.ok) router.refresh();
    return next;
  }, INITIAL);
  return (
    <form action={action} className="grid min-w-0 gap-4">
      {participating ? (
        <>
          <input type="hidden" name="intent" value="withdraw" />
          <Button type="submit" variant="outline" disabled={pending}>{t('withdraw')}</Button>
        </>
      ) : (
        <>
          <input type="hidden" name="intent" value="opt_in" />
          <label className="flex min-w-0 items-start gap-3 text-sm text-neutral-900">
            <input type="checkbox" name="acknowledge" value="yes" className="mt-1 size-4 shrink-0" disabled={!eligible} />
            <span className="min-w-0 break-words">{t('acknowledge')}</span>
          </label>
          <Button type="submit" disabled={pending || !eligible}>{t('optIn')}</Button>
        </>
      )}
      <p role="status" aria-live="polite" className="min-h-5 text-sm text-neutral-800">
        {state.ok === 'opted_in' ? t('optedIn') : state.ok === 'withdrawn' ? t('withdrawnDone') : null}
      </p>
      {state.error ? <p role="alert" className="text-sm text-danger">{t(`errors.${state.error}`)}</p> : null}
    </form>
  );
}
