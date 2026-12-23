/**
 * SURVEYS-FINAL-01: pure survey-builder model shared by the wizard, the starter templates and the server action.
 * It only shapes and validates input; the API re-validates everything (createSurveyVersionSchema, createSurveyCampaignSchema).
 * Question text is the business's own wording, so templates carry translation KEYS, never hard-coded sentences.
 *
 * SURVEY-01: a draft is either in 'format' mode (one primary format + a versioned format configuration; the server derives the engine
 * questions) or in 'legacy' mode (the free-form builder kept for surveys created before the format engine and for starter templates).
 */
import { compileFormatConfig, isSurveyFormatId, type SurveyFormatConfig, type SurveyFormatId } from '@echo-grid-feedback/shared-types';

export const QUESTION_TYPES = ['text', 'textarea', 'rating', 'single_choice', 'multi_choice', 'boolean', 'number'] as const;
export type BuilderQuestionType = (typeof QUESTION_TYPES)[number];

export const AUDIENCE_CLASSES = ['customer', 'community_candidate', 'community_member', 'business_member', 'general_authenticated_participant'] as const;
export type BuilderAudience = (typeof AUDIENCE_CLASSES)[number];
export const REPEAT_POLICIES = ['once', 'once_per_campaign', 'repeatable'] as const;
export type BuilderRepeat = (typeof REPEAT_POLICIES)[number];

export const MAX_QUESTIONS = 100;
export const MAX_OPTIONS = 50;

export interface BuilderQuestion {
  /** Stable client id for reordering; not sent to the API. */
  uid: string;
  label: string;
  type: BuilderQuestionType;
  required: boolean;
  /** One option per line in the editor. */
  options: string[];
}

export interface BuilderDraft {
  mode: 'format' | 'legacy';
  format: SurveyFormatId | null;
  formatConfig: SurveyFormatConfig | null;
  name: string;
  title: string;
  description: string;
  purpose: string;
  branchId: string;
  questions: BuilderQuestion[];
  audienceClass: BuilderAudience;
  repeatPolicy: BuilderRepeat;
  startsAt: string;
  endsAt: string;
  maxResponses: string;
  exposeInQrResolver: boolean;
  /** true = publish and open the campaign now; false = save as a draft only. */
  publishNow: boolean;
}

export const isChoice = (type: BuilderQuestionType) => type === 'single_choice' || type === 'multi_choice';

let counter = 0;
export const newUid = () => `q${Date.now().toString(36)}${(counter += 1).toString(36)}`;

export function emptyDraft(): BuilderDraft {
  return {
    mode: 'legacy', format: null, formatConfig: null,
    name: '', title: '', description: '', purpose: '', branchId: '',
    questions: [{ uid: newUid(), label: '', type: 'rating', required: true, options: [] }],
    audienceClass: 'customer', repeatPolicy: 'once_per_campaign', startsAt: '', endsAt: '', maxResponses: '',
    exposeInQrResolver: false, publishNow: false,
  };
}

export type BuilderIssue =
  | { step: 'format'; code: 'formatRequired' }
  | { step: 'questions'; code: 'formatInvalid'; path: string; detail: string }
  | { step: 'identity'; code: 'nameRequired' | 'titleRequired' }
  | { step: 'questions'; code: 'noQuestions' | 'tooManyQuestions' | 'labelRequired' | 'optionsRequired' | 'optionsDuplicate' | 'tooManyOptions'; index?: number }
  | { step: 'distribution'; code: 'endBeforeStart' | 'badMaxResponses' | 'badDate' };

/** The first problems found, in step order. Empty means the draft can be saved or published. */
export function validateDraft(draft: BuilderDraft): BuilderIssue[] {
  const issues: BuilderIssue[] = [];
  if (!draft.name.trim()) issues.push({ step: 'identity', code: 'nameRequired' });
  if (!draft.title.trim()) issues.push({ step: 'identity', code: 'titleRequired' });
  if (draft.mode === 'legacy' && draft.questions.length === 0) issues.push({ step: 'questions', code: 'noQuestions' });
  if (draft.questions.length > MAX_QUESTIONS) issues.push({ step: 'questions', code: 'tooManyQuestions' });
  if (draft.mode === 'format') {
    if (!draft.format || !draft.formatConfig) issues.push({ step: 'format', code: 'formatRequired' });
    else {
      const compiled = compileFormatConfig(draft.format, draft.formatConfig);
      if (!compiled.ok) for (const i of compiled.issues) issues.push({ step: 'questions', code: 'formatInvalid', path: i.path, detail: i.code });
    }
  }
  (draft.mode === 'format' ? [] : draft.questions).forEach((q, index) => {
    if (!q.label.trim()) issues.push({ step: 'questions', code: 'labelRequired', index });
    if (isChoice(q.type)) {
      const options = q.options.map((o) => o.trim()).filter(Boolean);
      if (options.length === 0) issues.push({ step: 'questions', code: 'optionsRequired', index });
      if (options.length > MAX_OPTIONS) issues.push({ step: 'questions', code: 'tooManyOptions', index });
      if (new Set(options).size !== options.length) issues.push({ step: 'questions', code: 'optionsDuplicate', index });
    }
  });
  const start = draft.startsAt ? Date.parse(draft.startsAt) : null;
  const end = draft.endsAt ? Date.parse(draft.endsAt) : null;
  if ((draft.startsAt && Number.isNaN(start)) || (draft.endsAt && Number.isNaN(end))) issues.push({ step: 'distribution', code: 'badDate' });
  else if (start !== null && end !== null && end <= start) issues.push({ step: 'distribution', code: 'endBeforeStart' });
  if (draft.maxResponses.trim()) {
    const n = Number(draft.maxResponses);
    if (!Number.isInteger(n) || n < 1 || n > 1_000_000) issues.push({ step: 'distribution', code: 'badMaxResponses' });
  }
  return issues;
}

