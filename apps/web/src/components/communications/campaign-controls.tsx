'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';
import { communicationAction, type CommunicationActionState } from '@/lib/actions/communications';
import { campaignActions, type CampaignStatus } from '@/lib/communications';

/** Row controls: schedule (business-local time), synthetic run and cancel. Run and cancel need an explicit confirmation. The run uses the SYNTHETIC provider: it records what would be sent and contacts nobody. */
export function CampaignControls({ id, status, timezone }: { id: string; status: CampaignStatus; timezone: string }) {
  const t = useTranslations('loyalty.communicationsCentre.controls');
  const tc = useTranslations('loyalty.communicationsCentre');
  const [state, action, pending] = useActionState<CommunicationActionState, FormData>(communicationAction, {});
  const actions = campaignActions(status);
  if (actions.length === 0) return null;
  const btn = 'h-8 rounded-md border px-3 text-xs font-medium disabled:opacity-60';
  return (
    <form action={action} className="flex flex-col gap-2" data-testid="campaign-controls">
      <input type="hidden" name="id" value={id} />
      {actions.includes('schedule') ? (
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-xs">{t('sendAt', { timezone })}<input type="datetime-local" name="at" className="h-8 rounded-md border px-2 text-sm" /></label>
          <button type="submit" name="intent" value="schedule" disabled={pending} className={btn}>{t('schedule')}</button>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="confirm" value="yes" />{t('confirm')}</label>
        {actions.includes('dispatch_synthetic') ? <button type="submit" name="intent" value="dispatch_synthetic" disabled={pending} className={btn}>{t('syntheticRun')}</button> : null}
        {actions.includes('cancel') ? <button type="submit" name="intent" value="cancel" disabled={pending} className={`${btn} border-red-300 text-red-700`}>{t('cancel')}</button> : null}
      </div>
      {state.errorCode ? <p role="alert" className="text-xs text-red-700">{tc(`error.${state.errorCode}`)}</p> : null}
      {state.done === 'schedule' || state.done === 'cancel' ? <p role="status" className="text-xs text-green-700">{t('saved')}</p> : null}
      {state.run ? <p role="status" className="text-xs" data-testid="synthetic-run">{t('runResult', { sent: state.run.sent, blocked: state.run.blocked, failed: state.run.failed })}</p> : null}
    </form>
  );
}
