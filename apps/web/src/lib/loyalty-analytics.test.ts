import { describe, expect, it } from 'vitest';
import { localDayOf, resolvePeriod } from './loyalty-analytics';

const now = new Date('2026-12-03T23:30:00Z');
describe('resolvePeriod (local days in the business time zone)', () => {
  it('defaults to the last 30 local days including today', () => {
    expect(resolvePeriod(undefined, undefined, now, 'UTC')).toEqual({ fromDay: '2026-11-04', toDay: '2026-12-03' });
  });
  it('uses the business-local day: 23:30 UTC is already the next day in Kuwait', () => {
    expect(localDayOf(now, 'Asia/Kuwait')).toBe('2026-12-04');
    expect(resolvePeriod(undefined, undefined, now, 'Asia/Kuwait')).toEqual({ fromDay: '2026-11-05', toDay: '2026-12-04' });
    expect(localDayOf(now, 'America/Los_Angeles')).toBe('2026-12-03');
  });
  it('passes through a valid inclusive range unchanged', () => {
    expect(resolvePeriod('2026-11-01', '2026-11-30', now, 'Asia/Kuwait')).toEqual({ fromDay: '2026-11-01', toDay: '2026-11-30' });
  });
  it('falls back to the default for invalid, reversed or over-long input', () => {
    for (const [a, b] of [['x', 'y'], ['2026-11-30', '2026-11-01'], ['2024-01-01', '2026-11-30'], ['2026-13-01', '2026-13-02'], ['2026-02-30', '2026-03-01']] as const) {
      expect(resolvePeriod(a, b, now, 'UTC').toDay).toBe('2026-12-03');
    }
  });
  it('falls back to UTC for an unknown time zone', () => {
    expect(localDayOf(now, 'Not/AZone')).toBe('2026-12-03');
  });
});
