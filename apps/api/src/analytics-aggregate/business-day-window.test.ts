import { describe, expect, it } from 'vitest';
import { DayWindowError, resolveLocalDayRange, localMidnightUtc, parseLocalDate, isValidTimeZone } from './business-day-window';

const iso = (d: Date) => d.toISOString();

describe('CCP-FINAL-06 business-local day windows', () => {
  it('UTC is the identity', () => {
    const r = resolveLocalDayRange('UTC', '2026-12-01', '2026-12-03');
    expect([iso(r.start), iso(r.end), r.days]).toEqual(['2026-12-01T00:00:00.000Z', '2026-12-04T00:00:00.000Z', 3]);
  });
  it('Kuwait (UTC+3, no DST): local midnight is 21:00Z the previous day', () => {
    const r = resolveLocalDayRange('Asia/Kuwait', '2026-12-03', '2026-12-03');
    expect([iso(r.start), iso(r.end)]).toEqual(['2026-12-02T21:00:00.000Z', '2026-12-03T21:00:00.000Z']);
  });
  it('a purchase at 23:30 UTC belongs to the NEXT local day in Kuwait and the SAME day in UTC', () => {
    const t = Date.parse('2026-12-03T23:30:00Z');
    const kuwaitDay3 = resolveLocalDayRange('Asia/Kuwait', '2026-12-03', '2026-12-03');
    const kuwaitDay4 = resolveLocalDayRange('Asia/Kuwait', '2026-12-04', '2026-12-04');
    expect(t >= kuwaitDay3.start.getTime() && t < kuwaitDay3.end.getTime()).toBe(false);
    expect(t >= kuwaitDay4.start.getTime() && t < kuwaitDay4.end.getTime()).toBe(true);
  });
  it('boundaries are half-open: the last millisecond of a local day is in, local midnight is out', () => {
    const r = resolveLocalDayRange('Asia/Kuwait', '2026-12-03', '2026-12-03');
    expect(r.end.getTime() - 1).toBeLessThan(r.end.getTime());
    expect(iso(new Date(r.end.getTime() - 1))).toBe('2026-12-03T20:59:59.999Z');
  });
  it('daylight saving: a spring-forward day is 23 hours and a fall-back day is 25 hours (America/New_York)', () => {
    const spring = resolveLocalDayRange('America/New_York', '2026-03-08', '2026-03-08');
    const fall = resolveLocalDayRange('America/New_York', '2026-11-01', '2026-11-01');
    expect((spring.end.getTime() - spring.start.getTime()) / 3_600_000).toBe(23);
    expect((fall.end.getTime() - fall.start.getTime()) / 3_600_000).toBe(25);
    expect(iso(spring.start)).toBe('2026-03-08T05:00:00.000Z'); // EST
    expect(iso(spring.end)).toBe('2026-03-09T04:00:00.000Z'); // EDT
  });
  it('a midnight that does not exist (DST gap at 00:00, America/Sao_Paulo 2018-11-04) resolves to the first instant after the gap', () => {
    const m = localMidnightUtc('America/Sao_Paulo', parseLocalDate('2018-11-04'));
    expect(iso(m)).toBe('2018-11-04T03:00:00.000Z');
  });
  it('spans a month and year boundary and leap day', () => {
    expect(resolveLocalDayRange('UTC', '2026-12-31', '2027-01-01').days).toBe(2);
    expect(resolveLocalDayRange('UTC', '2028-02-28', '2028-03-01').days).toBe(3);
  });
  it('refuses bad input instead of guessing', () => {
    for (const [tz, a, b] of [['Nowhere/City', '2026-01-01', '2026-01-02'], ['UTC', '2026-02-30', '2026-03-01'], ['UTC', '2026-1-1', '2026-01-02'], ['UTC', '2026-01-02', '2026-01-01'], ['UTC', '2025-01-01', '2026-12-31']] as const) {
      expect(() => resolveLocalDayRange(tz, a, b), `${tz} ${a} ${b}`).toThrow(DayWindowError);
    }
    expect(isValidTimeZone('')).toBe(false);
    expect(isValidTimeZone('Asia/Kuwait')).toBe(true);
  });
});
