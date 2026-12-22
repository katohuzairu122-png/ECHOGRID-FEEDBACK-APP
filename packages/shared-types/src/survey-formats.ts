import { z } from 'zod';
import { surveyQuestionInputSchema, type SurveyQuestionInput, type SurveyQuestionType } from './surveys';

/**
 * SURVEY-01: the modular survey format engine.
 *
 * Each survey has ONE primary format. A format module owns its versioned configuration schema, the derivation of the shared
 * engine's question rows from that configuration, answer validation and normalization, and the analytics adapter. The shared
 * engine (publication, participation, consent, duplicate policy, tenant isolation) is unchanged and only ever sees engine
 * questions, so there is no second survey engine. Everything here is pure: the API uses it as the server-side authority and the
 * web app reuses it for the editor, the respondent form and the preview. A client-supplied format id or answer is never trusted.
 */
export const SURVEY_FORMAT_IDS = ['multiple_choice', 'yes_no', 'rating_scale', 'open_ended', 'checklist', 'visual_reaction', 'ranking'] as const;
export type SurveyFormatId = (typeof SURVEY_FORMAT_IDS)[number];
export const isSurveyFormatId = (value: unknown): value is SurveyFormatId => (SURVEY_FORMAT_IDS as readonly unknown[]).includes(value);

/** Version of the configuration schema written with every survey version. Bump only with a migration path for older versions. */
export const SURVEY_FORMAT_SCHEMA_VERSION = 1;
export const SURVEY_FORMAT_MAX_QUESTIONS = 50;

const idSchema = z.string().trim().min(1).max(40).regex(/^[a-z][a-z0-9_]*$/);
const textSchema = z.string().trim().min(1).max(500);
const helperSchema = z.string().trim().max(300).optional();
const labelSchema = z.string().trim().min(1).max(200);
const optionSchema = z.object({ id: idSchema, label: labelSchema });
const optionsSchema = (max: number) => z.array(optionSchema).min(2).max(max);

const base = { id: idSchema, text: textSchema, helper: helperSchema, required: z.boolean() };

const multipleChoiceQuestion = z.object({ ...base, options: optionsSchema(50), randomize: z.boolean().optional() });
const yesNoQuestion = z.object({
  ...base,
  labels: z.object({ yes: labelSchema, no: labelSchema, notSure: labelSchema.optional() }),
  includeNotSure: z.boolean(),
});
const ratingQuestion = z.object({
  ...base,
  min: z.number().int().min(0).max(9),
  max: z.number().int().min(1).max(10),
  step: z.number().int().min(1).max(9),
  lowLabel: z.string().trim().max(80).optional(),
  midLabel: z.string().trim().max(80).optional(),
  highLabel: z.string().trim().max(80).optional(),
  display: z.enum(['number', 'star']),
});
const openEndedQuestion = z.object({
  ...base,
  mode: z.enum(['short', 'long']),
  minLength: z.number().int().min(0).max(4000),
  maxLength: z.number().int().min(1).max(4000),
  placeholder: z.string().trim().max(200).optional(),
});
const checklistQuestion = z.object({
  ...base,
  options: optionsSchema(50),
  minSelections: z.number().int().min(0).max(50),
  maxSelections: z.number().int().min(1).max(50),
});
const reactionSchema = z.object({ id: idSchema, symbol: z.string().trim().min(1).max(16), label: labelSchema });
const visualReactionQuestion = z.object({ ...base, reactionSet: z.array(reactionSchema).min(2).max(7) });
const rankingQuestion = z.object({
  ...base,
  options: optionsSchema(20),
  rankAll: z.boolean(),
  maxRanked: z.number().int().min(2).max(20).optional(),
  topLabel: z.string().trim().max(80).optional(),
  bottomLabel: z.string().trim().max(80).optional(),
});

