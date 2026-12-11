import { describe, expect, it } from 'vitest';
import { appealView, parseBusinessNotice, parseBusinessNotices } from './business-notices-view';

const base = {
  id: '3f2b8c1e-5d4a-4b7e-9c10-1a2b3c4d5e6f', kind: 'post_removal', reasonCode: 'spam_or_duplicate', effectCode: 'post_removed', automatedChecksContributed: false,
  postHandle: 'AbCdEfGhIjKlMnOpQrStUv', createdAt: '2026-01-01T10:00:00.000Z', appealDeadlineAt: '2026-01-31T10:00:00.000Z', appealed: false, appealOutcome: null,
};
const at = (iso: string) => Date.parse(iso);

describe('business notices view', () => {
  it('accepts only the documented shape; one bad row makes the list unavailable', () => {
    expect(parseBusinessNotice(base)).toMatchObject({ id: base.id, effectCode: 'post_removed' });
    for (const bad of [null, {}, { ...base, id: 'x' }, { ...base, kind: 'other' }, { ...base, effectCode: 'nope' }, { ...base, appealed: 'yes' }, { ...base, appealOutcome: 'maybe' }, { ...base, createdAt: 'never' }]) {
      expect(parseBusinessNotice(bad), JSON.stringify(bad)).toBeNull();
    }
    expect(parseBusinessNotices([base])).toMatchObject({ state: 'ready' });
    expect(parseBusinessNotices([base, { ...base, kind: 'x' }])).toEqual({ state: 'unavailable' });
    expect(parseBusinessNotices({})).toEqual({ state: 'unavailable' });
  });
  it('chooses the appeal message from what the server returned', () => {
    const n = parseBusinessNotice(base)!;
    expect(appealView(n, at('2026-01-10T00:00:00Z'))).toBe('available');
    expect(appealView(n, at('2026-02-01T00:00:00Z'))).toBe('expired');
    expect(appealView({ ...n, appealed: true }, at('2026-01-10T00:00:00Z'))).toBe('pending');
    expect(appealView({ ...n, appealed: true, appealOutcome: 'upheld' }, at('2026-02-10T00:00:00Z'))).toBe('decided');
    expect(appealView({ ...n, appealDeadlineAt: null }, at('2026-01-10T00:00:00Z'))).toBe('none');
  });
});
