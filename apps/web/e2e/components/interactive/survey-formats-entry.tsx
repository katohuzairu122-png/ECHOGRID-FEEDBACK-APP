import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { compileFormatConfig, defaultFormatConfig, summarizeAnswers, SURVEY_FORMAT_IDS, type SurveyFormatId } from '@echo-grid-feedback/shared-types';
import { FormatGallery } from '@/app/dashboard/surveys/new/format-gallery';
import { FormatQuestionField, needsFormatField, type FormatQuestion, type FormatValue } from '@/components/surveys/format-fields';
import { FormatSummaryView } from '@/components/surveys/format-summary';

/**
 * SURVEY-01 fixture: the REAL format gallery, the REAL respondent controls for every format that needs one, and the REAL analytics summaries, with the page language's
 * real catalogue. Synthetic questions only. `?theme=dark` applies the Night tokens.
 */
const locale = document.documentElement.lang;
const messages = (window as unknown as { __MESSAGES__: Record<string, unknown> }).__MESSAGES__;
const params = new URLSearchParams(location.search);
if (params.get('theme') === 'dark') document.documentElement.setAttribute('data-theme', 'dark');

function questionFor(format: SurveyFormatId): FormatQuestion {
  const cfg = defaultFormatConfig(format);
  (cfg.questions[0] as unknown as { text: string }).text = 'How was your visit today?';
  const options = (cfg.questions[0] as unknown as { options?: Array<{ label: string }> }).options;
  options?.forEach((o, i) => { o.label = o.label || `Option ${i + 1}`; });
  const compiled = compileFormatConfig(format, cfg);
  if (!compiled.ok) throw new Error(`fixture config invalid for ${format}: ${JSON.stringify(compiled.issues)}`);
  const q = compiled.questions[0]!;
  return { id: q.key, label: q.label, type: q.type, required: q.required ?? false, options: (q.options as string[] | undefined) ?? null, validation: (q.validation as FormatQuestion['validation']) ?? null };
}

function Field({ format }: { format: SurveyFormatId }) {
  const [value, setValue] = useState<FormatValue>(undefined);
  const q = questionFor(format);
  if (!needsFormatField(q)) return null;
  return <section data-testid={`field-${format}`} className="rounded-md border border-neutral-300 p-3"><FormatQuestionField question={q} value={value} onChange={setValue} tag={null} /><output data-testid={`value-${format}`} className="sr-only">{JSON.stringify(value ?? null)}</output></section>;
}

function App() {
  const [format, setFormat] = useState<SurveyFormatId | null>(null);
  const rank = questionFor('ranking');
  const summaries = [
    summarizeAnswers({ key: 'q1', label: rank.label, type: 'ranking', options: rank.options, validation: rank.validation as Record<string, unknown> }, [{ value: (rank.options ?? []).slice() }, { value: (rank.options ?? []).slice().reverse() }]),
    summarizeAnswers({ key: 'q2', label: 'Comments', type: 'textarea', options: null, validation: null }, [{ value: 'Great' }]),
  ];
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 bg-white p-4 text-neutral-900">
      <h1 className="text-lg font-semibold">Survey formats</h1>
      <FormatGallery value={format} onChange={setFormat} />
      <output data-testid="chosen" className="sr-only">{format ?? ''}</output>
      {SURVEY_FORMAT_IDS.map((f) => <Field key={f} format={f} />)}
      {summaries.map((s, i) => <FormatSummaryView key={i} label={`Question ${i + 1}`} summary={s} />)}
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <NextIntlClientProvider locale={locale} timeZone="UTC" messages={messages as never}><App /></NextIntlClientProvider>,
);
