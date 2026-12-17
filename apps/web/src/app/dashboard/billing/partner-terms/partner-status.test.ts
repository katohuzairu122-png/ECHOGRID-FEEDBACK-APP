import { describe, expect, it } from 'vitest';
import { parsePartnerEnrollment } from './partner-status';

const enrollment = { status: 'active', policyVersion: 'PC-ECON/1', acceptedAt: '2026-12-01T00:00:00.000Z',
  effectiveAt: '2026-12-02T00:00:00.000Z', suspendedAt: null };
describe('PCA-01 enrollment response boundary', () => {
  it('only recognizes a deliberate absence for the active business', () => {
    expect(parsePartnerEnrollment({ businessId: 'a', enrollment: null }, 'a')).toEqual({ status: 'ready', enrollment: null });
    expect(parsePartnerEnrollment({ businessId: 'a' }, 'a')).toBeNull();
    expect(parsePartnerEnrollment({ businessId: 'b', enrollment: null }, 'a')).toBeNull();
  });
  it('returns only recorded enrollment fields', () => {
    expect(parsePartnerEnrollment({ businessId: 'a', enrollment: { ...enrollment, acceptedByUserId: 'private' } }, 'a'))
      .toEqual({ status: 'ready', enrollment });
  });
  it.each([{ status: 'pending' }, { effectiveAt: 'bad' }, { suspendedAt: 'bad' }, { policyVersion: '' }])
    ('rejects invalid fields %j', (patch) => {
      expect(parsePartnerEnrollment({ businessId: 'a', enrollment: { ...enrollment, ...patch } }, 'a')).toBeNull();
    });
});
