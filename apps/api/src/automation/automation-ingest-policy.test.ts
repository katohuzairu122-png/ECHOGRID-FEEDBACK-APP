import { describe, expect, it } from 'vitest';
import { INGEST_DEFAULTS, ingestBackoffMs, isAfterCursor, isStalled, summariseIngestError } from './automation-ingest-policy';

describe('CCP-FINAL-01 ingest policy', () => {
  it('backs off exponentially from one minute and caps at one hour', () => {
    expect([0, 1, 2, 3, 4].map(ingestBackoffMs)).toEqual([0, 60_000, 120_000, 240_000, 480_000]);
    expect(ingestBackoffMs(50)).toBe(3_600_000);
    expect(ingestBackoffMs(-1)).toBe(0);
    expect(ingestBackoffMs(1.5)).toBe(0);
  });
  it('reports stalled only after repeated failures', () => {
    expect(isStalled(INGEST_DEFAULTS.stalledAfterFailures - 1)).toBe(false);
    expect(isStalled(INGEST_DEFAULTS.stalledAfterFailures)).toBe(true);
  });
  it('summarises errors to one bounded line', () => {
    const s = summariseIngestError(new Error('line1\n  line2\n' + 'x'.repeat(1000)));
    expect(s.length).toBeLessThanOrEqual(300);
    expect(s).not.toContain('\n');
  });
  it('orders strictly by (created_at, id)', () => {
    const t = new Date('2026-01-01T00:00:00Z');
    const c = { createdAt: t, id: 'b' };
    expect(isAfterCursor(null, { createdAt: t, id: 'a' })).toBe(true);
    expect(isAfterCursor(c, { createdAt: t, id: 'b' })).toBe(false);
    expect(isAfterCursor(c, { createdAt: t, id: 'a' })).toBe(false);
    expect(isAfterCursor(c, { createdAt: t, id: 'c' })).toBe(true);
    expect(isAfterCursor(c, { createdAt: new Date(t.getTime() + 1), id: 'a' })).toBe(true);
    expect(isAfterCursor(c, { createdAt: new Date(t.getTime() - 1), id: 'z' })).toBe(false);
  });
});