export type MultipleChoiceQuestionConfig = z.infer<typeof multipleChoiceQuestion>;
export type YesNoQuestionConfig = z.infer<typeof yesNoQuestion>;
export type RatingQuestionConfig = z.infer<typeof ratingQuestion>;
export type OpenEndedQuestionConfig = z.infer<typeof openEndedQuestion>;
export type ChecklistQuestionConfig = z.infer<typeof checklistQuestion>;
export type VisualReactionQuestionConfig = z.infer<typeof visualReactionQuestion>;
export type RankingQuestionConfig = z.infer<typeof rankingQuestion>;
export type FormatQuestionConfig =
  | MultipleChoiceQuestionConfig | YesNoQuestionConfig | RatingQuestionConfig | OpenEndedQuestionConfig
  | ChecklistQuestionConfig | VisualReactionQuestionConfig | RankingQuestionConfig;

const configOf = <T extends z.ZodType>(question: T) =>
  z.object({ schemaVersion: z.literal(SURVEY_FORMAT_SCHEMA_VERSION), questions: z.array(question).min(1).max(SURVEY_FORMAT_MAX_QUESTIONS) });
export interface SurveyFormatConfig<Q = FormatQuestionConfig> { schemaVersion: number; questions: Q[] }

export type FormatConfigIssue = { path: string; code: string };
export type CompileResult =
  | { ok: true; config: SurveyFormatConfig; questions: SurveyQuestionInput[] }
  | { ok: false; issues: FormatConfigIssue[] };

// ---------------------------------------------------------------------------------------------------------------------------
// Answer validation shared by every format and by legacy questions (one engine).
// ---------------------------------------------------------------------------------------------------------------------------
export interface EngineQuestionLike {
  type: SurveyQuestionType;
  required: boolean;
  options: readonly string[] | null;
  validation: Record<string, unknown> | null;
}
export type AnswerCheck = { ok: true; value: string | number | boolean | string[] } | { ok: false; message: string };
const bad = (message: string): AnswerCheck => ({ ok: false, message });

/** Validates and normalizes one answer against its engine question. Messages are stable (the API maps them to SURVEY_ANSWER_INVALID). */
export function checkAnswer(question: EngineQuestionLike, input: unknown): AnswerCheck {
  const v = (question.validation ?? {}) as {
    minLength?: number; maxLength?: number; min?: number; max?: number; step?: number;
    minSelections?: number; maxSelections?: number; maxRanked?: number;
  };
  const options = question.options ?? [];
  switch (question.type) {
    case 'text':
    case 'textarea': {
      if (typeof input !== 'string') return bad('This survey answer must be text.');
      const text = input.trim();
      if (question.required && text.length === 0) return bad('A required survey text answer cannot be blank.');
      if (v.minLength !== undefined && text.length < v.minLength && !(text.length === 0 && !question.required)) return bad('This survey answer is shorter than allowed.');
      if (v.maxLength !== undefined && text.length > v.maxLength) return bad('This survey answer is longer than allowed.');
      return { ok: true, value: text };
    }
    case 'number':
    case 'rating': {
      if (typeof input !== 'number' || !Number.isFinite(input)) return bad('This survey answer must be a number.');
      if (question.type === 'rating' && !Number.isInteger(input)) return bad('This survey rating must be an integer.');
      if (v.min !== undefined && input < v.min) return bad('This survey answer is below the allowed minimum.');
      if (v.max !== undefined && input > v.max) return bad('This survey answer is above the allowed maximum.');
      if (question.type === 'rating' && v.step !== undefined && v.step > 1 && (input - (v.min ?? 0)) % v.step !== 0) return bad('This survey rating is not on the configured scale.');
      return { ok: true, value: input };
    }
    case 'boolean':
      return typeof input === 'boolean' ? { ok: true, value: input } : bad('This survey answer must be true or false.');
    case 'single_choice':
      return typeof input === 'string' && options.includes(input) ? { ok: true, value: input } : bad('This survey answer is not one of the allowed options.');
    case 'multi_choice': {
      if (!Array.isArray(input) || input.some((item) => typeof item !== 'string')) return bad('This survey answer must be a list of allowed options.');
      const selected = input as string[];
      if (question.required && selected.length === 0) return bad('A required survey choice answer cannot be empty.');
      if (new Set(selected).size !== selected.length || selected.some((item) => !options.includes(item))) return bad('This survey answer contains duplicate or invalid options.');
      if (selected.length > 0) {
        if (v.minSelections !== undefined && selected.length < v.minSelections) return bad('This survey answer selects fewer options than allowed.');
        if (v.maxSelections !== undefined && selected.length > v.maxSelections) return bad('This survey answer selects more options than allowed.');
      }
      return { ok: true, value: selected };
    }
    case 'ranking': {
      if (!Array.isArray(input) || input.some((item) => typeof item !== 'string')) return bad('This survey ranking must be an ordered list of options.');
      const ordered = input as string[];
      if (ordered.length === 0) return question.required ? bad('A required survey ranking cannot be empty.') : { ok: true, value: ordered };
      if (new Set(ordered).size !== ordered.length || ordered.some((item) => !options.includes(item))) return bad('This survey ranking contains duplicate or invalid options.');
      // A maxRanked below the option count means a top-N ranking (exactly N); otherwise every option is ranked.
      const expected = v.maxRanked !== undefined ? Math.min(v.maxRanked, options.length) : options.length;
      if (ordered.length !== expected) return bad('This survey ranking does not rank the required number of options.');
      return { ok: true, value: ordered };
    }
    default:
      return bad('Unsupported survey question type.');
  }
}

