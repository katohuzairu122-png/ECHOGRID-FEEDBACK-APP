import { and, count, eq, gte, lt } from 'drizzle-orm';
import type { Database } from '../db/client';
import { branches } from '../db/schema/branches';
import { businesses } from '../db/schema/businesses';
import { kioskCheckins } from '../db/schema/kiosk';
import { loyaltyPurchaseEvents } from '../db/schema/loyalty-purchase-events';
import { AppError } from '../lib/errors';
import { DayWindowError, isValidTimeZone, resolveLocalDayRange } from './business-day-window';
import type { PurchaseFact } from './loyalty-analytics';

export const MAX_PERIOD_DAYS = 366;
const DAY_MS = 86_400_000;

export type WindowQuery = { from: string; to: string } | { fromDate: string; toDate: string };
export interface ResolvedWindow { from: Date; to: Date; days: number | null; timezone: string }

/**
 * The reporting window. A local-day range uses the branch's time zone when the view is scoped to a branch, otherwise the business's default time zone, and becomes the exact
 * half-open UTC interval of those local days. An explicit UTC interval is kept as given (its time zone is UTC).
 */
export async function resolveWindow(db: Database, businessId: string, branchId: string | null | undefined, q: WindowQuery): Promise<ResolvedWindow> {
  if ('fromDate' in q) {
    const [biz] = await db.select({ tz: businesses.defaultTimezone }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
    let timezone = biz?.tz ?? 'UTC';
    if (branchId) {
      const [br] = await db.select({ tz: branches.timezone }).from(branches).where(and(eq(branches.id, branchId), eq(branches.businessId, businessId))).limit(1);
      if (!br) throw new AppError('Branch not found.', 404, 'NOT_FOUND');
      timezone = br.tz;
    }
    if (!isValidTimeZone(timezone)) throw new AppError('The configured time zone is not valid.', 422, 'TIMEZONE_INVALID');
    try { const r = resolveLocalDayRange(timezone, q.fromDate, q.toDate, MAX_PERIOD_DAYS); return { from: r.start, to: r.end, days: r.days, timezone }; }
    catch (err) { if (err instanceof DayWindowError) throw new AppError(err.message, 400, 'VALIDATION_ERROR'); throw err; }
  }
  const from = new Date(q.from); const to = new Date(q.to);
  if (!(from < to) || to.getTime() - from.getTime() > MAX_PERIOD_DAYS * DAY_MS) throw new AppError('The period must be positive and at most 366 days.', 400, 'VALIDATION_ERROR');
  return { from, to, days: null, timezone: 'UTC' };
}

/**
 * Purchase facts (all statuses, so refunded and reversed are reported apart) and the measured engagement count for [from, to), scoped to the business and optionally one
 * branch. Kiosk check-ins are recorded and counted; QR scans are not stored anywhere (a scan that becomes a purchase is already a purchase), so they are never counted here.
 */
export async function loadInputs(db: Database, businessId: string, branchId: string | null | undefined, from: Date, to: Date): Promise<{ facts: PurchaseFact[]; checkIns: number }> {
  const e = loyaltyPurchaseEvents;
  const rows = await db.select({ customerId: e.customerId, branchId: e.branchId, channel: e.channel, paymentStatus: e.paymentStatus, amount: e.qualifyingAmount })
    .from(e).where(and(eq(e.businessId, businessId), gte(e.occurredAt, from), lt(e.occurredAt, to), ...(branchId ? [eq(e.branchId, branchId)] : [])));
  const k = kioskCheckins;
  const [ci] = await db.select({ n: count() }).from(k).where(and(eq(k.businessId, businessId), gte(k.createdAt, from), lt(k.createdAt, to), ...(branchId ? [eq(k.branchId, branchId)] : [])));
  return {
    facts: rows.map((r) => ({ customerId: r.customerId, branchId: r.branchId, channel: r.channel, paymentStatus: r.paymentStatus as PurchaseFact['paymentStatus'], amount: String(r.amount) })),
    checkIns: Number(ci?.n ?? 0),
  };
}
