import { and, eq, inArray, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db, Transaction } from '../db/client';
import { loyaltyPrograms, loyaltyRedemptionSchedules } from '../db/schema';
import { AppError } from '../lib/errors';
import { createRepositories } from '../repositories';
import { evaluateRedemptionSchedule, redemptionScheduleSchema } from './redemption-schedule';
import type { RedemptionSchedule, RedemptionScheduleScope, RedemptionScheduleSource } from '@echo-grid-feedback/shared-types';

export const ANYTIME = { mode: 'anytime', open: true } as const;
export const redemptionScopeSchema = z.strictObject({ rewardId: z.uuid().optional(), branchId: z.uuid().optional() });
const persistedScope = redemptionScopeSchema.refine((v) => !!(v.rewardId || v.branchId));
const storedScheduleSchema = z.strictObject({ schedule: redemptionScheduleSchema, updatedAt: z.iso.datetime() });
const bundleSchema = z.strictObject({
  version: z.literal(1),
  default: storedScheduleSchema.optional(),
  overrides: z.array(storedScheduleSchema.extend({ scope: persistedScope })).max(50),
});
type StoredSchedule = z.infer<typeof storedScheduleSchema>;
type Bundle = z.infer<typeof bundleSchema>;
const emptyBundle = (): Bundle => ({ version: 1, overrides: [] });
const ownershipError = () => new AppError('Programme or schedule scope not found.', 404, 'LOYALTY_PROGRAMME_NOT_FOUND');
export function redemptionSchedulingEnabled(env: { LOYALTY_REDEMPTION_SCHEDULE_ENABLED?: string | undefined }) {
  return env.LOYALTY_REDEMPTION_SCHEDULE_ENABLED === 'true';
}

async function databaseTime(db: Db) {
  // clock_timestamp(), not now(): re-read after waiting on blocking locks.
  const result = await db.execute<{ actual_now: Date | string }>(sql`select clock_timestamp() AS actual_now`);
  return new Date(result.rows[0]!.actual_now);
}

async function assertScopeOwnership(db: Db, businessId: string, scope: RedemptionScheduleScope) {
  const repos = createRepositories(db);
  const branch = scope.branchId ? await repos.branches.findById(scope.branchId, businessId) : undefined;
  if (scope.branchId && !branch) throw ownershipError();
  if (scope.rewardId) {
    const reward = await repos.loyaltyRewards.findById(scope.rewardId, businessId);
    if (!reward || (branch && reward.branchId && reward.branchId !== branch.id)) throw ownershipError();
  }
}

async function readBundle(db: Db, businessId: string, programId: string): Promise<Bundle> {
  const [row] = await db.select().from(loyaltyRedemptionSchedules).where(and(
    eq(loyaltyRedemptionSchedules.programId, programId), eq(loyaltyRedemptionSchedules.businessId, businessId),
  )).limit(1);
  if (!row) return emptyBundle();
  return decodeBundle(row);
}

function decodeBundle(row: { configuration: unknown; updatedAt: Date }): Bundle {
  const envelope = bundleSchema.safeParse(row.configuration);
  if (envelope.success) return envelope.data;
  const legacy = redemptionScheduleSchema.safeParse(row.configuration);
  if (legacy.success) return { ...emptyBundle(), default: { schedule: legacy.data, updatedAt: row.updatedAt.toISOString() } };
  throw new AppError('Redemption schedule is unavailable.', 503, 'REDEMPTION_SCHEDULE_UNAVAILABLE');
}

/** One scoped configuration read and one timestamp for a wallet or cashier projection. */
export async function prepareRedemptionAvailability(db: Db, businessId: string, knownProgrammeIds: string[] = []) {
  const rows = await db.select({
    programId: loyaltyPrograms.id, status: loyaltyPrograms.status,
    configuration: loyaltyRedemptionSchedules.configuration, updatedAt: loyaltyRedemptionSchedules.updatedAt,
  }).from(loyaltyPrograms)
    .leftJoin(loyaltyRedemptionSchedules, and(
      eq(loyaltyRedemptionSchedules.programId, loyaltyPrograms.id), eq(loyaltyRedemptionSchedules.businessId, businessId),
    )).where(and(eq(loyaltyPrograms.businessId, businessId),
      knownProgrammeIds.length ? or(eq(loyaltyPrograms.status, 'active'), inArray(loyaltyPrograms.id, knownProgrammeIds))
        : eq(loyaltyPrograms.status, 'active'),
    ));
  const activeId = rows.find((r) => r.status === 'active')?.programId;
  const bundles = new Map(rows.filter((r) => r.updatedAt).map((r) =>
    [r.programId, decodeBundle({ configuration: r.configuration, updatedAt: r.updatedAt! })]));
  if (!bundles.size) return (_scope: RedemptionScheduleScope = {}, _programId?: string) => ANYTIME;
  const now = await databaseTime(db);
  return (scope: RedemptionScheduleScope = {}, programId = activeId) => {
    const bundle = programId ? bundles.get(programId) : undefined;
    const schedule = bundle ? resolveRedemptionScope(bundle, scope).stored?.schedule : undefined;
    return schedule ? evaluateRedemptionSchedule(schedule, now) : ANYTIME;
  };
}

function exactScope(a: RedemptionScheduleScope, b: RedemptionScheduleScope) {
  return a.rewardId === b.rewardId && a.branchId === b.branchId;
}

