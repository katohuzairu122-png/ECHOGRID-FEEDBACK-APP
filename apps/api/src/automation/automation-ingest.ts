/**
 * CCP-FINAL-01: durable, cursor-based, bounded automation ingest.
 *
 * Replaces the time-window re-read. For each business a checkpoint row holds a (created_at, id) cursor over confirmed purchase events. A sweep:
 *  1. takes an exclusive LEASE (atomic conditional upsert; an expired lease can be taken over; a business in retry backoff is skipped);
 *  2. reads at most `batchSize` events strictly after the cursor and older than the settle delay, in stable (created_at, id) order;
 *  3. records their automation events (idempotent: source ids are deterministic, so a replay starts nothing twice);
 *  4. advances the cursor in the SAME fenced UPDATE that confirms the lease owner, then repeats for up to `maxBatches`.
 * A backlog of any size therefore drains across batches and sweeps; an interrupted batch is replayed harmlessly; late-recorded purchases (created after the cursor
 * passed their occurred time) are still picked up because the cursor follows insertion order, not purchase time. A failure records backoff and a bounded error summary,
 * releases the lease and NEVER advances the cursor past the failing event.
 */
import { and, asc, eq, gt, lt, or, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { automationIngestCheckpoints } from '../db/schema/automation-ingest-checkpoints';
import { loyaltyPurchaseEvents } from '../db/schema/loyalty-purchase-events';
import { purchaseToEvents } from './automation-events';
import type { AutomationService } from './automation.service';
import { INGEST_DEFAULTS, ingestBackoffMs, isStalled, summariseIngestError } from './automation-ingest-policy';

export interface IngestOptions { batchSize?: number; maxBatches?: number; leaseMs?: number; settleMs?: number }
export interface IngestResult {
  outcome: 'processed' | 'lease_held_or_backoff' | 'failed';
  batches: number; purchases: number; started: number; duplicates: number;
  /** True when more eligible events remain (the next sweep continues from the cursor). */
  backlogRemains: boolean;
  stalled: boolean; error?: string;
}

const C = automationIngestCheckpoints;
const E = loyaltyPurchaseEvents;

export async function ingestPurchasesDurable(db: Db, svc: AutomationService, businessId: string, workerId: string, now: Date, opts: IngestOptions = {}): Promise<IngestResult> {
  const batchSize = Math.max(1, Math.min(opts.batchSize ?? INGEST_DEFAULTS.batchSize, 1000));
  const maxBatches = Math.max(1, Math.min(opts.maxBatches ?? INGEST_DEFAULTS.maxBatchesPerSweep, 50));
  const leaseMs = opts.leaseMs ?? INGEST_DEFAULTS.leaseMs;
  const settleBefore = new Date(now.getTime() - (opts.settleMs ?? INGEST_DEFAULTS.settleMs));
  const result: IngestResult = { outcome: 'processed', batches: 0, purchases: 0, started: 0, duplicates: 0, backlogRemains: false, stalled: false };

  // 1. Lease: insert the row if missing, or take it only when no live lease exists and no backoff is pending.
  const leaseUntil = new Date(now.getTime() + leaseMs);
  const taken = await db.insert(C).values({ businessId, leaseOwner: workerId, leaseUntil, updatedAt: now })
    .onConflictDoUpdate({
      target: C.businessId,
      set: { leaseOwner: workerId, leaseUntil, updatedAt: now },
      setWhere: sql`(${C.leaseUntil} IS NULL OR ${C.leaseUntil} < ${now}) AND (${C.nextAttemptAt} IS NULL OR ${C.nextAttemptAt} <= ${now})`,
    }).returning({ cursorCreatedAt: C.cursorCreatedAt, cursorEventId: C.cursorEventId, failures: C.consecutiveFailures });
  if (taken.length === 0) return { ...result, outcome: 'lease_held_or_backoff' };
  let cursor = taken[0]!.cursorCreatedAt && taken[0]!.cursorEventId ? { createdAt: taken[0]!.cursorCreatedAt, id: taken[0]!.cursorEventId } : null;

  try {
    for (let b = 0; b < maxBatches; b += 1) {
      const rows = await db.select({ id: E.id, customerId: E.customerId, branchId: E.branchId, amount: E.qualifyingAmount, occurredAt: E.occurredAt, createdAt: E.createdAt })
        .from(E)
        .where(and(
          eq(E.businessId, businessId), eq(E.paymentStatus, 'confirmed'), lt(E.createdAt, settleBefore),
          cursor ? or(gt(E.createdAt, cursor.createdAt), and(eq(E.createdAt, cursor.createdAt), gt(E.id, cursor.id))) : undefined,
        ))
        .orderBy(asc(E.createdAt), asc(E.id)).limit(batchSize);
      if (rows.length === 0) break;
      for (const r of rows) {
        const [earlier] = await db.select({ id: E.id }).from(E)
          .where(and(eq(E.businessId, businessId), eq(E.customerId, r.customerId), eq(E.paymentStatus, 'confirmed'), lt(E.occurredAt, r.occurredAt))).limit(1);
        for (const ev of purchaseToEvents({ id: r.id, customerId: r.customerId, branchId: r.branchId, paymentStatus: 'confirmed', qualifyingAmount: String(r.amount), isFirstConfirmedPurchase: !earlier })) {
          const res = await svc.recordEvent(businessId, ev, now);
          result.started += res.started; result.duplicates += res.duplicates;
        }
      }
      const last = rows[rows.length - 1]!;
      // 4. Fenced advance: only the current lease owner may move the cursor.
      const advanced = await db.update(C).set({
        cursorCreatedAt: last.createdAt, cursorEventId: last.id, processedTotal: sql`${C.processedTotal} + ${rows.length}`, consecutiveFailures: 0, nextAttemptAt: null, lastError: null,
        lastBatchAt: now, lastSuccessAt: now, leaseUntil: new Date(now.getTime() + leaseMs), updatedAt: now,
      }).where(and(eq(C.businessId, businessId), eq(C.leaseOwner, workerId))).returning({ id: C.businessId });
      if (advanced.length === 0) throw new Error('lease lost: another worker took over this business');
      cursor = { createdAt: last.createdAt, id: last.id };
      result.batches += 1; result.purchases += rows.length;
      if (rows.length < batchSize) break;
      if (b === maxBatches - 1) result.backlogRemains = true;
    }
    await db.update(C).set({ leaseOwner: null, leaseUntil: null, updatedAt: now }).where(and(eq(C.businessId, businessId), eq(C.leaseOwner, workerId)));
    return result;
  } catch (err) {
    const failures = (taken[0]!.failures ?? 0) + 1;
    const message = summariseIngestError(err);
    await db.update(C).set({ consecutiveFailures: failures, nextAttemptAt: new Date(now.getTime() + ingestBackoffMs(failures)), lastError: message, leaseOwner: null, leaseUntil: null, updatedAt: now })
      .where(and(eq(C.businessId, businessId), eq(C.leaseOwner, workerId)));
    return { ...result, outcome: 'failed', stalled: isStalled(failures), error: message };
  }
}
