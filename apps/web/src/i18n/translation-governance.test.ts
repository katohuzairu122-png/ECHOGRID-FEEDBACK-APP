import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  AI_VALIDATION_AREAS, AI_VALIDATION_RECORDS, aiValidationSubmissionProblems, classifyTranslation, getReviewedLocaleRevision, isLegalCorrectionTransition,
  toAiValidationRecord, translationCorrectionCreateSchema, translationCorrectionTransitionSchema, translationNoticeApplies, translationNoticeAckSchema,
  TRANSLATION_NOTICE_VERSION, type AiValidationSubmission,
} from '@echo-grid-feedback/shared-types';

const rev = getReviewedLocaleRevision('de')!;
const good = (): AiValidationSubmission => ({ locale: 'de', revision: rev, validator: 'validator-x 2.0', draftedWith: 'drafter-y 1.0', draftingRun: 'run-draft-1', validationRun: 'run-val-9', performedAt: '2026-12-16T10:00:00Z', areas: [...AI_VALIDATION_AREAS], openFindings: 0, evidence: 'validation-report-ref-1', notNativeSpeakerCertification: true });

describe('02B validation intake', () => {
  it('accepts a complete independent submission and the record then classifies the locale AI_VALIDATED', () => {
    const { record, problems } = toAiValidationRecord(good(), rev);
    expect(problems).toEqual([]);
    expect(classifyTranslation('de', { aiValidations: [record!] })!.class).toBe('AI_VALIDATED');
  });
  it('rejects self-validation, a reused run, a stale revision, a missing area, open findings and a certification claim', () => {
    expect(aiValidationSubmissionProblems({ ...good(), validator: 'DRAFTER-y 1.0' }, rev).join()).toMatch(/same model or tool/);
    expect(aiValidationSubmissionProblems({ ...good(), validationRun: 'run-draft-1' }, rev).join()).toMatch(/different run/);
    expect(aiValidationSubmissionProblems(good(), `sha256:${'0'.repeat(64)}`).join()).toMatch(/current catalogue revision/);
    expect(aiValidationSubmissionProblems({ ...good(), areas: ['accuracy'] }, rev).length).toBeGreaterThanOrEqual(6);
    expect(aiValidationSubmissionProblems({ ...good(), openFindings: 2 }, rev).join()).toMatch(/zero/);
    expect(aiValidationSubmissionProblems({ ...good(), notNativeSpeakerCertification: false }, rev).join()).toMatch(/not a native-speaker/);
    expect(aiValidationSubmissionProblems({ ...good(), locale: 'en' as never }, rev).join()).toMatch(/not a drafted/);
  });
  it('the committed evidence list is still empty: no validation was produced here', () => { expect(AI_VALIDATION_RECORDS).toHaveLength(0); });
});

describe('02C notice applicability', () => {
  it('is owed for the 12 drafted languages and never for en, es, fr, ar', () => {
    for (const l of ['hi', 'ur', 'fil', 'bn', 'sw', 'lg', 'tr', 'de', 'pt', 'ru', 'id', 'zh-Hans']) expect(translationNoticeApplies(l), l).toBe(true);
    for (const l of ['en', 'es', 'fr', 'ar', 'xx']) expect(translationNoticeApplies(l), l).toBe(false);
  });
  it('an acknowledgement names a known language and the current notice version only', () => {
    expect(translationNoticeAckSchema.safeParse({ locale: 'de', noticeVersion: TRANSLATION_NOTICE_VERSION }).success).toBe(true);
    expect(translationNoticeAckSchema.safeParse({ locale: 'de', noticeVersion: 'old' }).success).toBe(false);
    expect(translationNoticeAckSchema.safeParse({ locale: 'de', noticeVersion: TRANSLATION_NOTICE_VERSION, userId: 'x' }).success).toBe(false);
  });
});

describe('02E correction workflow contract', () => {
  it('only moves forward along REPORTED, VALIDATION, REVIEW, APPROVED, CORRECTED, RELEASED; rejection is terminal; nothing skips approval', () => {
    const path = ['REPORTED', 'VALIDATION', 'REVIEW', 'APPROVED', 'CORRECTED', 'RELEASED'];
    for (let i = 0; i < path.length - 1; i++) expect(isLegalCorrectionTransition(path[i]!, path[i + 1]!)).toBe(true);
    expect(isLegalCorrectionTransition('REVIEW', 'CORRECTED')).toBe(false);
    expect(isLegalCorrectionTransition('REPORTED', 'APPROVED')).toBe(false);
    expect(isLegalCorrectionTransition('REJECTED', 'REPORTED')).toBe(false);
    expect(isLegalCorrectionTransition('RELEASED', 'REJECTED')).toBe(false);
    expect(isLegalCorrectionTransition('CORRECTED', 'REJECTED')).toBe(false);
  });
  it('creation accepts a drafted locale, a dotted key and cleaned text; refuses anything else', () => {
    const ok = translationCorrectionCreateSchema.parse({ locale: 'de', translationKey: 'common.reportIssue.title', proposedText: '  Ein‮ Problem  melden ' });
    expect(ok.proposedText).toBe('Ein Problem melden');
    for (const bad of [{ locale: 'en' }, { translationKey: 'plain' }, { proposedText: '' }, { proposedText: 'x'.repeat(501) }, { extra: 1 }]) {
      expect(translationCorrectionCreateSchema.safeParse({ locale: 'de', translationKey: 'a.b', proposedText: 'x', ...bad }).success).toBe(false);
    }
  });
  it('rejection needs a reason; a release needs a reference and only a release may carry one', () => {
    expect(translationCorrectionTransitionSchema.safeParse({ to: 'REJECTED' }).success).toBe(false);
    expect(translationCorrectionTransitionSchema.safeParse({ to: 'REJECTED', note: 'wrong' }).success).toBe(true);
    expect(translationCorrectionTransitionSchema.safeParse({ to: 'RELEASED' }).success).toBe(false);
    expect(translationCorrectionTransitionSchema.safeParse({ to: 'RELEASED', releaseReference: 'pr:1234' }).success).toBe(true);
    expect(translationCorrectionTransitionSchema.safeParse({ to: 'CORRECTED', releaseReference: 'pr:1234' }).success).toBe(false);
  });
});

it('the offline packet tool lists exactly the required validation areas', () => {
  const src = readFileSync(path.resolve(__dirname, '../../scripts/i18n-validation-packet.mjs'), 'utf8');
  const listed = /const AI_VALIDATION_AREAS = \[([^\]]+)\]/.exec(src)![1]!.split(',').map((x) => x.trim().replace(/'/g, ''));
  expect(listed).toEqual([...AI_VALIDATION_AREAS]);
});
