import { and, eq, sql } from 'drizzle-orm';
import type { Db, Transaction } from '../db/client';
import { loyaltyPrograms, loyaltyRedemptionSchedules } from '../db/schema';
import { AppError } from '../lib/errors';
import { evaluateRedemptionSchedule, redemptionScheduleSchema } from './redemption-schedule';
import type { RedemptionSchedule } from '@echo-grid-feedback/shared-types';

export const ANYTIME = { mode: 'anytime', open: true } as const;
export function redemptionSchedulingEnabled(env: { LOYALTY_REDEMPTION_SCHEDULE_ENABLED?: string | undefined }) {
  return env.LOYALTY_REDEMPTION_SCHEDULE_ENABLED === 'true';
}

async function databaseTime(db: Db) {
  // clock_timestamp(), not now(): re-read after waiting on blocking locks.
  const result = await db.execute<{ actual_now: Date | string }>(sql`select clock_timestamp() AS actual_now`);
  return new Date(result.rows[0]!.actual_now);
}

async function readConfiguration(db: Db, businessId: string, programId: string) {
  const [row] = await db.select().from(loyaltyRedemptionSchedules).where(and(
    eq(loyaltyRedemptionSchedules.programId, programId), eq(loyaltyRedemptionSchedules.businessId, businessId),
  )).limit(1);
  if (!row) return null;
  const parsed = redemptionScheduleSchema.safeParse(row.configuration);
  if (!parsed.success) throw new AppError('Redemption schedule is unavailable.', 503, 'REDEMPTION_SCHEDULE_UNAVAILABLE');
  return { schedule: parsed.data, updatedAt: row.updatedAt };
}

export async function programmeRedemptionSchedule(db: Db, businessId: string, programId: string) {
  const [programme] = await db.select({ id: loyaltyPrograms.id }).from(loyaltyPrograms).where(and(
    eq(loyaltyPrograms.id, programId), eq(loyaltyPrograms.businessId, businessId),
  )).limit(1);
  if (!programme) throw new AppError('Programme not found.', 404, 'LOYALTY_PROGRAMME_NOT_FOUND');
  const stored = await readConfiguration(db, businessId, programId);
  const schedule: RedemptionSchedule = stored?.schedule ?? { mode: 'anytime' };
  return { schedule, availability: evaluateRedemptionSchedule(schedule, await databaseTime(db)) };
}

export async function saveProgrammeRedemptionSchedule(tx: Transaction, businessId: string, programId: string, schedule: RedemptionSchedule) {
  const [programme] = await tx.select({ id: loyaltyPrograms.id }).from(loyaltyPrograms).where(and(
    eq(loyaltyPrograms.id, programId), eq(loyaltyPrograms.businessId, businessId),
  )).for('update').limit(1);
  if (!programme) throw new AppError('Programme not found.', 404, 'LOYALTY_PROGRAMME_NOT_FOUND');
  const now = await databaseTime(tx);
  await tx.insert(loyaltyRedemptionSchedules).values({ businessId, programId, configuration: schedule, updatedAt: now })
    .onConflictDoUpdate({ target: loyaltyRedemptionSchedules.programId, set: { configuration: schedule, updatedAt: now } });
  return { schedule, availability: evaluateRedemptionSchedule(schedule, now) };
}

export async function readActiveRedemptionAvailability(db: Db, businessId: string) {
  const [programme] = await db.select({ id: loyaltyPrograms.id }).from(loyaltyPrograms).where(and(
    eq(loyaltyPrograms.businessId, businessId), eq(loyaltyPrograms.status, 'active'),
  )).limit(1);
  if (!programme) return ANYTIME;
  const row = await readConfiguration(db, businessId, programme.id);
  return row ? evaluateRedemptionSchedule(row.schedule, await databaseTime(db)) : ANYTIME;
}

export async function programmeAvailability(db: Db, businessId: string, programId: string) {
  const row = await readConfiguration(db, businessId, programId);
  return row ? evaluateRedemptionSchedule(row.schedule, await databaseTime(db)) : ANYTIME;
}

/** A write takes the programme SHARE lock before reading schedule data, so changes and redemptions have an explicit order. */
export async function assertRedemptionWindow(tx: Transaction, input: {
  businessId: string; programId?: string | undefined; previouslyIssuedAt?: Date | undefined;
}) {
  // Match the existing programme lifecycle lock, including the no-active-row case.
  // Concurrent redemptions share it; an activation or programme switch takes it exclusively.
  await tx.execute(sql`select pg_advisory_xact_lock_shared(hashtextextended(${'loyalty-programme:' + input.businessId}, 0))`);
  const [programme] = await tx.select({ id: loyaltyPrograms.id }).from(loyaltyPrograms).where(and(
    eq(loyaltyPrograms.businessId, input.businessId),
    input.programId ? eq(loyaltyPrograms.id, input.programId) : eq(loyaltyPrograms.status, 'active'),
  )).for('share').limit(1);
  if (!programme) return databaseTime(tx);
  const row = await readConfiguration(tx, input.businessId, programme.id);
  // A code for which points/qualification were already committed before a settings edit is honored.
  const now = await databaseTime(tx);
  if (!row || row.schedule.mode === 'anytime' || (input.previouslyIssuedAt && input.previouslyIssuedAt < row.updatedAt)) return now;
  const availability = evaluateRedemptionSchedule(row.schedule, now);
  if (!availability.open) {
    const when = availability.window?.opensAt;
    throw new AppError(when ? 'Redemption is closed. Next window: ' + when : 'Redemption is closed with no upcoming window.',
      422, 'REDEMPTION_WINDOW_CLOSED', availability);
  }
  return now;
}