// ---------------------------------------------------------------------------------------------------------------------------
// Analytics adapters: pure functions over stored answer values. Nothing here estimates, imputes or classifies.
// ---------------------------------------------------------------------------------------------------------------------------
export interface SummaryInputAnswer { value: unknown; at?: string | null }
export interface SummaryQuestion { key: string; label: string; type: SurveyQuestionType; options: readonly string[] | null; validation: Record<string, unknown> | null }
export interface OptionCount { option: string; count: number; percent: number | null }
export type QuestionSummary =
  | { kind: 'choice'; answered: number; options: OptionCount[]; unlisted: number; percentBasis: 'answers' }
  | { kind: 'multi'; answered: number; options: OptionCount[]; unlisted: number; percentBasis: 'respondents'; totalsExceedHundred: true }
  | { kind: 'scale'; answered: number; points: Array<{ value: number; count: number; percent: number | null }>; mean: number | null; median: number | null; min: number; max: number; lowLabel: string | null; highLabel: string | null }
  | { kind: 'text'; answered: number; shown: number; truncated: boolean; /** True when the caller may not see individual answers: only the count is returned. */ redacted: boolean; responses: Array<{ text: string; at: string | null }> }
  | { kind: 'ranking'; answered: number; method: 'mean_rank'; rankAll: boolean; topLabel: string | null; bottomLabel: string | null;
      options: Array<{ option: string; timesRanked: number; meanRank: number | null; rankCounts: number[] }> };

const pct = (count: number, total: number) => (total > 0 ? Math.round((count / total) * 1000) / 10 : null);
const round2 = (n: number) => Math.round(n * 100) / 100;
export const TEXT_SUMMARY_LIMIT = 50;
const str = (x: unknown) => (typeof x === 'string' && x.length > 0 ? x : null);

/**
 * `includeText` must be true only for a caller allowed to read individual responses: an aggregate view (survey:view) never carries a
 * single respondent's words, so the open-ended summary then reports the count alone.
 */
