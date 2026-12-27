import { and, desc, eq, sql } from 'drizzle-orm';
import { assessTransition, familyOfProgramme, type LoyaltyFamily, type LoyaltyProgramType } from '@echo-grid-feedback/shared-types';
import type { Database } from '../../db/client';
import { loyaltyAccounts, loyaltyProgramEntitlements, loyaltyPrograms, loyaltyTransitionRuns } from '../../db/schema';
import { AppError } from '../../lib/errors';
import { LoyaltyProgramService } from '../programs/program.service';
import { assertOwner, type Executor } from './common';

type Run = typeof loyaltyTransitionRuns.$inferSelect;
const STALE_EXECUTING_MS = 5 * 60_000;

/**
 * D12-MASTER-R02B: the executing transition. preview (impact, no change) -> Owner approval -> atomic execution -> history. Execution reuses the existing
 * `LoyaltyProgramService.activate` (Owner-only, one transaction: the previous programme is paused with its progress frozen, balances, earned entitlements,
 * obligations and history are untouched, nothing is converted or cancelled). The run is claimed with a conditional UPDATE, so a double submit executes once;
 * a run stuck in `executing` can be reconciled. A refused approval or a failed execution leaves the previous programme active.
 */
export class LoyaltyTransitionService {
  private readonly programmes: LoyaltyProgramService;
  constructor(private readonly db: Database) { this.programmes = new LoyaltyProgramService(db); }

  private async impactOf(ex: Executor, businessId: string, toProgramId: string, ownerAcknowledged: boolean) {
    const [target] = await ex.select().from(loyaltyPrograms).where(and(eq(loyaltyPrograms.id, toProgramId), eq(loyaltyPrograms.businessId, businessId))).limit(1);
    if (!target) throw new AppError('Programme not found.', 404, 'PROGRAM_NOT_FOUND');
    if (!['validated', 'inactive'].includes(target.status)) throw new AppError('Only a validated or paused programme can be the target.', 409, 'PROGRAM_NOT_ACTIVATABLE');
    const [current] = await ex.select().from(loyaltyPrograms).where(and(eq(loyaltyPrograms.businessId, businessId), eq(loyaltyPrograms.status, 'active'))).limit(1);
    const [bal] = await ex.select({ points: sql<number>`COALESCE(SUM(${loyaltyAccounts.points}), 0)::int`, accounts: sql<number>`COUNT(*)::int` }).from(loyaltyAccounts).where(and(eq(loyaltyAccounts.businessId, businessId), eq(loyaltyAccounts.status, 'active')));
    const [ent] = await ex.select({ n: sql<number>`COUNT(*)::int` }).from(loyaltyProgramEntitlements).where(and(eq(loyaltyProgramEntitlements.businessId, businessId), eq(loyaltyProgramEntitlements.status, 'available')));
    const toFamily = familyOfProgramme(target.type as LoyaltyProgramType) as LoyaltyFamily | null ?? 'points';
    const fromFamily = (current ? familyOfProgramme(current.type as LoyaltyProgramType) : null) ?? toFamily;
    const assessment = assessTransition({ fromFamily, toFamily, sameProgramme: current?.id === target.id, outstandingPoints: bal?.points ?? 0, activeRewards: ent?.n ?? 0, ownerAcknowledged });
    return {
      fromProgramId: current?.id ?? null,
      impact: { fromType: current?.type ?? null, toType: target.type, fromFamily, toFamily, accounts: bal?.accounts ?? 0, outstandingPoints: bal?.points ?? 0, availableEntitlements: ent?.n ?? 0, assessment },
      assessment,
    };
  }

  async preview(businessId: string, userId: string, input: { toProgramId: string; idempotencyKey: string }): Promise<Run> {
    const [prior] = await this.db.select().from(loyaltyTransitionRuns).where(and(eq(loyaltyTransitionRuns.businessId, businessId), eq(loyaltyTransitionRuns.idempotencyKey, input.idempotencyKey))).limit(1);
    if (prior) return prior;
    const computed = await this.impactOf(this.db, businessId, input.toProgramId, false);
    try {
      const [run] = await this.db.insert(loyaltyTransitionRuns).values({ businessId, fromProgramId: computed.fromProgramId, toProgramId: input.toProgramId, idempotencyKey: input.idempotencyKey, impact: computed.impact, requestedBy: userId }).returning();
      return run!;
    } catch (error) {
      if ((error as { code?: string; cause?: { code?: string } }).code === '23505' || (error as { cause?: { code?: string } }).cause?.code === '23505') throw new AppError('A transition is already in progress for this business.', 409, 'TRANSITION_ALREADY_OPEN');
      throw error;
    }
  }

