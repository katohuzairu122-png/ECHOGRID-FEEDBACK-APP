'use client';

import { useActionState } from 'react';
import { useTranslations } from 'next-intl';
import { rfmAction, type RfmState } from '@/lib/actions/rfm';
import { RFM_SEGMENTS, RULE_ROWS, sortedSegments } from '@/lib/rfm';

const input = 'h-10 w-full rounded-md border border-neutral-300 px-3 text-sm';

/** New RFM configuration: thresholds and rules are entered by the business; nothing is pre-filled or assumed. Preview shows counts without storing. */
export function RfmConfigForm() {
  const t = useTranslations('loyalty.rfmSegments.form');
  const s = useTranslations('loyalty.rfmSegments.segment');
  const [state, action, pending] = useActionState<RfmState, FormData>(rfmAction, {});
  return (
    <form action={action} className="flex flex-col gap-4" aria-label={t('title')}>
      <h2 className="text-lg font-semibold">{t('title')}</h2>
      <p className="text-sm text-neutral-600">{t('help')}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm font-medium">{t('recencyBounds')}<input name="recencyDayBounds" className={input} inputMode="numeric" dir="ltr" placeholder="30, 60, 90" /></label>
        <label className="flex flex-col gap-1 text-sm font-medium">{t('frequencyBounds')}<input name="frequencyBounds" className={input} inputMode="numeric" dir="ltr" placeholder="2, 5" /></label>
        <label className="flex flex-col gap-1 text-sm font-medium">{t('monetaryBounds')}<input name="monetaryBounds" className={input} inputMode="decimal" dir="ltr" placeholder="10.000, 50.000" /></label>
        <label className="flex flex-col gap-1 text-sm font-medium">{t('lookback')}<input name="lookbackDays" className={input} inputMode="numeric" dir="ltr" /></label>
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">{t('rules')}</legend>
        <p className="text-xs text-neutral-500">{t('rulesHelp')}</p>
        {Array.from({ length: RULE_ROWS }, (_, i) => (
          <div key={i} className="grid grid-cols-2 gap-2 rounded-md border border-neutral-200 p-2 sm:grid-cols-4 lg:grid-cols-8">
            <select name={`rule${i}Segment`} aria-label={t('ruleSegment', { n: i + 1 })} className={`${input} col-span-2`} defaultValue="">
              <option value="">{t('ruleNone')}</option>
              {RFM_SEGMENTS.filter((x) => x !== 'unclassified').map((x) => <option key={x} value={x}>{s(x)}</option>)}
            </select>
            {(['Recency', 'Frequency', 'Monetary'] as const).flatMap((d) => (['Min', 'Max'] as const).map((m) => (
              <input key={`${d}${m}`} name={`rule${i}${d}${m}`} aria-label={t(`range.${d}${m}`, { n: i + 1 })} placeholder={t(`range.${d}${m}`, { n: i + 1 })} className={input} inputMode="numeric" dir="ltr" />
            )))}
            <input name={`rule${i}First`} aria-label={t('firstPurchase', { n: i + 1 })} placeholder={t('firstPurchase', { n: i + 1 })} className={input} inputMode="numeric" dir="ltr" />
          </div>
        ))}
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <button type="submit" name="intent" value="preview" disabled={pending} className="h-10 rounded-md border border-neutral-300 px-4 text-sm font-medium">{t('preview')}</button>
        <button type="submit" name="intent" value="create" disabled={pending} className="h-10 rounded-md bg-brand-600 px-4 text-sm font-medium text-white">{t('saveDraft')}</button>
      </div>
      <div role="status" aria-live="polite" className="text-sm">
        {state.errorCode ? <p className="text-red-700" data-testid="rfm-error">{t(`error.${state.errorCode}`)}{state.errorCode === 'INVALID' && state.detail ? `: ${state.detail}` : ''}</p> : null}
        {state.saved === 'draft' ? <p data-testid="rfm-saved">{t('savedDraft')}</p> : null}
        {state.preview ? (
          <ul data-testid="rfm-preview" className="grid grid-cols-2 gap-1 sm:grid-cols-3">
            {sortedSegments(state.preview).map((r) => <li key={r.segment}>{s(r.segment)}: <bdi>{r.count}</bdi></li>)}
          </ul>
        ) : null}
      </div>
    </form>
  );
}
