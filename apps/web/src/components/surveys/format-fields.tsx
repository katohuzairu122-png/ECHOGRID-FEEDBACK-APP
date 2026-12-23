'use client';

import { useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { SurveyQuestionValidation } from '@echo-grid-feedback/shared-types';

/**
 * SURVEY-01 respondent controls for the formats the generic form cannot express: Rating Scale (numbers or stars with end labels),
 * Visual Reaction (labelled faces), Ranking (move up / move down, no drag required) and the Checklist selection limit.
 * One renderer serves the real respondent form and the creator's live preview, so what the creator sees is what is served.
 * Controls are native radios/checkboxes/buttons: keyboard and screen-reader behaviour comes from the platform, hit areas are 44 px.
 */
export interface FormatQuestion {
  id: string;
  label: string;
  type: string;
  required: boolean;
  options: string[] | null;
  validation: SurveyQuestionValidation | null;
}
export type FormatValue = string | number | boolean | string[] | undefined;

export const isRatingQuestion = (q: FormatQuestion) => q.type === 'rating';
export const isReactionQuestion = (q: FormatQuestion) => q.type === 'single_choice' && (q.validation?.symbols?.length ?? 0) > 0;
export const isRankingQuestion = (q: FormatQuestion) => q.type === 'ranking';
export const isLimitedChecklist = (q: FormatQuestion) => q.type === 'multi_choice' && (q.validation?.maxSelections !== undefined || q.validation?.minSelections !== undefined);
/** True when this question needs a format control instead of the generic text/radio/checkbox rendering. */
export const needsFormatField = (q: FormatQuestion) => isRatingQuestion(q) || isReactionQuestion(q) || isRankingQuestion(q) || isLimitedChecklist(q);

const choiceBase = 'flex min-h-11 min-w-11 cursor-pointer flex-col items-center justify-center gap-1 rounded-md border border-neutral-300 px-3 py-2 text-sm peer-checked:border-brand-700 peer-checked:bg-brand-50 peer-checked:font-semibold peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2';

export function FormatQuestionField({ question, value, onChange, tag }: { question: FormatQuestion; value: FormatValue; onChange: (value: FormatValue) => void; tag: React.ReactNode }) {
  const t = useTranslations('loyalty.surveyFormats.respond');
  const group = useId();
  const v = question.validation ?? {};
  const legend = (<legend className="text-sm font-medium">{question.label}{tag}{v.helper ? <span className="mt-1 block text-xs font-normal text-neutral-600">{v.helper}</span> : null}</legend>);

  if (isRatingQuestion(question)) {
    const min = v.min ?? 1, max = v.max ?? 5, step = v.step ?? 1;
    const points: number[] = [];
    for (let n = min; n <= max; n += step) points.push(n);
    const stars = v.display === 'star';
    return (
      <fieldset className="flex flex-col gap-2" data-format="rating_scale">
        {legend}
        <div role="radiogroup" aria-label={question.label} className="flex flex-wrap gap-2">
          {points.map((n) => (
            <label key={n} className="relative">
              <input type="radio" name={group} className="peer sr-only" checked={value === n} onChange={() => onChange(n)} aria-label={t('scalePoint', { value: n, max })} />
              <span className={choiceBase}>
                {stars ? <span aria-hidden="true" className="text-lg">{typeof value === 'number' && n <= value ? '★' : '☆'}</span> : <span>{n}</span>}
              </span>
            </label>
          ))}
        </div>
        {(v.lowLabel || v.highLabel) ? (
          <p className="flex justify-between gap-3 text-xs text-neutral-600"><span>{v.lowLabel ?? ''}</span>{v.midLabel ? <span>{v.midLabel}</span> : null}<span>{v.highLabel ?? ''}</span></p>
        ) : null}
      </fieldset>
    );
  }

  if (isReactionQuestion(question)) {
    const options = question.options ?? [];
    return (
      <fieldset className="flex flex-col gap-2" data-format="visual_reaction">
        {legend}
        <div role="radiogroup" aria-label={question.label} className="grid grid-cols-[repeat(auto-fit,minmax(4.5rem,1fr))] gap-2">
          {options.map((option, i) => (
            <label key={option} className="relative">
              <input type="radio" name={group} className="peer sr-only" checked={value === option} onChange={() => onChange(option)} />
              <span className={choiceBase}>
                <span aria-hidden="true" className="text-2xl leading-none">{v.symbols?.[i] ?? ''}</span>
                <span className="text-center text-xs">{option}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
    );
  }

  if (isRankingQuestion(question)) return <RankingControl question={question} value={value} onChange={onChange} legend={legend} />;

  // Checklist with a selection limit: checkboxes, a live count, and the extra options disabled (not hidden) at the maximum.
  const options = question.options ?? [];
  const selected = Array.isArray(value) ? value : [];
  const max = v.maxSelections;
  const atMax = max !== undefined && selected.length >= max;
  return (
    <fieldset className="flex flex-col gap-2" data-format="checklist">
      {legend}
      <div className="flex flex-col gap-2">
        {options.map((option) => {
          const checked = selected.includes(option);
          return (
            <label key={option} className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" checked={checked} disabled={!checked && atMax} onChange={(e) => onChange(e.target.checked ? [...selected, option] : selected.filter((x) => x !== option))} />
              {option}
            </label>
          );
        })}
      </div>
      <p role="status" className="text-xs text-neutral-600">
        {max !== undefined ? t('selectedOfMax', { count: selected.length, max }) : t('selectedCount', { count: selected.length })}
        {(v.minSelections ?? 0) > 1 ? ` · ${t('selectAtLeast', { min: v.minSelections ?? 0 })}` : ''}
      </p>
    </fieldset>
  );
}

/** Ranking: the full list is always on screen; only the top-N (or all) positions are submitted, and only after the respondent acts. */
function RankingControl({ question, value, onChange, legend }: { question: FormatQuestion; value: FormatValue; onChange: (value: FormatValue) => void; legend: React.ReactNode }) {
  const t = useTranslations('loyalty.surveyFormats.respond');
  const v = question.validation ?? {};
  const options = question.options ?? [];
  const target = v.maxRanked !== undefined ? Math.min(v.maxRanked, options.length) : options.length;
  const [order, setOrder] = useState<string[]>(() => (Array.isArray(value) ? [...value, ...options.filter((o) => !value.includes(o))] : options));
  const confirmed = Array.isArray(value) && value.length === target;
  const commit = (next: string[]) => { setOrder(next); onChange(next.slice(0, target)); };
  const move = (from: number, delta: -1 | 1) => {
    const to = from + delta;
    if (to < 0 || to >= order.length) return;
    const next = [...order];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item as string);
    // Reordering never submits: it only withdraws an earlier confirmation, so the saved answer is always an order the respondent confirmed.
    setOrder(next);
    if (confirmed) onChange(undefined);
  };
  return (
    <fieldset className="flex flex-col gap-2" data-format="ranking">
      {legend}
      <p className="text-xs text-neutral-600">{v.topLabel ? t('rankTop', { label: v.topLabel }) : t('rankTopDefault')}{v.bottomLabel ? ` · ${t('rankBottom', { label: v.bottomLabel })}` : ''}</p>
      {target < options.length ? <p className="text-xs text-neutral-600">{t('rankTopN', { count: target })}</p> : null}
      <ol className="flex flex-col gap-2">
        {order.map((option, i) => {
          const counted = i < target;
          return (
            <li key={option} className={`flex items-center gap-2 rounded-md border px-3 py-2 text-sm ${counted ? 'border-neutral-300' : 'border-dashed border-neutral-300 text-neutral-500'}`}>
              <span className="w-6 shrink-0 text-center font-semibold" aria-hidden="true">{counted ? i + 1 : '–'}</span>
              <span className="min-w-0 flex-1 break-words">{option}<span className="sr-only"> {counted ? t('rankPosition', { position: i + 1, total: target }) : t('rankNotCounted')}</span></span>
              <button type="button" className="min-h-11 min-w-11 rounded-md border border-neutral-300 disabled:opacity-40" disabled={i === 0} onClick={() => move(i, -1)} aria-label={t('moveUp', { option })}><span aria-hidden="true">↑</span></button>
              <button type="button" className="min-h-11 min-w-11 rounded-md border border-neutral-300 disabled:opacity-40" disabled={i === order.length - 1} onClick={() => move(i, 1)} aria-label={t('moveDown', { option })}><span aria-hidden="true">↓</span></button>
            </li>
          );
        })}
      </ol>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="min-h-11 rounded-md border border-neutral-300 px-3 text-sm font-medium" onClick={() => commit(order)} aria-pressed={confirmed}>{confirmed ? t('rankConfirmed') : t('rankConfirm')}</button>
        <span role="status" className="text-xs text-neutral-600">{confirmed ? t('rankSet') : t('rankNotSet')}</span>
      </div>
    </fieldset>
  );
}