  /** Owner approval re-assesses with CURRENT balances: a blocker (for example outstanding balances across families with no authorised conversion policy) refuses it. */
  async approve(businessId: string, ownerUserId: string, runId: string): Promise<Run> {
    return this.db.transaction(async (tx) => {
      await assertOwner(tx, ownerUserId, businessId, 'TRANSITION_OWNER_REQUIRED');
      const [run] = await tx.select().from(loyaltyTransitionRuns).where(and(eq(loyaltyTransitionRuns.id, runId), eq(loyaltyTransitionRuns.businessId, businessId))).for('update').limit(1);
      if (!run) throw new AppError('Transition not found.', 404, 'TRANSITION_NOT_FOUND');
      if (run.status === 'approved') return run;
      if (run.status !== 'previewed') throw new AppError('Only a previewed transition can be approved.', 409, 'TRANSITION_NOT_PREVIEWED');
      const { assessment, impact } = await this.impactOf(tx, businessId, run.toProgramId, true);
      if (!assessment.allowed) throw new AppError('This transition is blocked.', 422, `TRANSITION_BLOCKED_${assessment.blockers[0] ?? 'UNKNOWN'}`);
      const now = new Date();
      const [done] = await tx.update(loyaltyTransitionRuns).set({ status: 'approved', approvedBy: ownerUserId, approvedAt: now, impact, updatedAt: now }).where(eq(loyaltyTransitionRuns.id, run.id)).returning();
      return done!;
    });
  }

  async execute(businessId: string, ownerUserId: string, runId: string): Promise<Run> {
    await assertOwner(this.db, ownerUserId, businessId, 'TRANSITION_OWNER_REQUIRED');
    // Atomic claim: only ONE caller moves approved -> executing; every other concurrent call sees a non-approved run.
    const [claimed] = await this.db.update(loyaltyTransitionRuns).set({ status: 'executing', updatedAt: new Date() })
      .where(and(eq(loyaltyTransitionRuns.id, runId), eq(loyaltyTransitionRuns.businessId, businessId), eq(loyaltyTransitionRuns.status, 'approved'))).returning();
    if (!claimed) {
      const [run] = await this.db.select().from(loyaltyTransitionRuns).where(and(eq(loyaltyTransitionRuns.id, runId), eq(loyaltyTransitionRuns.businessId, businessId))).limit(1);
      if (!run) throw new AppError('Transition not found.', 404, 'TRANSITION_NOT_FOUND');
      if (run.status === 'executed') return run;
      throw new AppError('The transition is not approved or is already running.', 409, 'TRANSITION_NOT_EXECUTABLE');
    }
    try {
      const { assessment } = await this.impactOf(this.db, businessId, claimed.toProgramId, true);
      if (!assessment.allowed) throw new AppError('This transition is blocked.', 422, `TRANSITION_BLOCKED_${assessment.blockers[0] ?? 'UNKNOWN'}`);
      await this.programmes.activate(businessId, ownerUserId, claimed.toProgramId);
      const now = new Date();
      const [done] = await this.db.update(loyaltyTransitionRuns).set({ status: 'executed', executedAt: now, updatedAt: now }).where(eq(loyaltyTransitionRuns.id, claimed.id)).returning();
      return done!;
    } catch (error) {
      const code = error instanceof AppError ? (error.code ?? 'FAILED') : 'FAILED';
      await this.db.update(loyaltyTransitionRuns).set({ status: 'failed', failureCode: String(code).slice(0, 80), updatedAt: new Date() }).where(eq(loyaltyTransitionRuns.id, claimed.id));
      throw error;
    }
  }

  /** Recovery protection: a run left in `executing` (a crash between the claim and the result) is settled from the programme's real state, never re-executed blindly. */
  async recover(businessId: string, ownerUserId: string, runId: string, now = new Date()): Promise<Run> {
    await assertOwner(this.db, ownerUserId, businessId, 'TRANSITION_OWNER_REQUIRED');
    const [run] = await this.db.select().from(loyaltyTransitionRuns).where(and(eq(loyaltyTransitionRuns.id, runId), eq(loyaltyTransitionRuns.businessId, businessId))).limit(1);
    if (!run) throw new AppError('Transition not found.', 404, 'TRANSITION_NOT_FOUND');
    if (run.status !== 'executing') return run;
    if (now.getTime() - run.updatedAt.getTime() < STALE_EXECUTING_MS) throw new AppError('The transition is still running.', 409, 'TRANSITION_STILL_RUNNING');
    const [target] = await this.db.select({ status: loyaltyPrograms.status }).from(loyaltyPrograms).where(eq(loyaltyPrograms.id, run.toProgramId)).limit(1);
    const executed = target?.status === 'active';
    const [done] = await this.db.update(loyaltyTransitionRuns).set(executed ? { status: 'executed', executedAt: now, updatedAt: now } : { status: 'failed', failureCode: 'RECOVERED_NOT_APPLIED', updatedAt: now })
      .where(and(eq(loyaltyTransitionRuns.id, run.id), eq(loyaltyTransitionRuns.status, 'executing'))).returning();
    return done ?? run;
  }

  history(businessId: string) {
    return this.db.select().from(loyaltyTransitionRuns).where(eq(loyaltyTransitionRuns.businessId, businessId)).orderBy(desc(loyaltyTransitionRuns.createdAt)).limit(100);
  }
}
