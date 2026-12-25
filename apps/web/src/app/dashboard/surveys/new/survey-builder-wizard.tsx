'use client';

import { useActionState, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { saveSurveyAction, type SurveyActionState } from '@/lib/actions/business-surveys';
import {
  AUDIENCE_CLASSES, MAX_QUESTIONS, QUESTION_TYPES, REPEAT_POLICIES, emptyDraft, isChoice, lengthTier, moveItem, newUid, validateDraft,
  type BuilderDraft, type BuilderIssue, type BuilderQuestion,
} from '@/lib/survey-builder';
import { SURVEY_TEMPLATES, applyTemplate } from '@/lib/survey-templates';
import { FormatSurveyPreview } from '@/components/surveys/survey-preview';
import type { SurveyFormatConfig, SurveyFormatId } from '@echo-grid-feedback/shared-types';
import { FormatGallery } from './format-gallery';
import { FormatEditor, seededFormatConfig } from './format-editor';

const STEPS = ['format', 'identity', 'questions', 'audience', 'distribution', 'preview', 'publication'] as const;
const LEGACY_STEPS = STEPS.filter((s) => s !== 'format');
type Step = (typeof STEPS)[number];
const field = 'min-h-11 w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm';

export interface WizardInitial {
  surveyId?: string;
  name?: string;
  title?: string;
  description?: string;
  format?: SurveyFormatId;
  formatConfig?: SurveyFormatConfig;
  questions?: Array<{ label: string; type: BuilderQuestion['type']; required: boolean; options: string[] }>;
}

/** Six-step guided builder. Validation is the shared `validateDraft` (the API validates again); nothing is saved until the last step. */
export function SurveyBuilderWizard({ branches, templateId, initial, canManage }: { branches: Array<{ id: string; name: string }>; templateId: string | null; initial: WizardInitial | null; canManage: boolean }) {
  const t = useTranslations('dashboard.surveys');
  const tt = useTranslations('dashboard.surveys.templates');
  const router = useRouter();
  const [state, action, pending] = useActionState<SurveyActionState, FormData>(saveSurveyAction, {});
  const [stepIndex, setStepIndex] = useState(0);
  const [showErrors, setShowErrors] = useState(false);
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [draft, setDraft] = useState<BuilderDraft>(() => {
    const base = emptyDraft();
    // SURVEY-01: a new survey (no template, not a legacy survey) is built in format mode; a legacy survey keeps the free-form builder.
    if (initial?.format && initial.formatConfig) {
      return { ...base, mode: 'format', format: initial.format, formatConfig: initial.formatConfig, name: initial.name ?? '', title: initial.title ?? '', description: initial.description ?? '' };
    }
    if (!initial && !templateId) return { ...base, mode: 'format' };
    if (initial) {
      return {
        ...base, name: initial.name ?? '', title: initial.title ?? '', description: initial.description ?? '',
        questions: (initial.questions ?? []).map((q) => ({ uid: newUid(), ...q })),
      };
    }
    return base;
  });
  const [appliedTemplate, setAppliedTemplate] = useState(false);
  useEffect(() => {
    if (appliedTemplate || initial) return;
    const tpl = SURVEY_TEMPLATES.find((x) => x.id === templateId);
    if (!tpl) return;
    setAppliedTemplate(true);
    setDraft((d) => ({ ...d, name: tt(`${tpl.id}.name`), title: tt(`${tpl.id}.name`), questions: applyTemplate(tpl, (k) => tt(k as never)) }));
  }, [templateId, initial, appliedTemplate, tt]);

  const formatMode = draft.mode === 'format';
  const steps = formatMode ? STEPS : LEGACY_STEPS;
  const tf = useTranslations('loyalty.surveyFormats');
  const step: Step = steps[stepIndex]!;
  const issues = useMemo(() => validateDraft(draft), [draft]);
  const stepIssues = issues.filter((i) => i.step === step);
  const set = <K extends keyof BuilderDraft>(key: K, value: BuilderDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const setQuestion = (index: number, patch: Partial<BuilderQuestion>) => setDraft((d) => ({ ...d, questions: d.questions.map((q, i) => (i === index ? { ...q, ...patch } : q)) }));
  const issueText = (i: BuilderIssue) => {
    if (i.code === 'formatRequired') return tf('issue.formatRequired');
    if (i.code === 'formatInvalid') {
      const known = ['optionsDuplicate', 'notSureLabelRequired', 'maxAboveMin', 'stepNotAligned', 'pointsRange', 'starsIncompatible', 'maxBelowMin', 'shortTooLong', 'selectionsExceedOptions', 'partialNeedsFewer'];
      const last = i.path.split('.').pop();
      const key = i.detail === 'labelsDuplicate' ? 'optionsDuplicate' : known.includes(i.detail) ? i.detail : last === 'text' ? 'textRequired' : last === 'label' ? 'labelRequired' : 'generic';
      return `${tf(`issue.${key}` as never)} (${tf('issue.questionRef', { n: Number(i.path.split('.')[1] ?? 0) + 1 })})`;
    }
    return (t as unknown as (k: string, v?: Record<string, number>) => string)(`builder.issue.${i.code}`, { n: 'index' in i && i.index !== undefined ? i.index + 1 : 0 });
  };
  const chooseFormat = (format: SurveyFormatId) => setDraft((d) => (d.format === format ? d : { ...d, format, formatConfig: seededFormatConfig(format, tf as never) }));

  // Nothing is saved until the last step, so leaving the page with typed content would silently lose it: ask the browser to confirm.
  const hasContent = draft.name.trim() !== '' || draft.title.trim() !== '' || draft.questions.some((q) => q.label.trim() !== '') || (formatMode && !!draft.formatConfig?.questions.some((q) => q.text.trim() !== ''));
  useEffect(() => {
    if (!hasContent || state.ok) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasContent, state.ok]);

  useEffect(() => {
    if (state.ok) { router.push('/dashboard/surveys/my'); router.refresh(); }
  }, [state.ok, router]);

  const next = () => {
    if (stepIssues.length > 0 && step !== 'preview' && step !== 'publication') { setShowErrors(true); return; }
    setShowErrors(false);
    setStepIndex((i) => Math.min(steps.length - 1, i + 1));
  };
  const back = () => { setShowErrors(false); setStepIndex((i) => Math.max(0, i - 1)); };
  // HFR-12B: after a partial failure (survey saved, publication did not finish) a retry reuses the saved survey instead of creating a duplicate.
  const payload = JSON.stringify({ ...draft, ...(initial?.surveyId ?? state.savedSurveyId ? { surveyId: initial?.surveyId ?? state.savedSurveyId } : {}), questions: draft.questions.map(({ label, type, required, options }) => ({ label, type, required, options })) });
  const filled = draft.questions.filter((q) => q.label.trim());

  if (!canManage) return <p role="status" className="text-sm text-neutral-700">{t('builder.noPermission')}</p>;

  return (
    <form action={action} className="flex flex-col gap-5" data-testid="survey-wizard">
      <ol className="flex flex-wrap gap-2" aria-label={t('builder.stepsLabel')}>
        {steps.map((s, i) => (
          <li key={s} aria-current={i === stepIndex ? 'step' : undefined} className={`rounded-full border px-3 py-1 text-xs ${i === stepIndex ? 'border-neutral-900 font-semibold' : 'border-neutral-300 text-neutral-600'}`}>{i + 1}. {s === 'format' ? tf('gallery.step') : t(`builder.steps.${s}`)}</li>
        ))}
      </ol>

      {step === 'format' && <FormatGallery value={draft.format} onChange={chooseFormat} disabled={!!initial?.surveyId} />}

      {step === 'identity' && (
        <fieldset className="flex flex-col gap-3">
          <legend className="text-base font-semibold">{t('builder.steps.identity')}</legend>
          <label className="flex flex-col gap-1 text-sm">{t('builder.name')}<input className={field} value={draft.name} maxLength={200} onChange={(e) => set('name', e.target.value)} data-testid="wz-name" /></label>
          <label className="flex flex-col gap-1 text-sm">{t('builder.titleField')}<input className={field} value={draft.title} maxLength={300} onChange={(e) => set('title', e.target.value)} data-testid="wz-title" /></label>
          <label className="flex flex-col gap-1 text-sm">{t('builder.description')}<textarea className={field} rows={3} value={draft.description} maxLength={4000} onChange={(e) => set('description', e.target.value)} /></label>
          <label className="flex flex-col gap-1 text-sm">{t('builder.purpose')}<input className={field} value={draft.purpose} maxLength={1000} onChange={(e) => set('purpose', e.target.value)} /></label>
          <label className="flex flex-col gap-1 text-sm">{t('builder.scope')}
            <select className={field} value={draft.branchId} onChange={(e) => set('branchId', e.target.value)}>
              <option value="">{t('builder.allBranches')}</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
        </fieldset>
      )}

      {step === 'questions' && formatMode && draft.format && draft.formatConfig && (
        <fieldset className="flex flex-col gap-4">
          <legend className="text-base font-semibold">{t('builder.steps.questions')} · {tf(`${draft.format}.name`)}</legend>
          <FormatEditor format={draft.format} config={draft.formatConfig} onChange={(formatConfig) => set('formatConfig', formatConfig)} />
        </fieldset>
      )}

      {step === 'questions' && !formatMode && (
        <fieldset className="flex flex-col gap-4">
          <legend className="text-base font-semibold">{t('builder.steps.questions')}</legend>
          {draft.questions.map((q, i) => (
            <div key={q.uid} className="flex flex-col gap-2 rounded-lg border border-neutral-200 p-3" data-testid={`wz-question-${i}`}>
              <label className="flex flex-col gap-1 text-sm">{t('builder.questionN', { n: i + 1 })}<input className={field} value={q.label} maxLength={500} onChange={(e) => setQuestion(i, { label: e.target.value })} data-testid={`wz-q-label-${i}`} /></label>
              <div className="flex flex-wrap items-end gap-3">
                <label className="flex flex-col gap-1 text-sm">{t('builder.type')}
                  <select className={field} value={q.type} onChange={(e) => setQuestion(i, { type: e.target.value as BuilderQuestion['type'] })} data-testid={`wz-q-type-${i}`}>
                    {QUESTION_TYPES.map((x) => <option key={x} value={x}>{t(`builder.types.${x}`)}</option>)}
                  </select>
                </label>
                <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={q.required} onChange={(e) => setQuestion(i, { required: e.target.checked })} />{t('builder.required')}</label>
              </div>
              {isChoice(q.type) && (
                <label className="flex flex-col gap-1 text-sm">{t('builder.options')}
                  <textarea className={field} rows={3} value={q.options.join('\n')} onChange={(e) => setQuestion(i, { options: e.target.value.split('\n') })} data-testid={`wz-q-options-${i}`} />
                  <span className="text-xs text-neutral-600">{t('builder.optionsHint')}</span>
                </label>
              )}
              <div className="flex flex-wrap gap-2">
                <button type="button" className="min-h-11 rounded-md border border-neutral-300 px-3 text-sm" disabled={i === 0} onClick={() => set('questions', moveItem(draft.questions, i, -1))}>{t('builder.moveUp')}</button>
                <button type="button" className="min-h-11 rounded-md border border-neutral-300 px-3 text-sm" disabled={i === draft.questions.length - 1} onClick={() => set('questions', moveItem(draft.questions, i, 1))}>{t('builder.moveDown')}</button>
                <button type="button" className="min-h-11 rounded-md border border-neutral-300 px-3 text-sm" disabled={draft.questions.length === 1} onClick={() => set('questions', draft.questions.filter((_, j) => j !== i))}>{t('builder.delete')}</button>
              </div>
            </div>
          ))}
          <button type="button" data-testid="wz-add-question" className="min-h-11 w-fit rounded-md border border-neutral-300 px-4 text-sm font-medium" disabled={draft.questions.length >= MAX_QUESTIONS} onClick={() => set('questions', [...draft.questions, { uid: newUid(), label: '', type: 'text', required: false, options: [] }])}>{t('builder.addQuestion')}</button>
        </fieldset>
      )}

      {step === 'audience' && (
        <fieldset className="flex flex-col gap-3">
          <legend className="text-base font-semibold">{t('builder.steps.audience')}</legend>
          <label className="flex flex-col gap-1 text-sm">{t('builder.audience')}
            <select className={field} value={draft.audienceClass} onChange={(e) => set('audienceClass', e.target.value as BuilderDraft['audienceClass'])} data-testid="wz-audience">
              {AUDIENCE_CLASSES.map((a) => <option key={a} value={a}>{t(`audience.${a}`)}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">{t('builder.repeat')}
            <select className={field} value={draft.repeatPolicy} onChange={(e) => set('repeatPolicy', e.target.value as BuilderDraft['repeatPolicy'])}>
              {REPEAT_POLICIES.map((r) => <option key={r} value={r}>{t(`repeat.${r}`)}</option>)}
            </select>
          </label>
          <p className="text-sm text-neutral-600">{t('builder.audienceNote')}</p>
        </fieldset>
      )}

      {step === 'distribution' && (
        <fieldset className="flex flex-col gap-3">
          <legend className="text-base font-semibold">{t('builder.steps.distribution')}</legend>
          <label className="flex flex-col gap-1 text-sm">{t('builder.startsAt')}<input type="datetime-local" className={field} value={draft.startsAt} onChange={(e) => set('startsAt', e.target.value)} /></label>
          <label className="flex flex-col gap-1 text-sm">{t('builder.endsAt')}<input type="datetime-local" className={field} value={draft.endsAt} onChange={(e) => set('endsAt', e.target.value)} /></label>
          <label className="flex flex-col gap-1 text-sm">{t('builder.maxResponses')}<input inputMode="numeric" className={field} value={draft.maxResponses} maxLength={7} onChange={(e) => set('maxResponses', e.target.value.replace(/[^0-9]/g, ''))} /></label>
          <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={draft.exposeInQrResolver} onChange={(e) => set('exposeInQrResolver', e.target.checked)} />{t('builder.partnerQr')}</label>
          <p className="text-sm text-neutral-600">{t('builder.channelsNote')}</p>
        </fieldset>
      )}

      {step === 'preview' && (
        <section className="flex flex-col gap-3" aria-label={t('builder.steps.preview')}>
          <h2 className="text-base font-semibold">{t('builder.steps.preview')}</h2>
          <div className="flex gap-2" role="group" aria-label={t('builder.viewport')}>
            {(['desktop', 'mobile'] as const).map((v) => <button key={v} type="button" aria-pressed={viewport === v} className={`min-h-11 rounded-md border px-3 text-sm ${viewport === v ? 'border-neutral-900 font-semibold' : 'border-neutral-300'}`} onClick={() => setViewport(v)}>{t(`builder.${v}`)}</button>)}
          </div>
          <div data-testid="wz-preview" data-viewport={viewport} className={`rounded-lg border border-neutral-300 p-4 ${viewport === 'mobile' ? 'max-w-[360px]' : 'w-full'}`}>
            {formatMode && draft.format && draft.formatConfig ? <FormatSurveyPreview format={draft.format} config={draft.formatConfig} title={draft.title} description={draft.description} /> : null}
            {formatMode ? null : <><h3 className="text-lg font-semibold">{draft.title || t('builder.untitled')}</h3>
            {draft.description ? <p className="text-sm text-neutral-700">{draft.description}</p> : null}
            <p className="mt-1 text-xs text-neutral-600">{t('builder.length', { count: filled.length, tier: t(`builder.tier.${lengthTier(filled.length)}`) })}</p>
            <ol className="mt-3 flex flex-col gap-3">
              {draft.questions.map((q, i) => (
                <li key={q.uid} className="text-sm"><span className="font-medium">{q.label || t('builder.unnamedQuestion')}{q.required ? ' *' : ''}</span> <span className="text-xs text-neutral-600">({t(`builder.types.${q.type}`)})</span>
                  {isChoice(q.type) ? <ul className="ms-4 list-disc text-neutral-700">{q.options.filter((o) => o.trim()).map((o) => <li key={o}>{o}</li>)}</ul> : null}
                  <span className="sr-only">{i + 1}</span></li>
              ))}
            </ol></>}
          </div>
          {issues.length > 0 ? <ul role="alert" className="list-disc ps-5 text-sm text-red-800" data-testid="wz-issues">{issues.map((i, k) => <li key={k}>{issueText(i)}</li>)}</ul> : <p className="text-sm text-neutral-700">{t('builder.previewOk')}</p>}
        </section>
      )}

      {step === 'publication' && (
        <fieldset className="flex flex-col gap-3">
          <legend className="text-base font-semibold">{t('builder.steps.publication')}</legend>
          {/* HFR-11-R04: the note also described platform-set Community Points, which are withdrawn; it is no longer shown (the locale strings are reconciled with the translation drafts by the Owner's localization process). */}
          <input type="hidden" name="draft" value={payload} />
          <div className="flex flex-wrap gap-3">
            <button type="submit" name="intent" value="draft" disabled={pending || issues.length > 0} data-testid="wz-save-draft" className="min-h-11 rounded-md border border-neutral-300 px-4 text-sm font-medium disabled:opacity-60">{pending ? t('lifecycle.working') : t('builder.saveDraft')}</button>
            <button type="submit" name="intent" value="publish" disabled={pending || issues.length > 0} data-testid="wz-publish" className="min-h-11 rounded-md ws-solid px-4 text-sm font-medium disabled:opacity-60">{t('builder.publish')}</button>
          </div>
          {issues.length > 0 ? <p className="text-sm text-red-800" role="alert">{t('builder.fixFirst')}</p> : null}
        </fieldset>
      )}

      {showErrors && stepIssues.length > 0 ? <ul role="alert" className="list-disc ps-5 text-sm text-red-800" data-testid="wz-step-issues">{stepIssues.map((i, k) => <li key={k}>{issueText(i)}</li>)}</ul> : null}
      {state.error ? <p role="alert" className="text-sm text-red-800" data-testid="wz-error">{t(`errors.${state.error}`)}{state.savedSurveyId ? ` ${t('builder.partialSaved')}` : ''}</p> : null}

      <div className="flex justify-between gap-3">
        <button type="button" onClick={back} disabled={stepIndex === 0} className="min-h-11 rounded-md border border-neutral-300 px-4 text-sm disabled:opacity-50">{t('builder.back')}</button>
        {stepIndex < steps.length - 1 ? <button type="button" onClick={next} data-testid="wz-next" className="min-h-11 rounded-md ws-solid px-4 text-sm font-medium">{t('builder.next')}</button> : null}
      </div>
    </form>
  );
}