export function resolveRedemptionScope(bundle: Pick<Bundle, 'default' | 'overrides'>, scope: RedemptionScheduleScope): { source: RedemptionScheduleSource; stored?: StoredSchedule | undefined } {
  const candidates: [RedemptionScheduleSource, RedemptionScheduleScope][] = [];
  if (scope.rewardId && scope.branchId) candidates.push(['rewardBranch', scope]);
  if (scope.rewardId) candidates.push(['reward', { rewardId: scope.rewardId }]);
  if (scope.branchId) candidates.push(['branch', { branchId: scope.branchId }]);
  for (const [source, key] of candidates) {
    const row = bundle.overrides.find((entry) => exactScope(entry.scope, key));
    if (row) return { source, stored: row };
  }
  return bundle.default ? { source: 'programme', stored: bundle.default } : { source: 'anytime' };
}

async function programmeAt(db: Db, businessId: string, programId?: string, lock?: 'share' | 'update') {
  const get = db.select({ id: loyaltyPrograms.id }).from(loyaltyPrograms).where(and(
    eq(loyaltyPrograms.businessId, businessId),
    programId ? eq(loyaltyPrograms.id, programId) : eq(loyaltyPrograms.status, 'active'),
  )).limit(1);
  const [programme] = await (lock ? get.for(lock) : get);
  return programme;
}

function scopeView(bundle: Bundle, scope: RedemptionScheduleScope, now: Date) {
  const resolved = resolveRedemptionScope(bundle, scope);
  const schedule: RedemptionSchedule = resolved.stored?.schedule ?? { mode: 'anytime' };
  const overridden = bundle.overrides.some((entry) => exactScope(entry.scope, scope));
  return { schedule, availability: evaluateRedemptionSchedule(schedule, now), source: resolved.source, overridden };
}

export async function programmeRedemptionSchedule(db: Db, businessId: string, programId: string, scope: RedemptionScheduleScope = {}) {
  if (!await programmeAt(db, businessId, programId)) throw ownershipError();
  await assertScopeOwnership(db, businessId, scope);
  return scopeView(await readBundle(db, businessId, programId), scope, await databaseTime(db));
}

export async function saveProgrammeRedemptionSchedule(
  tx: Transaction, businessId: string, programId: string, schedule: RedemptionSchedule | null, scope: RedemptionScheduleScope = {},
) {
  if (!await programmeAt(tx, businessId, programId, 'update')) throw ownershipError();
  await assertScopeOwnership(tx, businessId, scope);
  const bundle = await readBundle(tx, businessId, programId);
  const now = await databaseTime(tx);
  const stored = schedule ? { schedule, updatedAt: now.toISOString() } : undefined;
  if (scope.rewardId || scope.branchId) {
    bundle.overrides = bundle.overrides.filter((row) => !exactScope(row.scope, scope));
    if (stored) {
      if (bundle.overrides.length >= 50) throw new AppError('Schedule override limit reached.', 422, 'REDEMPTION_SCHEDULE_LIMIT');
      bundle.overrides.push({ ...stored, scope });
    }
  } else {
    bundle.default = stored;
  }
  await tx.insert(loyaltyRedemptionSchedules).values({ businessId, programId, configuration: bundle, updatedAt: now })
    .onConflictDoUpdate({ target: loyaltyRedemptionSchedules.programId, set: { configuration: bundle, updatedAt: now } });
  return scopeView(bundle, scope, now);
}

export async function readActiveRedemptionAvailability(db: Db, businessId: string, scope: RedemptionScheduleScope = {}) {
  const programme = await programmeAt(db, businessId);
  if (!programme) return ANYTIME;
  return programmeAvailability(db, businessId, programme.id, scope);
}

export async function programmeAvailability(db: Db, businessId: string, programId: string, scope: RedemptionScheduleScope = {}) {
  const { stored } = resolveRedemptionScope(await readBundle(db, businessId, programId), scope);
  return stored ? evaluateRedemptionSchedule(stored.schedule, await databaseTime(db)) : ANYTIME;
}

/** A write takes the programme SHARE lock before reading schedule data, so changes and redemptions have an explicit order. */
export async function assertRedemptionWindow(tx: Transaction, input: RedemptionScheduleScope & {
  businessId: string; programId?: string | undefined; previouslyIssuedAt?: Date | undefined;
}) {
  // Match the existing programme lifecycle lock, including the no-active-row case.
  // Concurrent redemptions share it; an activation or programme switch takes it exclusively.
  await tx.execute(sql`select pg_advisory_xact_lock_shared(hashtextextended(${'loyalty-programme:' + input.businessId}, 0))`);
  const programme = await programmeAt(tx, input.businessId, input.programId, 'share');
  if (!programme) return databaseTime(tx);
  const { stored } = resolveRedemptionScope(await readBundle(tx, input.businessId, programme.id), input);
  const now = await databaseTime(tx);
  // A code for which points/qualification were already committed before this policy revision is honored.
  if (!stored || stored.schedule.mode === 'anytime' || (input.previouslyIssuedAt && input.previouslyIssuedAt < new Date(stored.updatedAt))) return now;
  const availability = evaluateRedemptionSchedule(stored.schedule, now);
  if (!availability.open) {
    const when = availability.window?.opensAt;
    throw new AppError(when ? 'Redemption is closed. Next window: ' + when : 'Redemption is closed with no upcoming window.',
      422, 'REDEMPTION_WINDOW_CLOSED', availability);
  }
  return now;
}
