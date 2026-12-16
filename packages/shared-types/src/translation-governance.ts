import { z } from 'zod';
import { BATCH_2_DRAFT_LOCALES, INTENDED_UI_LOCALES, type PriorityLocale } from './locale-registry';
import { AI_VALIDATION_AREAS, classifyTranslation, isValidAiValidation, type AiValidationRecord, type TranslationClass } from './translation-classification';

/* ---------------------------------------------------------------------------------------------------------------------------------------------------------
 * I18N-GOV-02B  AI validation record intake. A record is only accepted from a pass that is INDEPENDENT of the drafting run, covers all seven areas for the exact
 * revision, has zero open findings and carries the literal "not a native-speaker certification" flag. Nothing here produces a record: it only checks one.
 * ------------------------------------------------------------------------------------------------------------------------------------------------------- */
export interface AiValidationSubmission {
  locale: PriorityLocale;
  revision: string;
  /** Named model or tool and version that performed the validation. */
  validator: string;
  /** Identifier of the run (or tool and settings) that produced the draft, and of the validation run. They must differ. */
  draftingRun: string;
  validationRun: string;
  /** Model or tool that drafted the translation. The validator must not be the same one. */
  draftedWith: string;
  performedAt: string;
  areas: readonly string[];
  openFindings: number;
  evidence: string;
  notNativeSpeakerCertification: boolean;
}

const filled = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;

/** Problems that stop a submission from becoming an `AiValidationRecord`; empty means acceptable. */
export function aiValidationSubmissionProblems(sub: AiValidationSubmission, currentRevision: string | null): string[] {
  const p: string[] = [];
  if (!(BATCH_2_DRAFT_LOCALES as readonly string[]).includes(sub.locale)) p.push('locale is not a drafted priority locale');
  if (currentRevision === null || sub.revision !== currentRevision) p.push('revision is not the current catalogue revision of this locale');
  if (!filled(sub.validator) || !filled(sub.draftingRun) || !filled(sub.validationRun) || !filled(sub.draftedWith)) p.push('validator, draftedWith, draftingRun and validationRun are all required');
  else {
    if (sub.validationRun.trim() === sub.draftingRun.trim()) p.push('the validation must be a different run from the drafting run');
    if (sub.validator.trim().toLowerCase() === sub.draftedWith.trim().toLowerCase()) p.push('the validator must not be the same model or tool (and version) that drafted the translation');
  }
  for (const area of AI_VALIDATION_AREAS) if (!sub.areas.includes(area)) p.push(`area not covered: ${area}`);
  if (!Number.isInteger(sub.openFindings) || sub.openFindings !== 0) p.push('open findings must be zero');
  if (!filled(sub.evidence) || !filled(sub.performedAt) || Number.isNaN(Date.parse(sub.performedAt))) p.push('evidence and a valid performedAt are required');
  if (sub.notNativeSpeakerCertification !== true) p.push('the record must state it is not a native-speaker certification');
  return p;
}

/** The record that feeds classification, or null with the reasons. It is a candidate only: adding it to the committed evidence list is a reviewed change. */
export function toAiValidationRecord(sub: AiValidationSubmission, currentRevision: string | null): { record: AiValidationRecord | null; problems: string[] } {
  const problems = aiValidationSubmissionProblems(sub, currentRevision);
  if (problems.length > 0) return { record: null, problems };
  const record: AiValidationRecord = { locale: sub.locale, revision: sub.revision, validator: sub.validator, performedAt: sub.performedAt, areas: AI_VALIDATION_AREAS.slice(), openFindings: 0, evidence: sub.evidence, notNativeSpeakerCertification: true };
  return isValidAiValidation(record, sub.revision) ? { record, problems: [] } : { record: null, problems: ['record failed the classification check'] };
}

/* ---------------------------------------------------------------------------------------------------------------------------------------------------------
 * I18N-GOV-02C  Translation acknowledgement notice. The notice TEXT is product copy pending Owner (and, where it touches legal wording, legal) approval:
 * the version below is a draft and the control that shows it stays off until the Owner approves the wording.
 * ------------------------------------------------------------------------------------------------------------------------------------------------------- */
export const TRANSLATION_NOTICE_VERSION = 'draft-1';
export const TRANSLATION_NOTICE_CLASSES: readonly TranslationClass[] = ['AI_TRANSLATED', 'AI_VALIDATED', 'COMMUNITY_REVIEWED'];

