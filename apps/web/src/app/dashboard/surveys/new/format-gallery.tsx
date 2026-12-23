'use client';

import { useTranslations } from 'next-intl';
import { SURVEY_FORMAT_IDS, type SurveyFormatId } from '@echo-grid-feedback/shared-types';

/** Decorative miniature of each format's interaction. The accessible name and description come from the translated card text. */
function Mini({ format }: { format: SurveyFormatId }) {
  const bar = 'h-1.5 rounded bg-neutral-300';
  const dot = 'h-2.5 w-2.5 rounded-full border border-neutral-400';
  const box = 'h-2.5 w-2.5 rounded-sm border border-neutral-400';
  switch (format) {
    case 'multiple_choice':
      return <div className="flex flex-col gap-1.5">{[true, false, false].map((on, i) => <div key={i} className="flex items-center gap-1.5"><span className={`${dot} ${on ? 'bg-brand-700' : ''}`} /><span className={`${bar} w-14`} /></div>)}</div>;
    case 'yes_no':
      return <div className="flex gap-2"><span className="flex h-7 w-12 items-center justify-center rounded border border-brand-700 bg-brand-50 text-[10px] font-semibold">✓</span><span className="flex h-7 w-12 items-center justify-center rounded border border-neutral-300 text-[10px]">✕</span></div>;
    case 'rating_scale':
      return <div className="flex gap-1">{[1, 2, 3, 4, 5].map((n) => <span key={n} className={`flex h-6 w-6 items-center justify-center rounded border text-[10px] ${n === 4 ? 'border-brand-700 bg-brand-50 font-semibold' : 'border-neutral-300'}`}>{n}</span>)}</div>;
    case 'open_ended':
      return <div className="flex w-28 flex-col gap-1.5 rounded border border-neutral-300 p-1.5"><span className={`${bar} w-full`} /><span className={`${bar} w-4/5`} /><span className={`${bar} w-2/5`} /></div>;
    case 'checklist':
      return <div className="flex flex-col gap-1.5">{[true, true, false].map((on, i) => <div key={i} className="flex items-center gap-1.5"><span className={`${box} ${on ? 'bg-brand-700' : ''}`} /><span className={`${bar} w-14`} /></div>)}</div>;
    case 'visual_reaction':
      return <div className="flex gap-1.5 text-base leading-none">{['😞', '😐', '🙂', '😍'].map((s, i) => <span key={s} className={`rounded p-0.5 ${i === 2 ? 'bg-brand-50 outline outline-1 outline-brand-700' : ''}`}>{s}</span>)}</div>;
    case 'ranking':
      return <div className="flex flex-col gap-1">{[1, 2, 3].map((n) => <div key={n} className="flex items-center gap-1.5"><span className="w-3 text-[10px] font-semibold">{n}</span><span className={`${bar} w-16`} /><span className="text-[10px] text-neutral-500">↕</span></div>)}</div>;
  }
}

/** Format gallery: one card per format, each a radio so the choice is keyboard and screen-reader operable. Each survey uses one format. */
export function FormatGallery({ value, onChange, disabled = false }: { value: SurveyFormatId | null; onChange: (format: SurveyFormatId) => void; disabled?: boolean }) {
  const t = useTranslations('loyalty.surveyFormats');
  return (
    <fieldset className="flex flex-col gap-3" disabled={disabled} data-testid="format-gallery">
      <legend className="text-base font-semibold">{t('gallery.heading')}</legend>
      <p className="text-sm text-neutral-600">{t('gallery.hint')}</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {SURVEY_FORMAT_IDS.map((id) => (
          <label key={id} className="relative block">
            <input type="radio" name="survey-format" value={id} className="peer sr-only" checked={value === id} onChange={() => onChange(id)} data-testid={`format-${id}`} />
            <span className="flex h-full min-h-11 flex-col gap-3 rounded-lg border border-neutral-300 p-4 peer-checked:border-brand-700 peer-checked:bg-brand-50 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2">
              <span aria-hidden="true" className="flex min-h-12 items-center"><Mini format={id} /></span>
              <span className="text-sm font-semibold text-neutral-900">{t(`${id}.name`)}</span>
              <span className="text-xs text-neutral-700">{t(`${id}.description`)}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
