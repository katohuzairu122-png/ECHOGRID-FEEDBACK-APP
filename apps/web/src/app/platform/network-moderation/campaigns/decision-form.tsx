'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';
import { reasons } from '../moderation';
import { decideCampaignAction, type CampaignDecisionState } from './actions';

const INITIAL: CampaignDecisionState = {};

export function DecisionForm({ id }: { id: string }) {
  const t = useTranslations('platform.communityModeration.campaigns');
  const reasonText = useTranslations('businessCommunity.posts.reasons');
  const [state, action, pending] = useActionState(decideCampaignAction, INITIAL);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <label className="sr-only" htmlFor={`reason-${id}`}>{t('reason')}</label>
      <select id={`reason-${id}`} name="reasonCode" className="rounded-md border border-neutral-300 p-1 text-sm">
        {reasons.map((r) => <option key={r} value={r}>{reasonText(r)}</option>)}
      </select>
      <button type="submit" name="decision" value="approve" disabled={pending} className="rounded-md border border-neutral-300 px-2 py-1 text-sm">{t('approve')}</button>
      <button type="submit" name="decision" value="reject" disabled={pending} className="rounded-md border border-neutral-300 px-2 py-1 text-sm">{t('reject')}</button>
      {state.ok ? <span role="status" className="text-sm">{t('done')}</span> : null}
      {state.error ? <span role="alert" className="text-sm">{t('failed')}</span> : null}
    </form>
  );
}