/** Stable, API-valid question keys derived from position (`q1`, `q2`, ...). Keys are internal; the customer sees the label. */
export function toFormatVersionPayload(draft: BuilderDraft) {
  return { title: draft.title.trim(), ...(draft.description.trim() ? { description: draft.description.trim() } : {}), formatConfig: draft.formatConfig };
}

export function toVersionPayload(draft: BuilderDraft) {
  return {
    title: draft.title.trim(),
    ...(draft.description.trim() ? { description: draft.description.trim() } : {}),
    questions: draft.questions.map((q, i) => {
      const options = q.options.map((o) => o.trim()).filter(Boolean);
      return {
        key: `q${i + 1}`,
        label: q.label.trim(),
        type: q.type,
        required: q.required,
        ...(isChoice(q.type) ? { options } : {}),
        // Ratings are always 1 to 5 so satisfaction is comparable across surveys.
        ...(q.type === 'rating' ? { validation: { min: 1, max: 5 } } : {}),
      };
    }),
  };
}

export function toCampaignPayload(draft: BuilderDraft, surveyVersionId: string) {
  return {
    surveyVersionId,
    name: draft.name.trim(),
    audienceClass: draft.audienceClass,
    repeatPolicy: draft.repeatPolicy,
    exposeInQrResolver: draft.exposeInQrResolver,
    ...(draft.branchId ? { branchId: draft.branchId } : {}),
    ...(draft.startsAt ? { startsAt: new Date(draft.startsAt).toISOString() } : {}),
    ...(draft.endsAt ? { endsAt: new Date(draft.endsAt).toISOString() } : {}),
    ...(draft.maxResponses.trim() ? { maxResponses: Number(draft.maxResponses) } : {}),
  };
}

/** Length tier shown in the preview. Points are set by platform rules; a longer survey is simply a candidate for a higher-weight rule. */
export function lengthTier(questionCount: number): 'short' | 'standard' | 'long' {
  return questionCount <= 3 ? 'short' : questionCount <= 8 ? 'standard' : 'long';
}

/** Reorder helper: moves the item at `from` by `delta` (clamped), returning a new array. */
export function moveItem<T>(items: readonly T[], from: number, delta: -1 | 1): T[] {
  const to = from + delta;
  if (from < 0 || from >= items.length || to < 0 || to >= items.length) return [...items];
  const next = [...items];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item as T);
  return next;
}

/** Parses the serialised draft a form posts. Anything unexpected is rejected so the server never trusts client shape. */
export function parseDraft(raw: unknown): (BuilderDraft & { surveyId?: string }) | null {
  if (typeof raw !== 'string' || raw.length > 400_000) return null;
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return null; }
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  const str = (x: unknown, max: number) => (typeof x === 'string' && x.length <= max ? x : null);
  const name = str(v.name, 200), title = str(v.title, 300), description = str(v.description, 4000), purpose = str(v.purpose, 1000);
  const branchId = str(v.branchId, 64), startsAt = str(v.startsAt, 64), endsAt = str(v.endsAt, 64), maxResponses = str(v.maxResponses, 12);
  if (name === null || title === null || description === null || purpose === null || branchId === null || startsAt === null || endsAt === null || maxResponses === null) return null;
  if (!(AUDIENCE_CLASSES as readonly unknown[]).includes(v.audienceClass) || !(REPEAT_POLICIES as readonly unknown[]).includes(v.repeatPolicy)) return null;
  if (typeof v.exposeInQrResolver !== 'boolean' || typeof v.publishNow !== 'boolean' || !Array.isArray(v.questions) || v.questions.length > MAX_QUESTIONS) return null;
  const mode = v.mode === 'format' ? 'format' : 'legacy';
  const format = isSurveyFormatId(v.format) ? v.format : null;
  if (mode === 'format' && (!format || !v.formatConfig || typeof v.formatConfig !== 'object' || Array.isArray(v.formatConfig))) return null;
  const questions: BuilderQuestion[] = [];
  for (const raw of v.questions) {
    if (!raw || typeof raw !== 'object') return null;
    const q = raw as Record<string, unknown>;
    const label = str(q.label, 500);
    if (label === null || !(QUESTION_TYPES as readonly unknown[]).includes(q.type) || typeof q.required !== 'boolean' || !Array.isArray(q.options) || q.options.length > MAX_OPTIONS) return null;
    const options = q.options.map((o) => str(o, 200));
    if (options.some((o) => o === null)) return null;
    questions.push({ uid: newUid(), label, type: q.type as BuilderQuestionType, required: q.required, options: options as string[] });
  }
  const surveyId = typeof v.surveyId === 'string' && /^[0-9a-f-]{36}$/i.test(v.surveyId) ? v.surveyId : undefined;
  return {
    mode, format, formatConfig: mode === 'format' ? (v.formatConfig as SurveyFormatConfig) : null,
    name, title, description, purpose, branchId, startsAt, endsAt, maxResponses, questions,
    audienceClass: v.audienceClass as BuilderAudience, repeatPolicy: v.repeatPolicy as BuilderRepeat,
    exposeInQrResolver: v.exposeInQrResolver, publishNow: v.publishNow, ...(surveyId ? { surveyId } : {}),
  };
}
