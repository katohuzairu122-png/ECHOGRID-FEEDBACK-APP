import { describe, expect, it } from 'vitest';
import { resolvePeriod } from './loyalty-analytics';

const now = new Date('2026-12-03T10:00:00Z');
describe('resolvePeriod', () => {
  it('defaults to the last 30 days including today', () => {
    const p = resolvePeriod(undefined, undefined, now);
    expect(p.toDay).toBe('2026-12-03');
    expect(p.fromDay).toBe('2026-11-04');
    expect(p.to.toISOString()).toBe('2026-12-04T00:00:00.000Z');
  });
  it('treats the end day as inclusive', () => {
    const p = resolvePeriod('2026-11-01', '2026-11-30', now);
    expect(p.from.toISOString()).toBe('2026-11-01T00:00:00.000Z');
    expect(p.to.toISOString()).toBe('2026-12-01T00:00:00.000Z');
  });
  it('falls back to the default for invalid, reversed or over-long input', () => {
    for (const [a, b] of [['x', 'y'], ['2026-11-30', '2026-11-01'], ['2024-01-01', '2026-11-30'], ['2026-13-01', '2026-13-02']] as const) {
      expect(resolvePeriod(a, b, now).toDay).toBe('2026-12-03');
    }
  });
});
