import { describe, expect, it } from 'vitest';
import { campaignActions, localDateTimeToIso } from './communications';

describe('campaignActions', () => {
  it('offers schedule and cancel for a draft only', () => { expect(campaignActions('draft')).toEqual(['schedule', 'cancel']); });
  it('offers a synthetic run and cancel while scheduled or sending', () => {
    expect(campaignActions('scheduled')).toEqual(['dispatch_synthetic', 'cancel']);
    expect(campaignActions('sending')).toEqual(['dispatch_synthetic', 'cancel']);
  });
  it('offers nothing once finished', () => { expect(campaignActions('completed')).toEqual([]); expect(campaignActions('cancelled')).toEqual([]); });
});

describe('localDateTimeToIso', () => {
  it('TZ-02: follows the business-local daylight saving offset (New York is UTC-4 in July and UTC-5 in December)', () => {
    expect(localDateTimeToIso('2026-07-01T09:00', 'America/New_York')).toBe('2026-07-01T13:00:00.000Z');
    expect(localDateTimeToIso('2026-12-10T09:00', 'America/New_York')).toBe('2026-12-10T14:00:00.000Z');
  });
  it('converts the business wall clock to UTC', () => {
    expect(localDateTimeToIso('2026-12-10T09:00', 'Asia/Kuwait')).toBe('2026-12-10T06:00:00.000Z');
    expect(localDateTimeToIso('2026-12-10T09:00', 'UTC')).toBe('2026-12-10T09:00:00.000Z');
    expect(localDateTimeToIso('2026-07-01T09:00', 'America/New_York')).toBe('2026-07-01T13:00:00.000Z');
  });
  it('rejects a malformed value', () => { expect(localDateTimeToIso('tomorrow', 'UTC')).toBeNull(); expect(localDateTimeToIso('', 'UTC')).toBeNull(); });
  it('rejects a local time that does not exist (spring-forward gap)', () => { expect(localDateTimeToIso('2026-03-08T02:30', 'America/New_York')).toBeNull(); });
});
