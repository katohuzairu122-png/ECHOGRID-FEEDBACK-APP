/**
 * CCP-FINAL-06: business-local day windows. PURE: no clock, environment, I/O or randomness (time-zone rules come from the platform's IANA data via Intl).
 *
 * A reporting day is a LOCAL calendar day in the business's (or branch's) IANA time zone, not a UTC day. `resolveLocalDayRange` turns an inclusive local date range
 * into the half-open UTC interval [start, end) that contains exactly those local days, correct across daylight-saving changes (a 23- or 25-hour day is simply the
 * interval between two local midnights). Anything invalid throws `DayWindowError`; nothing is guessed or defaulted.
 */
export class DayWindowError extends Error {}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface LocalDay { readonly y: number; readonly m: number; readonly d: number }

export function parseLocalDate(text: string): LocalDay {
  const m = DATE.exec(text);
  if (!m) throw new DayWindowError('A local date is YYYY-MM-DD.');
  const day = { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
  const probe = new Date(Date.UTC(day.y, day.m - 1, day.d));
  if (probe.getUTCFullYear() !== day.y || probe.getUTCMonth() !== day.m - 1 || probe.getUTCDate() !== day.d) throw new DayWindowError('That calendar date does not exist.');
  return day;
}

export function isValidTimeZone(tz: string): boolean {
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return tz.length > 0; } catch { return false; }
}

/** Offset of `tz` from UTC in milliseconds at the instant `utcMs` (positive east of UTC). */
function offsetAt(tz: string, utcMs: number): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(utcMs));
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/** The UTC instant of 00:00 local time on the given local day. If that wall time does not exist (a DST gap at midnight), the first instant after the gap. */
export function localMidnightUtc(tz: string, day: LocalDay): Date {
  if (!isValidTimeZone(tz)) throw new DayWindowError('Unknown time zone.');
  const wall = Date.UTC(day.y, day.m - 1, day.d);
  // Candidates from the offsets in force a day before and a day after: valid ones really read 00:00 local. Two valid (a fall-back overlap) -> the first; none (a gap) -> the
  // instant the gap ends, which is the later candidate.
  const a = wall - offsetAt(tz, wall - 86_400_000);
  const b = wall - offsetAt(tz, wall + 86_400_000);
  const valid = [a, b].filter((c) => offsetAt(tz, c) === wall - c);
  return new Date(valid.length > 0 ? Math.min(...valid) : Math.max(a, b));
}

export function addDays(day: LocalDay, n: number): LocalDay {
  const t = new Date(Date.UTC(day.y, day.m - 1, day.d + n));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

export interface DayRange { readonly start: Date; readonly end: Date; readonly days: number; readonly timezone: string }

/** Inclusive local range [fromDate, toDate] -> half-open UTC interval. At most `maxDays` local days. */
export function resolveLocalDayRange(tz: string, fromDate: string, toDate: string, maxDays = 366): DayRange {
  const from = parseLocalDate(fromDate);
  const to = parseLocalDate(toDate);
  const days = Math.round((Date.UTC(to.y, to.m - 1, to.d) - Date.UTC(from.y, from.m - 1, from.d)) / 86_400_000) + 1;
  if (days < 1) throw new DayWindowError('The end date is before the start date.');
  if (days > maxDays) throw new DayWindowError(`The range is at most ${maxDays} days.`);
  return { start: localMidnightUtc(tz, from), end: localMidnightUtc(tz, addDays(to, 1)), days, timezone: tz };
}
