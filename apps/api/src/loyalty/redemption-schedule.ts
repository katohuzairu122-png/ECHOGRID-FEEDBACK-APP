import type { RedemptionAvailability, RedemptionSchedule } from '@echo-grid-feedback/shared-types';
import { z } from 'zod';

const DAY = 86_400_000;
const date = z.string().regex(/^20\d{2}-\d{2}-\d{2}$/).refine((v) => {
  const epoch = Date.parse(v);
  return Number.isFinite(epoch) && new Date(epoch).toISOString().slice(0, 10) === v;
});
const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const window = z.strictObject({
  opens: time,
  closes: time,
  allDay: z.boolean().optional(),
  startsOn: date.optional(),
  endsOn: date.optional(),
  recurrence: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('daily') }),
    z.strictObject({ kind: z.literal('weekly'), weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7) }),
    z.strictObject({ kind: z.literal('monthly'), day: z.number().int().min(-31).max(31).refine((v) => v !== 0) }),
  ]),
}).superRefine((v, ctx) => {
  if (!v.allDay && v.opens === v.closes) ctx.addIssue({ code: 'custom', path: ['closes'], message: 'Opening and closing times must differ' });
  if (v.startsOn && v.endsOn && v.startsOn > v.endsOn) ctx.addIssue({ code: 'custom', path: ['endsOn'], message: 'Date range must be in order' });
});

export const redemptionScheduleSchema = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('anytime') }),
  z.strictObject({
    mode: z.literal('scheduled'),
    timeZone: z.string().max(100).refine((v) => {
      if (!/^[A-Za-z][A-Za-z0-9_+/-]*$/.test(v)) return false;
      try { new Intl.DateTimeFormat('en', { timeZone: v }); return true; } catch { return false; }
    }),
    windows: z.array(window).min(1).max(12),
  }),
]);
const mins = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
function localMs(format: Intl.DateTimeFormat, epoch: number): number {
  const parts = Object.fromEntries(format.formatToParts(epoch).map((p) => [p.type, Number(p.value)]));
  return Date.UTC(parts.year!, parts.month! - 1, parts.day!, parts.hour!, parts.minute!, parts.second!);
}

/** Windows use local dates, inclusive opening, exclusive closing. Overnight closes next local day.
 * A nonexistent DST endpoint skips that occurrence; repeated endpoints choose the earlier opening
 * and later closing, so one scheduled period does not unexpectedly close during a repeated hour. */
export function evaluateRedemptionSchedule(schedule: RedemptionSchedule, now: Date): RedemptionAvailability {
  if (schedule.mode === 'anytime') return { mode: 'anytime', open: true };
  const format = new Intl.DateTimeFormat('en', {
    timeZone: schedule.timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  const current = now.getTime();
  const today = Math.floor(localMs(format, current) / DAY) * DAY;
  let active: { opens: number; closes: number } | undefined;
  let next: { opens: number; closes: number } | undefined;
  const offsets = new Map<number, number[]>();
  const matches = (wall: number) => {
    const day = Math.floor(wall / DAY) * DAY;
    let values = offsets.get(day);
    if (!values) {
      values = [...new Set([-DAY, 0, DAY].map((d) => localMs(format, day + d) - (day + d)))];
      offsets.set(day, values);
    }
    return values.map((offset) => wall - offset).filter((instant) => localMs(format, instant) === wall);
  };
  for (const w of schedule.windows) {
    const from = w.startsOn ? Date.parse(w.startsOn) : today - DAY;
    const through = w.endsOn ? Date.parse(w.endsOn) : Infinity;
    const start = Math.max(today - DAY, from);
    for (let day = start; day <= Math.min(through, start + DAY * 370); day += DAY) {
      const d = new Date(day);
      if (w.recurrence.kind === 'weekly' && !w.recurrence.weekdays.includes(d.getUTCDay())) continue;
      if (w.recurrence.kind === 'monthly') {
        const n = w.recurrence.day;
        const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
        if (d.getUTCDate() !== (n > 0 ? n : last + n + 1)) continue;
      }
      const openingTime = w.allDay ? day : day + mins(w.opens) * 60_000;
      const closingTime = w.allDay ? day + DAY : day + mins(w.closes) * 60_000 + (w.closes < w.opens ? DAY : 0);
      const opens = Math.min(...matches(openingTime));
      const closes = Math.max(...matches(closingTime));
      if (!Number.isFinite(opens) || !Number.isFinite(closes) || closes <= opens || closes <= current) continue;
      if (opens <= current) {
        if (!active || closes > active.closes) active = { opens, closes };
        continue;
      }
      if (!next || opens < next.opens || (opens === next.opens && closes > next.closes)) next = { opens, closes };
      break;
    }
  }
  const selected = active ?? next;
  return {
    mode: 'scheduled', open: !!active, timeZone: schedule.timeZone,
    window: selected ? { opensAt: new Date(selected.opens).toISOString(), closesAt: new Date(selected.closes).toISOString() } : null,
  };
}