export function summarizeAnswers(question: SummaryQuestion, answers: readonly SummaryInputAnswer[], settings: { includeText?: boolean } = {}): QuestionSummary {
  const v = (question.validation ?? {}) as { min?: number; max?: number; step?: number; lowLabel?: string; highLabel?: string; topLabel?: string; bottomLabel?: string; maxRanked?: number };
  const options = [...(question.options ?? [])];
  if (question.type === 'single_choice' || question.type === 'boolean') {
    const values = answers.map((a) => (typeof a.value === 'boolean' ? (a.value ? 'true' : 'false') : typeof a.value === 'string' ? a.value : null)).filter((x): x is string => x !== null);
    const labels = question.type === 'boolean' ? ['true', 'false'] : options;
    const counts = labels.map((option) => ({ option, count: values.filter((x) => x === option).length }));
    const listed = counts.reduce((n, c) => n + c.count, 0);
    return { kind: 'choice', answered: values.length, unlisted: values.length - listed, percentBasis: 'answers', options: counts.map((c) => ({ ...c, percent: pct(c.count, values.length) })) };
  }
  if (question.type === 'multi_choice') {
    const lists = answers.map((a) => (Array.isArray(a.value) ? (a.value as unknown[]).filter((x): x is string => typeof x === 'string') : null)).filter((x): x is string[] => x !== null);
    const counts = options.map((option) => ({ option, count: lists.filter((l) => l.includes(option)).length }));
    const listed = new Set(options);
    return { kind: 'multi', answered: lists.length, unlisted: lists.reduce((n, l) => n + l.filter((x) => !listed.has(x)).length, 0), percentBasis: 'respondents', totalsExceedHundred: true, options: counts.map((c) => ({ ...c, percent: pct(c.count, lists.length) })) };
  }
  if (question.type === 'rating' || question.type === 'number') {
    const nums = answers.map((a) => a.value).filter((x): x is number => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b);
    const min = v.min ?? 1;
    const max = v.max ?? 5;
    const step = v.step ?? 1;
    const points: Array<{ value: number; count: number; percent: number | null }> = [];
    if (question.type === 'rating') for (let x = min; x <= max; x += step) points.push({ value: x, count: nums.filter((n) => n === x).length, percent: pct(nums.filter((n) => n === x).length, nums.length) });
    const mid = Math.floor(nums.length / 2);
    const median = nums.length === 0 ? null : nums.length % 2 ? nums[mid]! : (nums[mid - 1]! + nums[mid]!) / 2;
    return { kind: 'scale', answered: nums.length, points, mean: nums.length ? round2(nums.reduce((s, n) => s + n, 0) / nums.length) : null, median: median === null ? null : round2(median), min, max, lowLabel: str(v.lowLabel), highLabel: str(v.highLabel) };
  }
  if (question.type === 'ranking') {
    const lists = answers.map((a) => (Array.isArray(a.value) ? (a.value as unknown[]).filter((x): x is string => typeof x === 'string') : null)).filter((x): x is string[] => x !== null && x.length > 0);
    const rows = options.map((option) => {
      const rankCounts = options.map(() => 0);
      let sum = 0;
      let ranked = 0;
      for (const l of lists) {
        const at = l.indexOf(option);
        if (at >= 0 && at < rankCounts.length) { rankCounts[at]! += 1; sum += at + 1; ranked += 1; }
      }
      return { option, timesRanked: ranked, meanRank: ranked > 0 ? round2(sum / ranked) : null, rankCounts };
    });
    // Ordered by mean rank (position 1 = the top label). Options nobody ranked sort last and show no rank.
    rows.sort((a, b) => (a.meanRank ?? Number.POSITIVE_INFINITY) - (b.meanRank ?? Number.POSITIVE_INFINITY));
    return { kind: 'ranking', answered: lists.length, method: 'mean_rank', rankAll: v.maxRanked === undefined, topLabel: str(v.topLabel), bottomLabel: str(v.bottomLabel), options: rows };
  }
  const texts = answers.map((a) => ({ text: typeof a.value === 'string' ? a.value : '', at: a.at ?? null })).filter((x) => x.text.length > 0);
  if (settings.includeText !== true) return { kind: 'text', answered: texts.length, shown: 0, truncated: false, redacted: true, responses: [] };
  const responses = [...texts].sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? ''))).slice(0, TEXT_SUMMARY_LIMIT);
  return { kind: 'text', answered: texts.length, shown: responses.length, truncated: texts.length > responses.length, redacted: false, responses };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Format modules
