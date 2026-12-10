import { describe, expect, it } from 'vitest';
import { readPrivacyCenter } from './privacy-center';

const entry = (over: Record<string, unknown> = {}) => ({ id: '11111111-1111-4111-8111-111111111111', category: 'required', purpose: 'terms_acceptance', channel: null, businessName: null, status: 'active', documentTitle: 'T', versionNo: 2, versionLabel: 'v2', decidedAt: '2027-01-02T00:00:00.000Z', endedAt: null, action: 'none', ...over });
const valid = () => ({
  required: { terms: entry(), privacy: null }, optional: { platformMarketing: { state: 'none', since: null } },
  communication: { businessMarketingAvailable: false, businessMarketing: [] }, community: { membershipActive: false, discoverable: null },
  loyalty: [], requests: [], history: [entry()],
});

describe('readPrivacyCenter (LEGAL-CENTER-01H)', () => {
  it('accepts the documented shape', () => { expect(readPrivacyCenter(valid())).not.toBeNull(); });
  it('treats anything malformed as unavailable, never a half page', () => {
    const bad: unknown[] = [null, 'x', [], {}, { ...valid(), optional: { platformMarketing: { state: 'maybe', since: null } } },
      { ...valid(), history: [entry({ status: 'weird' })] }, { ...valid(), community: { membershipActive: 'yes', discoverable: null } },
      { ...valid(), requests: [{ ref: 'PRV-AAAAAAAAAAAA', kind: 'access', state: 'done' }] }, { ...valid(), communication: { businessMarketingAvailable: true, businessMarketing: [{ businessId: 'b', channel: 'email', state: 'maybe' }] } }];
    for (const b of bad) expect(readPrivacyCenter(b)).toBeNull();
  });
});
