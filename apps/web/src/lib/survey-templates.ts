import { newUid, type BuilderQuestion, type BuilderQuestionType } from './survey-builder';

/**
 * SURVEYS-FINAL-01: starter templates. They are code-defined (no new storage) and fully editable: choosing one only pre-fills the
 * builder, and the business may change every question before saving. Text comes from translation keys under
 * `dashboard.surveys.templates.<id>`; the wizard resolves them into the business's current language when applied.
 */
export interface SurveyTemplate {
  id: 'satisfaction' | 'postVisit' | 'productFeedback' | 'recommend';
  questions: ReadonlyArray<{ key: string; type: BuilderQuestionType; required: boolean; options?: readonly string[] }>;
}

export const SURVEY_TEMPLATES: readonly SurveyTemplate[] = [
  { id: 'satisfaction', questions: [
    { key: 'overall', type: 'rating', required: true },
    { key: 'staff', type: 'rating', required: false },
    { key: 'again', type: 'boolean', required: false },
    { key: 'comment', type: 'textarea', required: false },
  ] },
  { id: 'postVisit', questions: [
    { key: 'overall', type: 'rating', required: true },
    { key: 'liked', type: 'multi_choice', required: false, options: ['service', 'quality', 'price', 'atmosphere'] },
    { key: 'comment', type: 'textarea', required: false },
  ] },
  { id: 'productFeedback', questions: [
    { key: 'quality', type: 'rating', required: true },
    { key: 'value', type: 'rating', required: false },
    { key: 'improve', type: 'textarea', required: false },
  ] },
  { id: 'recommend', questions: [
    { key: 'recommend', type: 'rating', required: true },
    { key: 'reason', type: 'textarea', required: false },
  ] },
];

/** Resolves a template into editable builder questions using a translation function (`t('<id>.questions.<key>')`, `t('<id>.options.<key>')`). */
export function applyTemplate(template: SurveyTemplate, t: (key: string) => string): BuilderQuestion[] {
  return template.questions.map((q) => ({
    uid: newUid(),
    label: t(`${template.id}.questions.${q.key}`),
    type: q.type,
    required: q.required,
    options: (q.options ?? []).map((o) => t(`${template.id}.options.${o}`)),
  }));
}
