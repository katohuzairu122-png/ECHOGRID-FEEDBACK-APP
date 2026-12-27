'use client';

import { startTransition, useActionState, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { communicationAction, type CommunicationActionState } from '@/lib/actions/communications';
import { CAMPAIGN_CHANNELS, CAMPAIGN_SEGMENTS } from '@/lib/communications';
import { GuidedProgress, useGuidedFlow } from '@/components/guided-flow';

const STEPS = ['compose', 'check', 'save'] as const;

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
  // GUIDED-UX-01F: compose, check (preview and estimate), then save the draft. Fields stay mounted (hidden) so one form submits every value, and the
  // action is dispatched from onSubmit: a React form `action` resets every uncontrolled field after the action completes, which wiped the typed
  // message after Preview or Estimate.
  const tb = useTranslations('dashboard.surveys.builder');
  const flow = useGuidedFlow({ steps: STEPS, issueCount: (id) => (id === 'check' && !state.preview ? 1 : 0), lenientSteps: ['compose', 'save'] });
  const show = (id: (typeof STEPS)[number]) => flow.stepId === id;
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    // Native validation cannot focus a required field on a hidden step, so it is done here and the form returns to the first step.
    if (!form.checkValidity()) { flow.goTo('compose'); requestAnimationFrame(() => form.reportValidity()); return; }
    const data = new FormData(form, (event.nativeEvent as SubmitEvent).submitter);
    startTransition(() => action(data));
  };
  const input = 'h-9 w-full rounded-md border px-2 text-sm';
  const btn = 'h-9 rounded-md border px-3 text-sm font-medium disabled:opacity-60';
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3 rounded-lg border p-4" data-testid="campaign-composer">
      <h2 className="font-semibold">{t('title')}</h2>
      <GuidedProgress steps={STEPS.map((id, i) => ({ id, label: [t('title'), t('previewTitle'), t('saveDraft')][i] ?? id }))} currentId={flow.stepId} label={tb('stepsLabel')} statusText={`${flow.index + 1}/${flow.count}`} completed={flow.completed} />
      <div hidden={!show('compose')} className="flex flex-col gap-3">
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
      </div>
      <div className="flex flex-wrap gap-2">
        {!flow.isFirst ? <button type="button" onClick={flow.back} className={btn} data-testid="campaign-back">{tb('back')}</button> : null}
        {!flow.isLast ? <button type="button" onClick={() => { flow.next(); }} className={btn} data-testid="campaign-next">{tb('next')}</button> : null}
        {!show('save') ? <button type="submit" name="intent" value="preview" disabled={pending} className={btn}>{t('preview')}</button> : null}
        {!show('save') ? <button type="submit" name="intent" value="estimate" disabled={pending} className={btn}>{t('estimate')}</button> : null}
        <button type="submit" name="intent" value="create" disabled={pending} className={`${btn} ws-solid`}>{t('saveDraft')}</button>
      </div>
      {state.errorCode ? <p role="alert" className="text-sm text-red-700">{tc(`error.${state.errorCode}`)}</p> : null}
      {state.done === 'create' ? <p role="status" className="text-sm text-green-700">{t('saved')}</p> : null}
      {state.preview ? (
        <section hidden={show('compose')} className="rounded-md border bg-neutral-50 p-3 text-sm" data-testid="campaign-preview" aria-label={t('previewTitle')}>
          <p className="text-xs text-neutral-500">{t('previewNote')}</p>
          {state.preview.subject ? <p className="font-semibold">{state.preview.subject}</p> : null}
          <p className="whitespace-pre-wrap" dir="auto">{state.preview.body}</p>
          <p className="mt-2 text-xs text-neutral-500">{t('characters', { n: state.preview.characters })}{state.preview.smsSegments !== null ? ` · ${t('smsSegments', { n: state.preview.smsSegments })}` : ''}</p>
        </section>
      ) : null}
      {state.estimate ? (
        <section hidden={show('compose')} className="rounded-md border p-3 text-sm" data-testid="campaign-estimate" aria-label={t('estimateTitle')}>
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