// ---------------------------------------------------------------------------------------------------------------------------
export interface SurveyFormatModule {
  id: SurveyFormatId;
  /** Engine question types this format may produce; the server refuses anything else for a survey of this format. */
  engineTypes: readonly SurveyQuestionType[];
  defaultQuestion(id: string): FormatQuestionConfig;
  /** Format-specific rules the structural schema cannot express. Returns issue codes (translated by the editor). */
  semanticIssues(question: FormatQuestionConfig, index: number): FormatConfigIssue[];
  schema: z.ZodType<SurveyFormatConfig>;
  toEngine(question: FormatQuestionConfig): SurveyQuestionInput;
}

const issue = (index: number, field: string, code: string): FormatConfigIssue => ({ path: `questions.${index}.${field}`, code });
const dupLabels = (labels: string[]) => new Set(labels.map((l) => l.trim().toLocaleLowerCase())).size !== labels.length;
const dupIds = (ids: string[]) => new Set(ids).size !== ids.length;
const tidy = <T extends object>(value: T): T => Object.fromEntries(Object.entries(value).filter(([, x]) => x !== undefined && x !== '')) as T;
const opt = (id: string, label: string) => ({ id, label });

const modules: { [K in SurveyFormatId]: SurveyFormatModule } = {
  multiple_choice: {
    id: 'multiple_choice', engineTypes: ['single_choice'], schema: configOf(multipleChoiceQuestion) as unknown as z.ZodType<SurveyFormatConfig>,
    defaultQuestion: (id) => ({ id, text: '', required: true, options: [opt('o1', ''), opt('o2', '')] }),
    semanticIssues: (q, i) => { const c = q as MultipleChoiceQuestionConfig; const out: FormatConfigIssue[] = [];
      if (dupLabels(c.options.map((o) => o.label))) out.push(issue(i, 'options', 'optionsDuplicate'));
      if (dupIds(c.options.map((o) => o.id))) out.push(issue(i, 'options', 'idsDuplicate')); return out; },
    toEngine: (q) => { const c = q as MultipleChoiceQuestionConfig;
      return { key: c.id, label: c.text, type: 'single_choice', required: c.required, options: c.options.map((o) => o.label), validation: tidy({ helper: c.helper, randomize: c.randomize || undefined }) }; },
  },
  yes_no: {
    id: 'yes_no', engineTypes: ['single_choice'], schema: configOf(yesNoQuestion) as unknown as z.ZodType<SurveyFormatConfig>,
    defaultQuestion: (id) => ({ id, text: '', required: true, labels: { yes: 'Yes', no: 'No' }, includeNotSure: false }),
    semanticIssues: (q, i) => { const c = q as YesNoQuestionConfig;
      const labels = [c.labels.yes, c.labels.no, ...(c.includeNotSure ? [c.labels.notSure ?? ''] : [])];
      const out: FormatConfigIssue[] = [];
      if (c.includeNotSure && !c.labels.notSure) out.push(issue(i, 'labels', 'notSureLabelRequired'));
      if (dupLabels(labels)) out.push(issue(i, 'labels', 'labelsDuplicate')); return out; },
    toEngine: (q) => { const c = q as YesNoQuestionConfig;
      return { key: c.id, label: c.text, type: 'single_choice', required: c.required, options: [c.labels.yes, c.labels.no, ...(c.includeNotSure && c.labels.notSure ? [c.labels.notSure] : [])], validation: tidy({ helper: c.helper }) }; },
  },
  rating_scale: {
    id: 'rating_scale', engineTypes: ['rating'], schema: configOf(ratingQuestion) as unknown as z.ZodType<SurveyFormatConfig>,
    defaultQuestion: (id) => ({ id, text: '', required: true, min: 1, max: 5, step: 1, display: 'number' }),
    semanticIssues: (q, i) => { const c = q as RatingQuestionConfig; const out: FormatConfigIssue[] = [];
      if (c.max <= c.min) out.push(issue(i, 'max', 'maxAboveMin'));
      else {
        if ((c.max - c.min) % c.step !== 0) out.push(issue(i, 'step', 'stepNotAligned'));
        const points = Math.floor((c.max - c.min) / c.step) + 1;
        if (points < 2 || points > 10) out.push(issue(i, 'max', 'pointsRange'));
      }
      if (c.display === 'star' && (c.min !== 1 || c.step !== 1 || c.max > 7)) out.push(issue(i, 'display', 'starsIncompatible'));
      return out; },
    toEngine: (q) => { const c = q as RatingQuestionConfig;
      return { key: c.id, label: c.text, type: 'rating', required: c.required, validation: tidy({ min: c.min, max: c.max, step: c.step, lowLabel: c.lowLabel, midLabel: c.midLabel, highLabel: c.highLabel, display: c.display, helper: c.helper }) }; },
  },
  open_ended: {
    id: 'open_ended', engineTypes: ['text', 'textarea'], schema: configOf(openEndedQuestion) as unknown as z.ZodType<SurveyFormatConfig>,
    defaultQuestion: (id) => ({ id, text: '', required: false, mode: 'long', minLength: 0, maxLength: 1000 }),
    semanticIssues: (q, i) => { const c = q as OpenEndedQuestionConfig; const out: FormatConfigIssue[] = [];
      if (c.maxLength < c.minLength) out.push(issue(i, 'maxLength', 'maxBelowMin'));
      if (c.mode === 'short' && c.maxLength > 300) out.push(issue(i, 'maxLength', 'shortTooLong')); return out; },
    toEngine: (q) => { const c = q as OpenEndedQuestionConfig;
      return { key: c.id, label: c.text, type: c.mode === 'short' ? 'text' : 'textarea', required: c.required, validation: tidy({ minLength: c.minLength || undefined, maxLength: c.maxLength, placeholder: c.placeholder, helper: c.helper }) }; },
  },
  checklist: {
    id: 'checklist', engineTypes: ['multi_choice'], schema: configOf(checklistQuestion) as unknown as z.ZodType<SurveyFormatConfig>,
    defaultQuestion: (id) => ({ id, text: '', required: true, options: [opt('o1', ''), opt('o2', '')], minSelections: 1, maxSelections: 2 }),
    semanticIssues: (q, i) => { const c = q as ChecklistQuestionConfig; const out: FormatConfigIssue[] = [];
      if (dupLabels(c.options.map((o) => o.label))) out.push(issue(i, 'options', 'optionsDuplicate'));
      if (dupIds(c.options.map((o) => o.id))) out.push(issue(i, 'options', 'idsDuplicate'));
      if (c.maxSelections < c.minSelections) out.push(issue(i, 'maxSelections', 'maxBelowMin'));
      if (c.maxSelections > c.options.length || c.minSelections > c.options.length) out.push(issue(i, 'maxSelections', 'selectionsExceedOptions')); return out; },
    toEngine: (q) => { const c = q as ChecklistQuestionConfig;
      return { key: c.id, label: c.text, type: 'multi_choice', required: c.required, options: c.options.map((o) => o.label), validation: tidy({ minSelections: c.minSelections || undefined, maxSelections: c.maxSelections, helper: c.helper }) }; },
  },
  visual_reaction: {
    id: 'visual_reaction', engineTypes: ['single_choice'], schema: configOf(visualReactionQuestion) as unknown as z.ZodType<SurveyFormatConfig>,
    defaultQuestion: (id) => ({ id, text: '', required: true, reactionSet: [
      { id: 'r1', symbol: '😞', label: 'Very unhappy' }, { id: 'r2', symbol: '🙁', label: 'Unhappy' }, { id: 'r3', symbol: '😐', label: 'Neutral' },
      { id: 'r4', symbol: '🙂', label: 'Happy' }, { id: 'r5', symbol: '😍', label: 'Very happy' }] }),
    semanticIssues: (q, i) => { const c = q as VisualReactionQuestionConfig; const out: FormatConfigIssue[] = [];
      if (dupLabels(c.reactionSet.map((r) => r.label))) out.push(issue(i, 'reactionSet', 'labelsDuplicate'));
      if (dupIds(c.reactionSet.map((r) => r.id))) out.push(issue(i, 'reactionSet', 'idsDuplicate')); return out; },
    toEngine: (q) => { const c = q as VisualReactionQuestionConfig;
      return { key: c.id, label: c.text, type: 'single_choice', required: c.required, options: c.reactionSet.map((r) => r.label), validation: tidy({ symbols: c.reactionSet.map((r) => r.symbol), helper: c.helper }) }; },
  },
  ranking: {
    id: 'ranking', engineTypes: ['ranking'], schema: configOf(rankingQuestion) as unknown as z.ZodType<SurveyFormatConfig>,
    defaultQuestion: (id) => ({ id, text: '', required: true, options: [opt('o1', ''), opt('o2', ''), opt('o3', '')], rankAll: true }),
    semanticIssues: (q, i) => { const c = q as RankingQuestionConfig; const out: FormatConfigIssue[] = [];
      if (dupLabels(c.options.map((o) => o.label))) out.push(issue(i, 'options', 'optionsDuplicate'));
      if (dupIds(c.options.map((o) => o.id))) out.push(issue(i, 'options', 'idsDuplicate'));
      if (!c.rankAll && (c.maxRanked === undefined || c.maxRanked >= c.options.length)) out.push(issue(i, 'maxRanked', 'partialNeedsFewer')); return out; },
    toEngine: (q) => { const c = q as RankingQuestionConfig;
      return { key: c.id, label: c.text, type: 'ranking', required: c.required, options: c.options.map((o) => o.label), validation: tidy({ ...(c.rankAll ? {} : { maxRanked: c.maxRanked }), topLabel: c.topLabel, bottomLabel: c.bottomLabel, helper: c.helper }) }; },
  },
};

