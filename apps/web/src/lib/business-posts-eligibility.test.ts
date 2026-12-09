import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('./api-client', () => ({ apiFetch: vi.fn(), ApiError: class ApiError extends Error {} }));

import { parsePostEligibility } from './business-posts';

const base = { businessActive: true, publicationState: 'unpublished', profilePublished: false, canPrepareDrafts: true, canSubmit: false, missing: ['profile_published'] };

describe('parsePostEligibility', () => {
  it('accepts the documented shape: an unpublished business may draft but not submit', () => {
    expect(parsePostEligibility(base)).toMatchObject({ canPrepareDrafts: true, canSubmit: false, missing: ['profile_published'] });
  });
  it('reports an inactive business as missing business_active, separately from the profile', () => {
    expect(parsePostEligibility({ ...base, businessActive: false, canPrepareDrafts: false, missing: ['business_active', 'profile_published'] })?.missing).toEqual(['business_active', 'profile_published']);
  });
  it('rejects anything else (unknown state, unknown requirement, wrong types)', () => {
    expect(parsePostEligibility(null)).toBeNull();
    expect(parsePostEligibility({ ...base, publicationState: 'live' })).toBeNull();
    expect(parsePostEligibility({ ...base, missing: ['b2b_terms'] })).toBeNull();
    expect(parsePostEligibility({ ...base, canSubmit: 'yes' })).toBeNull();
  });
});
