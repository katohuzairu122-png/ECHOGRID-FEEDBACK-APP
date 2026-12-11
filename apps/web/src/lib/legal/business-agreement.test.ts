import { describe, expect, it } from 'vitest';
import { businessAgreementHref, b2bLegalCenterHref, readB2bTermsBridge, readBusinessAgreementRequirement } from './business-agreement';

const ID = '11111111-1111-4111-8111-111111111111';
const ref = { versionId: ID, versionNo: 2, effectiveDate: '2027-01-01' };

describe('business agreement model (LEGAL-CENTER-01G)', () => {
  it('shows the step only when the API says active and names a well-formed version', () => {
    const ok = readBusinessAgreementRequirement({ active: true, agreement: { versionId: ID, versionNo: 1, locale: 'en', title: 'T', effectiveDate: null, contentDigest: 'x' } });
    expect(ok?.agreement.versionId).toBe(ID);
    expect(businessAgreementHref(ok!.agreement)).toBe(`/legal/business-services-agreement/versions/${ID}`);
    for (const bad of [null, 'x', {}, { active: false, agreement: null }, { active: true, agreement: null }, { active: false, agreement: { versionId: ID, versionNo: 1, locale: 'en' } },
      { active: true, agreement: { versionId: '../x', versionNo: 1, locale: 'en' } }]) expect(readBusinessAgreementRequirement(bad)).toBeNull();
  });
  it('reads each B2B bridge state and treats malformed input as unknown', () => {
    expect(readB2bTermsBridge({ state: 'no_published_terms' })).toEqual({ state: 'no_published_terms' });
    expect(readB2bTermsBridge({ state: 'awaiting_b2b_activation', legalCenter: ref })?.state).toBe('awaiting_b2b_activation');
    expect(readB2bTermsBridge({ state: 'available', b2b: { version: 'b-1', effectiveAt: '2027-01-02T00:00:00.000Z' }, legalCenter: null, match: 'not_in_legal_center' })?.state).toBe('available');
    for (const bad of [null, {}, { state: 'available', b2b: { version: 'b' }, match: 'identical', legalCenter: null }, { state: 'available', b2b: { version: 'b', effectiveAt: 'x' }, match: 'maybe', legalCenter: null },
      { state: 'awaiting_b2b_activation', legalCenter: { versionId: 'bad', versionNo: 1 } }]) expect(readB2bTermsBridge(bad)).toBeNull();
    expect(b2bLegalCenterHref(ref)).toBe(`/legal/b2b-participation-terms/versions/${ID}`);
  });
});
