'use client';

import { useActionState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { activateTicketAction, claimOfferAction, type TcsaCustomerState } from '@/lib/actions/tcsa';

/** Claim an offer or activate a ticket. The server action sends only the id; the API decides whether this customer qualifies. */
export function OfferActionButton({ kind, id }: { kind: 'claim' | 'activate'; id: string }) {
  const t = useTranslations('loyalty.customer.offers');
  const router = useRouter();
  const [state, action, pending] = useActionState<TcsaCustomerState, FormData>(kind === 'claim' ? claimOfferAction : activateTicketAction, {});
  useEffect(() => { if (state.ok) router.refresh(); }, [state.ok, router]);
  return (
    <form action={action} className="inline-flex flex-col items-start gap-1">
      <input type="hidden" name="id" value={id} />
      <button type="submit" disabled={pending} className="min-h-11 rounded-md border border-neutral-300 px-3 text-sm font-medium disabled:opacity-60">{pending ? t('working') : t(`action.${kind}`)}</button>
      {state.error ? <span role="alert" className="text-xs text-red-700">{t(`errors.${state.error}`)}</span> : null}
    </form>
  );
}
