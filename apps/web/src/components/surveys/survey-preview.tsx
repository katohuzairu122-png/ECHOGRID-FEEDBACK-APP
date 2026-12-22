'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { compileFormatConfig, type SurveyFormatConfig, type SurveyFormatId } from '@echo-grid-feedback/shared-types';
import { FormatQuestionField, needsFormatField, type FormatQuestion, type FormatValue } from './format-fields';

/** Live preview of a format survey: the real respondent controls (nothing is submitted or stored). A configuration with problems shows none. */
export function FormatSurveyPreview({ format, config, title, description }: { format: SurveyFormatId; config: SurveyFormatConfig; title: string; description: string }) {
  const t = useTranslations('dashboard.surveys');
  const tf = useTranslations('loyalty.surveyFormats.respond');
  const [values, setValues] = useState<Record<string, FormatValue>>({});
  const compiled = compileFormatConfig(format, config);
  const tag = (required: boolean) => <span className="ms-2 text-xs font-normal text-neutral-600">{required ? tf('required') : tf('optional')}</span>;
  return (
    <div data-testid="format-preview" className="flex flex-col gap-4">
      <h3 className="text-lg font-semibold">{title || t('builder.untitled')}</h3>
      {description ? <p className="text-sm text-neutral-700">{description}</p> : null}
      {!compiled.ok ? <p className="text-sm text-neutral-700" data-testid="format-preview-blocked">{tf('previewBlocked')}</p> : compiled.questions.map((q, i) => {
        const question: FormatQuestion = { id: q.key, label: q.label, type: q.type, required: q.required, options: q.options ?? null, validation: (q.validation ?? null) as FormatQuestion['validation'] };
        const value = values[q.key];
        const set = (v: FormatValue) => setValues((prev) => ({ ...prev, [q.key]: v }));
        if (needsFormatField(question)) return <FormatQuestionField key={q.key} question={question} value={value} onChange={set} tag={tag(q.required)} />;
        const max = question.validation?.maxLength;
        return (
          <fieldset key={q.key} className="flex flex-col gap-2" data-format-preview={i}>
            <legend className="text-sm font-medium">{q.label}{tag(q.required)}{question.validation?.helper ? <span className="mt-1 block text-xs font-normal text-neutral-600">{question.validation.helper}</span> : null}</legend>
            {q.type === 'single_choice' ? (
              <div role="radiogroup" aria-label={q.label} className="flex flex-wrap gap-2">
                {(question.options ?? []).map((o) => (
                  <label key={o} className="flex min-h-11 items-center gap-2 rounded-md border border-neutral-300 px-3 text-sm"><input type="radio" name={`pv-${q.key}`} checked={value === o} onChange={() => set(o)} />{o}</label>
                ))}
              </div>
            ) : q.type === 'multi_choice' ? (
              (question.options ?? []).map((o) => <label key={o} className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" /> {o}</label>)
            ) : (
              <>
                {q.type === 'text'
                  ? <input className="min-h-11 w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm" maxLength={max} placeholder={question.validation?.placeholder} value={typeof value === 'string' ? value : ''} onChange={(e) => set(e.target.value)} />
                  : <textarea className="w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm" rows={4} maxLength={max} placeholder={question.validation?.placeholder} value={typeof value === 'string' ? value : ''} onChange={(e) => set(e.target.value)} />}
                {max !== undefined ? <span className="text-xs text-neutral-600" role="status">{tf('charCount', { count: typeof value === 'string' ? value.length : 0, max })}</span> : null}
              </>
            )}
          </fieldset>
        );
      })}
    </div>
  );
}
