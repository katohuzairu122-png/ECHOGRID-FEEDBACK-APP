import { describe, expect, it } from 'vitest';
import { evaluateRedemptionSchedule, redemptionScheduleSchema } from './redemption-schedule';

const check = (w: unknown, now: string, timeZone = 'UTC') => evaluateRedemptionSchedule(
  redemptionScheduleSchema.parse({ mode: 'scheduled', timeZone, windows: [w] }), new Date(now),
);
const friday = { recurrence: { kind: 'weekly', weekdays: [5, 6] }, opens: '16:00', closes: '22:00' };

describe('programme redemption calendar', () => {
  it('preserves anytime', () => expect(evaluateRedemptionSchedule({ mode: 'anytime' }, new Date())).toEqual({ mode: 'anytime', open: true }));
  it('shows the next Friday window, opens inclusively and closes exclusively in the business zone', () => {
    expect(check(friday, '2026-12-10T14:00Z', 'Asia/Kuwait')).toMatchObject({ open: false, window: { opensAt: '2026-12-11T13:00:00.000Z', closesAt: '2026-12-11T19:00:00.000Z' } });
    expect(check(friday, '2026-12-11T13:00Z', 'Asia/Kuwait')).toMatchObject({ open: true });
    expect(check(friday, '2026-12-11T19:00Z', 'Asia/Kuwait')).toMatchObject({ open: false, window: { opensAt: '2026-12-12T13:00:00.000Z' } });
  });
  it('lets the last scheduled date close overnight, not all day on the next date', () => {
    const event = { recurrence: { kind: 'daily' }, opens: '22:00', closes: '02:00', startsOn: '2026-12-11', endsOn: '2026-12-11' };
    expect(check(event, '2026-12-12T01:00Z')).toMatchObject({ open: true, window: { closesAt: '2026-12-12T02:00:00.000Z' } });
    expect(check(event, '2026-12-12T02:00Z')).toMatchObject({ open: false, window: null });
  });
  it('handles leap-day, negative month dates and skipped ordinal dates', () => {
    expect(check({ opens: '10:00', closes: '18:00', recurrence: { kind: 'monthly', day: -1 } }, '2028-02-20T00:00Z'))
      .toMatchObject({ open: false, window: { opensAt: '2028-02-29T10:00:00.000Z' } });
    expect(check({ opens: '10:00', closes: '18:00', recurrence: { kind: 'monthly', day: 31 } }, '2027-02-01T00:00Z'))
      .toMatchObject({ open: false, window: { opensAt: '2027-03-31T10:00:00.000Z' } });
  });
  it('skips a nonexistent endpoint and spans the repeated fall-back hour', () => {
    const recurrence = { kind: 'daily' };
    expect(check({ opens: '02:15', closes: '04:00', recurrence }, '2026-03-08T06:00Z', 'America/New_York'))
      .toMatchObject({ open: false, window: { opensAt: '2026-03-09T06:15:00.000Z' } });
    expect(check({ opens: '01:10', closes: '01:45', recurrence }, '2026-11-01T06:35Z', 'America/New_York'))
      .toMatchObject({ open: true, window: { opensAt: '2026-11-01T05:10:00.000Z', closesAt: '2026-11-01T06:45:00.000Z' } });
  });
  it('allows a full scheduled day, including the entire repeated-hour day', () => {
    const sunday = { recurrence: { kind: 'weekly', weekdays: [0] }, opens: '00:00', closes: '00:00', allDay: true };
    expect(check(sunday, '2026-11-01T06:35Z', 'America/New_York'))
      .toMatchObject({ open: true, window: { opensAt: '2026-11-01T04:00:00.000Z', closesAt: '2026-11-02T05:00:00.000Z' } });
  });
  it('rejects unknown zones, impossible dates, inverted ranges and ambiguous all-day windows', () => {
    const parse = (w: unknown, zone = 'UTC') => redemptionScheduleSchema.safeParse({ mode: 'scheduled', timeZone: zone, windows: [w] }).success;
    expect(parse(friday, '+04:00')).toBe(false);
    expect(parse({ ...friday, startsOn: '2027-02-29' })).toBe(false);
    expect(parse({ ...friday, startsOn: '2027-01-02', endsOn: '2027-01-01' })).toBe(false);
    expect(parse({ ...friday, closes: friday.opens })).toBe(false);
  });
});
