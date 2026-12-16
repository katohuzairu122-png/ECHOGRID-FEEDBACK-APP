import { describe, expect, it } from 'vitest';
import type { BATCH_2_DRAFT_LOCALES} from '@echo-grid-feedback/shared-types';
import {
  AI_VALIDATION_AREAS, AI_VALIDATION_RECORDS, COMMUNITY_REVIEW_RECORDS, COMMUNITY_MIN_DISTINCT_REVIEWERS, classifyAllPriorityLocales, classifyTranslation,
  getReviewedLocaleRevision, isGovernedLegalNamespace, type AiValidationRecord,
} from '@echo-grid-feedback/shared-types';

const rev = (l: (typeof BATCH_2_DRAFT_LOCALES)[number]) => getReviewedLocaleRevision(l)!;
const ai = (l: (typeof BATCH_2_DRAFT_LOCALES)[number], over: Partial<AiValidationRecord> = {}): AiValidationRecord => ({
  locale: l, revision: rev(l), validator: 'synthetic validator v1', performedAt: '2026-12-16', areas: AI_VALIDATION_AREAS, openFindings: 0, evidence: 'synthetic record', notNativeSpeakerCertification: true, ...over,
});

describe('I18N-GOV-02A/B translation classification', () => {
  it('classifies all 12 released priority locales as AI_TRANSLATED today: no validation or review record exists', () => {
    expect(AI_VALIDATION_RECORDS).toHaveLength(0);
    expect(COMMUNITY_REVIEW_RECORDS).toHaveLength(0);
    const all = classifyAllPriorityLocales();
    expect(all).toHaveLength(12);
    expect(new Set(all.map((c) => c.class))).toEqual(new Set(['AI_TRANSLATED']));
    for (const c of all) expect(c.revision).toBe(rev(c.locale));
  });

  it('never classifies the existing locales (they have no machine-draft record)', () => {
    for (const l of ['en', 'es', 'fr', 'ar'] as const) expect(() => classifyTranslation(l as never)).not.toThrow();
    expect(classifyTranslation('en' as never)).toBeNull();
  });

  it('an AI validation counts only for the exact revision, only when complete, with no open finding, and is flagged as not a certification', () => {
    expect(classifyTranslation('de', { aiValidations: [ai('de')] })?.class).toBe('AI_VALIDATED');
    expect(classifyTranslation('de', { aiValidations: [ai('de')] })?.basis).toMatch(/not a native-speaker certification/);
    expect(classifyTranslation('de', { aiValidations: [ai('de', { revision: 'sha256:' + '0'.repeat(64) })] })?.class).toBe('AI_TRANSLATED'); // stale revision
    expect(classifyTranslation('de', { aiValidations: [ai('de', { openFindings: 1 })] })?.class).toBe('AI_TRANSLATED');
    expect(classifyTranslation('de', { aiValidations: [ai('de', { areas: AI_VALIDATION_AREAS.slice(1) })] })?.class).toBe('AI_TRANSLATED'); // an area missing
    expect(classifyTranslation('de', { aiValidations: [ai('de', { validator: ' ' })] })?.class).toBe('AI_TRANSLATED');
    expect(classifyTranslation('fr' as never, { aiValidations: [ai('de')] })).toBeNull();
    expect(classifyTranslation('tr', { aiValidations: [ai('de')] })?.class).toBe('AI_TRANSLATED'); // another locale's record does not transfer
  });

  it('community review needs enough distinct reviewers for the exact revision and outranks an AI validation', () => {
    const base = { locale: 'ru' as const, revision: rev('ru'), evidence: 'synthetic community record' };
    expect(classifyTranslation('ru', { communityReviews: [{ ...base, distinctReviewers: COMMUNITY_MIN_DISTINCT_REVIEWERS - 1 }] })?.class).toBe('AI_TRANSLATED');
    expect(classifyTranslation('ru', { communityReviews: [{ ...base, distinctReviewers: COMMUNITY_MIN_DISTINCT_REVIEWERS }] })?.class).toBe('COMMUNITY_REVIEWED');
    expect(classifyTranslation('ru', { communityReviews: [{ ...base, distinctReviewers: 5 }], aiValidations: [ai('ru')] })?.class).toBe('COMMUNITY_REVIEWED');
    expect(classifyTranslation('ru', { communityReviews: [{ ...base, revision: 'stale', distinctReviewers: 5 }] })?.class).toBe('AI_TRANSLATED');
  });

  it('legal, privacy, consent, billing and contract namespaces are outside the classification', () => {
    for (const ns of ['legal', 'legal.terms', 'privacy', 'consent.marketing', 'billing', 'contracts']) expect(isGovernedLegalNamespace(ns)).toBe(true);
    for (const ns of ['common', 'dashboard', 'common.discovery', 'cashier']) expect(isGovernedLegalNamespace(ns)).toBe(false);
  });
});