/** The notice is owed for a released locale whose class is below PROFESSIONALLY_REVIEWED. Existing locales (en, es, fr, ar) never show it. */
export function translationNoticeApplies(locale: string): boolean {
  if (!(BATCH_2_DRAFT_LOCALES as readonly string[]).includes(locale)) return false;
  const c = classifyTranslation(locale as PriorityLocale);
  return c !== null && TRANSLATION_NOTICE_CLASSES.includes(c.class);
}

export const translationNoticeAckSchema = z.object({
  locale: z.enum(INTENDED_UI_LOCALES),
  noticeVersion: z.literal(TRANSLATION_NOTICE_VERSION),
}).strict();
export type TranslationNoticeAck = z.infer<typeof translationNoticeAckSchema>;

/* ---------------------------------------------------------------------------------------------------------------------------------------------------------
 * I18N-GOV-02E  Correction workflow. Public input never edits a catalogue: a correction is a PROPOSAL recorded here; RELEASED only records the reference of the
 * governed change that regenerated the revision hash. Approval is the platform administrator's, and never the person who proposed it.
 * ------------------------------------------------------------------------------------------------------------------------------------------------------- */
export const TRANSLATION_CORRECTION_STATUSES = ['REPORTED', 'VALIDATION', 'REVIEW', 'APPROVED', 'CORRECTED', 'RELEASED', 'REJECTED'] as const;
export type TranslationCorrectionStatus = (typeof TRANSLATION_CORRECTION_STATUSES)[number];

export const TRANSLATION_CORRECTION_TRANSITIONS: Readonly<Record<TranslationCorrectionStatus, readonly TranslationCorrectionStatus[]>> = Object.freeze({
  REPORTED: ['VALIDATION', 'REJECTED'],
  VALIDATION: ['REVIEW', 'REJECTED'],
  REVIEW: ['APPROVED', 'REJECTED'],
  APPROVED: ['CORRECTED', 'REJECTED'],
  CORRECTED: ['RELEASED'],
  RELEASED: [],
  REJECTED: [],
});
export const isLegalCorrectionTransition = (from: string, to: string): boolean => (TRANSLATION_CORRECTION_TRANSITIONS as Record<string, readonly string[]>)[from]?.includes(to) ?? false;
/** Only these may be set by an administrator (approval is the second pair of eyes, never the proposer). */
export const TRANSLATION_ADMIN_ONLY_STATUSES: readonly TranslationCorrectionStatus[] = ['APPROVED', 'RELEASED'];

export const TRANSLATION_TEXT_MAX = 500;
export const TRANSLATION_NOTE_MAX = 1000;
const keyShape = z.string().regex(/^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+){1,8}$/).max(160);
const REF = /^[A-Za-z0-9._:/#@+-]{4,200}$/;
// Strip control and bidirectional-override characters, collapse whitespace.
const BAD = new RegExp('[\\u0000-\\u001F\\u007F\\u200E\\u200F\\u202A-\\u202E\\u2066-\\u2069]', 'g');
const clean = (s: string): string => s.replace(BAD, ' ').replace(/\s+/g, ' ').trim();

export const translationCorrectionCreateSchema = z.object({
  locale: z.enum(BATCH_2_DRAFT_LOCALES),
  translationKey: keyShape,
  proposedText: z.string().transform(clean).pipe(z.string().min(1).max(TRANSLATION_TEXT_MAX)),
  qualityReportId: z.string().uuid().optional(),
}).strict();
export type TranslationCorrectionCreate = z.infer<typeof translationCorrectionCreateSchema>;

export const translationCorrectionTransitionSchema = z.object({
  to: z.enum(TRANSLATION_CORRECTION_STATUSES),
  note: z.string().transform(clean).pipe(z.string().min(1).max(TRANSLATION_NOTE_MAX)).optional(),
  releaseReference: z.string().regex(REF).optional(),
}).strict().superRefine((v, ctx) => {
  if (v.to === 'REJECTED' && !v.note) ctx.addIssue({ code: 'custom', path: ['note'], message: 'A rejection needs a reason.' });
  if (v.to === 'RELEASED' && !v.releaseReference) ctx.addIssue({ code: 'custom', path: ['releaseReference'], message: 'A release needs the reference of the governed change that regenerated the revision.' });
  if (v.to !== 'RELEASED' && v.releaseReference) ctx.addIssue({ code: 'custom', path: ['releaseReference'], message: 'Only a release carries a reference.' });
});
export type TranslationCorrectionTransition = z.infer<typeof translationCorrectionTransitionSchema>;

export const translationCorrectionQuerySchema = z.object({
  status: z.enum(TRANSLATION_CORRECTION_STATUSES).optional(),
  locale: z.enum(BATCH_2_DRAFT_LOCALES).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(25),
  offset: z.coerce.number().int().min(0).max(10000).default(0),
}).strict();
