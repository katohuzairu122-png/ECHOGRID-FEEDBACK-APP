import { describe, expect, it } from 'vitest';
import { parseRecentRegistrations } from './recent-registrations';

const since = '2026-12-16T12:00:00.000Z';
const until = '2026-12-17T12:00:00.000Z';
const row = { id: 'a0000000-0000-0000-0000-000000000001', name: 'Test business', createdAt: until };
const data = { since, until, total: 1, businesses: [row] };

describe('recent registration attention contract', () => {
  it('strips unrecognized data and preserves one committed registration', () => {
    expect(parseRecentRegistrations({ ...data, businesses: [{ ...row, email: 'private@example.test' }] })).toEqual(data);
  });
  it('preserves a genuine empty window', () => {
    expect(parseRecentRegistrations({ since, until, total: 0, businesses: [] })).not.toBeNull();
  });
  it.each([null, {}, { ...data, total: 0 }, { ...data, total: -1 }, { ...data, since: until },
    { ...data, businesses: [{ ...row, createdAt: '2026-12-15T00:00:00Z' }] },
    { ...data, businesses: [{ ...row, id: '../bad' }] },
    { ...data, total: 2, businesses: [row, row] },
  ])('rejects malformed or duplicate data', (input) => {
    expect(parseRecentRegistrations(input)).toBeNull();
  });
});