export const surveyFormatRegistry: Readonly<Record<SurveyFormatId, SurveyFormatModule>> = modules;
export const getSurveyFormat = (id: SurveyFormatId): SurveyFormatModule => modules[id];

export function defaultFormatConfig(format: SurveyFormatId): SurveyFormatConfig {
  return { schemaVersion: SURVEY_FORMAT_SCHEMA_VERSION, questions: [modules[format].defaultQuestion('q1')] };
}

/**
 * Validates a format configuration and derives the shared engine's questions from it. The derived questions are the only ones
 * ever stored for a format survey, so a client can neither choose the engine type nor smuggle in a question the format forbids.
 */
export function compileFormatConfig(format: SurveyFormatId, raw: unknown): CompileResult {
  const module = modules[format];
  const parsed = module.schema.safeParse(raw);
  if (!parsed.success) return { ok: false, issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), code: i.code })) };
  const config = parsed.data;
  const issues: FormatConfigIssue[] = [];
  if (dupIds(config.questions.map((q) => q.id))) issues.push({ path: 'questions', code: 'idsDuplicate' });
  config.questions.forEach((q, index) => issues.push(...module.semanticIssues(q, index)));
  if (issues.length > 0) return { ok: false, issues };
  const questions: SurveyQuestionInput[] = [];
  for (const q of config.questions) {
    const derived = surveyQuestionInputSchema.safeParse(module.toEngine(q));
    if (!derived.success) return { ok: false, issues: derived.error.issues.map((i) => ({ path: `questions.${config.questions.indexOf(q)}.${i.path.join('.')}`, code: i.code })) };
    if (!module.engineTypes.includes(derived.data.type)) return { ok: false, issues: [{ path: 'questions', code: 'engineTypeNotAllowed' }] };
    questions.push(derived.data);
  }
  return { ok: true, config, questions };
}
