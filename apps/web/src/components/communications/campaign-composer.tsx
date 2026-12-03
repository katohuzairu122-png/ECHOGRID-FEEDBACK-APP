'use client';

import { useActionState, useState } from 'react';
import { useTranslations } from 'next-intl';
import { communicationAction, type CommunicationActionState } from '@/lib/actions/communications';
import { CAMPAIGN_CHANNELS, CAMPAIGN_SEGMENTS } from '@/lib/communications';

/**
 * Draft composer: channel, audience (all members or one customer segment), message. Preview and Estimate read only (nothing is stored or sent); Save stores a DRAFT.
 * Delivery itself is decided later per recipient (consent, suppression, frequency, plan, volume); the estimate shows how many would pass today.
 */
export function CampaignComposer() {
  const t = useTranslations('loyalty.communicationsCentre.composer');
  const tc = useTranslations('loyalty.communicationsCentre');
  const ts = useTranslations('loyalty.rfmSegments.segment');
  const [state, action, pending] = useActionState<CommunicationActionState, FormData>(communicationAction, {});
  const [channel, setChannel] = useState<string>('email');
  const [audience, setAudience] = useState<string>('all_members');
  const input = 'h-9 w-full rounded-md border px-2 text-sm';
  const btn = 'h-9 rounded-md border px-3 text-sm font-medium disabled:opacity-60';
  return (
    <form action={action} className="flex flex-col gap-3 rounded-lg border p-4" data-testid="campaign-composer">
      <h2 className="font-semibold">{t('title')}</h2>
      <label className="flex flex-col gap-1 text-sm">{t('name')}<input name="name" required maxLength={80} className={input} /></label>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">{t('channel')}
          <select name="channel" value={channel} onChange={(e) => setChannel(e.target.value)} className={input}>
            {CAMPAIGN_CHANNELS.map((c) => <option key={c} value={c}>{tc(`channel.${c}`)}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">{t('audience')}
          <select name="audience" value={audience} onChange={(e) => setAudience(e.target.value)} className={input}>
            <option value="all_members">{t('allMembers')}</option>
            <option value="rfm_segment">{t('bySegment')}</option>
          </select>
        </label>
      </div>
      {audience === 'rfm_segment' ? (
        <label className="flex flex-col gap-1 text-sm">{t('segment')}
          <select name="segment" className={input} defaultValue="at_risk">{CAMPAIGN_SEGMENTS.map((s) => <option key={s} value={s}>{ts(s)}</option>)}</select>
        </label>
      ) : null}
      {channel === 'email' ? <label className="flex flex-col gap-1 text-sm">{t('subject')}<input name="subject" maxLength={120} className={input} /></label> : null}
      <label className="flex flex-col gap-1 text-sm">{t('body')}<textarea name="body" required maxLength={1000} rows={5} className="rounded-md border p-2 text-sm" /></label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" name="intent" value="preview" disabled={pending} className={btn}>{t('preview')}</button>
        <button type="submit" name="intent" value="estimate" disabled={pending} className={btn}>{t('estimate')}</button>
        <button type="submit" name="intent" value="create" disabled={pending} className={`${btn} bg-neutral-900 text-white`}>{t('saveDraft')}</button>
      </div>
      {state.errorCode ? <p role="alert" className="text-sm text-red-700">{tc(`error.${state.errorCode}`)}</p> : null}
      {state.done === 'create' ? <p role="status" className="text-sm text-green-700">{t('saved')}</p> : null}
      {state.preview ? (
        <section className="rounded-md border bg-neutral-50 p-3 text-sm" data-testid="campaign-preview" aria-label={t('previewTitle')}>
          <p className="text-xs text-neutral-500">{t('previewNote')}</p>
          {state.preview.subject ? <p className="font-semibold">{state.preview.subject}</p> : null}
          <p className="whitespace-pre-wrap" dir="auto">{state.preview.body}</p>
          <p className="mt-2 text-xs text-neutral-500">{t('characters', { n: state.preview.characters })}{state.preview.smsSegments !== null ? ` · ${t('smsSegments', { n: state.preview.smsSegments })}` : ''}</p>
        </section>
      ) : null}
      {state.estimate ? (
        <section className="rounded-md border p-3 text-sm" data-testid="campaign-estimate" aria-label={t('estimateTitle')}>
          <p><strong>{t('audienceSize', { n: state.estimate.audienceSize })}</strong></p>
          <p data-testid="estimate-eligible">{state.estimate.estimate.eligible === 0 ? t('noneEligible') : t('eligible', { n: state.estimate.estimate.eligible })}{state.estimate.sampled ? ` ${t('sampled', { n: state.estimate.considered })}` : ''}</p>
          {!state.estimate.deliveryAuthorized ? <p className="text-amber-800" role="note">{t('notAuthorized')}</p> : null}
          {Object.keys(state.estimate.estimate.blocked).length > 0 ? (
            <ul className="mt-1 list-disc ps-5 text-xs">{Object.entries(state.estimate.estimate.blocked).map(([reason, n]) => <li key={reason}>{tc(`blockReason.${reason}`)}: {n}</li>)}</ul>
          ) : null}
        </section>
      ) : null}
    </form>
  );
}
