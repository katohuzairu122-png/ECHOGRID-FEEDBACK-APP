import { describe, expect, it } from 'vitest';
import { parseMemberEnrollmentAttention } from './member-enrollment-attention';
const businessId = 'a0000000-0000-0000-0000-000000000001';
const id = 'a0000000-0000-0000-0000-000000000002';
const customerId = 'a0000000-0000-0000-0000-000000000003';
const since = '2026-12-16T12:00:00.000Z';
const until = '2026-12-17T12:00:00.000Z';
const member = { id, customerId, name: 'Test member', occurredAt: until };
const value = { businessId, since, until, total: 1, canMessage: true, members: [member] };
describe('member enrollment attention contract', () => {
  it('keeps only authorized view fields', () => {
    expect(parseMemberEnrollmentAttention({ ...value, members: [{ ...member, phone: 'private' }] }, businessId)).toEqual(value);
  });
  it('rejects mismatched active business', () => {
    expect(parseMemberEnrollmentAttention(value, id)).toBeNull();
  });
  it('preserves a genuine zero', () => {
    expect(parseMemberEnrollmentAttention({ ...value, total: 0, members: [] }, businessId)?.total).toBe(0);
  });
  it.each([null, {}, { ...value, total: -1 }, { ...value, canMessage: 'yes' }, { ...value, since: until },
    { ...value, members: [{ ...member, occurredAt: '2026-12-15T00:00:00Z' }] },
    { ...value, total: 2, members: [member, { ...member, id: businessId }] }])('rejects malformed or duplicate events', (input) => {
    expect(parseMemberEnrollmentAttention(input, businessId)).toBeNull();
  });
});
