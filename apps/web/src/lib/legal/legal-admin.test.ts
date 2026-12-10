import { describe, expect, it } from 'vitest';
import {
  canAdministerLegal, composeReviewReference, describeEventDetails, isCalendarDate, isDirty, latestPerGroup, parseDocumentSlug, parseVersionId,
  planActions, translationStage, validateDraft, type LegalRegistryVersion,
} from './legal-admin';

const AUTHOR = 'author-1'; const OTHER = 'other-2';
const v = (status: string, locale = 'en', translationStatus = 'not_applicable') => ({ status, locale, translationStatus, authorUserId: AUTHOR }) as never;

describe('legal administration access (LC-01C)', () => {
  it('admits only a platform admin who is not impersonating', () => {
    expect(canAdministerLegal({ platformRole: 'admin', impersonatedBy: null })).toBe(true);
    for (const role of ['support', 'billing', null] as const) expect(canAdministerLegal({ platformRole: role, impersonatedBy: null })).toBe(false);
    expect(canAdministerLegal({ platformRole: 'admin', impersonatedBy: 'x' })).toBe(false);
    expect(canAdministerLegal(null)).toBe(false);
  });
  it('accepts only the fourteen slugs and well-formed version ids', () => {
    expect(parseDocumentSlug('terms-of-service')).toBe('terms-of-service');
    expect(parseDocumentSlug('../etc/passwd')).toBeNull();
    expect(parseVersionId('12345678-1234-1234-1234-123456789abc')).not.toBeNull();
    expect(parseVersionId("x'; drop table")).toBeNull();
  });
});

describe('planActions: only valid transitions are offered', () => {
  it('draft: the author edits and submits; anyone else sees a notice and no actions', () => {
    expect(planActions(v('draft'), AUTHOR).actions).toEqual(['edit', 'submit']);
    const other = planActions(v('draft'), OTHER);
    expect(other.actions).toEqual([]); expect(other.notices.length).toBe(1);
  });
  it('in_review: the author cannot approve or return; another admin can', () => {
    expect(planActions(v('in_review'), AUTHOR).actions).toEqual([]);
    expect(planActions(v('in_review'), OTHER).actions).toEqual(['approve', 'return']);
  });
  it('approved: the author cannot publish; another admin can, unless a translation lacks its approval', () => {
    expect(planActions(v('approved'), AUTHOR).actions).toEqual([]);
    expect(planActions(v('approved'), OTHER)).toMatchObject({ actions: ['publish'], publishBlockers: [] });
    const blocked = planActions(v('approved', 'fr', 'in_review'), OTHER);
    expect(blocked.publishBlockers).toHaveLength(1);
    expect(planActions(v('approved', 'fr', 'approved'), OTHER).publishBlockers).toEqual([]);
  });
  it('published and superseded versions are read-only', () => {
    for (const s of ['published', 'superseded']) {
      const plan = planActions(v(s, 'fr', 'approved'), OTHER);
      expect(plan.actions).toEqual([]); expect(plan.translationStatuses).toEqual([]);
    }
  });
  it('the author may never set their own translation to approved', () => {
    expect(planActions(v('in_review', 'fr', 'draft'), AUTHOR).translationStatuses).toEqual(['draft', 'in_review']);
    expect(planActions(v('in_review', 'fr', 'draft'), OTHER).translationStatuses).toEqual(['draft', 'in_review', 'approved']);
    expect(planActions(v('draft', 'en'), OTHER).translationStatuses).toEqual([]);
  });
});

describe('translation stages are distinct from the document status', () => {
  it('labels the governing document and each translation stage', () => {
    expect(translationStage({ locale: 'en', status: 'draft', translationStatus: 'not_applicable' })).toBe('Governing-language document');
    expect(translationStage({ locale: 'fr', status: 'draft', translationStatus: 'draft' })).toBe('Draft translation');
    expect(translationStage({ locale: 'fr', status: 'in_review', translationStatus: 'in_review' })).toBe('Translation under review');
    expect(translationStage({ locale: 'fr', status: 'approved', translationStatus: 'approved' })).toBe('Approved translation');
    expect(translationStage({ locale: 'fr', status: 'published', translationStatus: 'approved' })).toBe('Published translation');
  });
});

describe('composeReviewReference never invents a reviewer', () => {
  const base = { reviewer: '', reference: '', jurisdictionReviewed: 'GB', versionNo: 2, reviewDate: '', qualification: '', verified: false };
  it('records nothing when nothing was entered', () => expect(composeReviewReference(base)).toEqual({ value: null }));
  it('marks an unverified reviewer and keeps only supplied facts', () => {
    const r = composeReviewReference({ ...base, reviewer: 'Example LLP', reference: 'R-9', reviewDate: '2031-01-05' });
    expect(r.value).toBe('Reviewer: Example LLP [unverified]; Ref: R-9; Jur: GB; v2; Reviewed: 2031-01-05');
    expect(composeReviewReference({ ...base, reviewer: 'Example LLP', verified: true }).value).toContain('Reviewer: Example LLP; ');
  });
  it('rejects an impossible date and anything over the 200-character limit', () => {
    expect(composeReviewReference({ ...base, reviewer: 'X', reviewDate: '2031-02-31' }).error).toMatch(/calendar date/);
    expect(composeReviewReference({ ...base, reviewer: 'X'.repeat(210) }).error).toMatch(/200/);
  });
});

describe('draft validation, dirty tracking and dates', () => {
  it('validates title and text like the API', () => {
    expect(validateDraft({ title: 'T', body: 'B' })).toEqual([]);
    expect(validateDraft({ title: ' ', body: '' })).toHaveLength(2);
    expect(validateDraft({ title: 'x'.repeat(201), body: 'B' })).toHaveLength(1);
  });
  it('detects unsaved changes', () => {
    const saved = { title: 'T', body: 'B', governing: 'en' };
    expect(isDirty(saved, { ...saved })).toBe(false);
    expect(isDirty(saved, { ...saved, body: 'B2' })).toBe(true);
  });
  it('accepts only real calendar dates', () => {
    expect(isCalendarDate('2031-02-28')).toBe(true);
    for (const bad of ['2031-02-31', '31/02/2031', '', '2031-13-01']) expect(isCalendarDate(bad)).toBe(false);
  });
  it('renders audit details as plain text', () => {
    expect(describeEventDetails({ from: 'draft', to: null })).toBe('from: draft · to: none');
    expect(describeEventDetails(null)).toBe('');
  });
  it('shows only the newest version per language and jurisdiction', () => {
    const row = (n: number, locale: string): LegalRegistryVersion => ({ id: `${locale}${n}`, locale, jurisdiction: 'GLOBAL', versionNo: n } as never);
    expect(latestPerGroup([row(1, 'en'), row(2, 'en'), row(1, 'fr')]).map((r) => r.id)).toEqual(['en2', 'fr1']);
  });
});
