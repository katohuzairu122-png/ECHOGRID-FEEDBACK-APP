/**
 * CCP-FINAL-02: promotion persistence and award ATTRIBUTION on the existing overlay engine.
 *
 * Every eligibility boundary (activity window, expiry, duplicate award, per-customer cap, budget) is decided by the overlay engine's `checkOverlay` via
 * `simulatePromotion`; this service only supplies it the persisted facts and records the result. Fail-closed rules that are NOT invented here:
 *  - the policy is a parameter and every production caller passes `UNAPPROVED_POLICY`, which refuses every award, so nothing is recorded until the Owner approves one;
 *  - CCP-OD-02: promotions do not stack by default. When several are eligible, the highest comparable benefit (whole points) wins, ties on the lowest id; a lower
 *    benefit is recorded only when one explicitly names the other in `stacksWith` (set by an authorised business manager). The loser is refused as
 *    `NOT_STACKABLE_LOWER_BENEFIT`, never dropped silently;
 *  - recording an attribution does not credit the loyalty ledger (whether an overlay adds to or replaces programme earning is an Owner decision).
 * Concurrency: promotions are locked FOR UPDATE in id order inside one transaction, so caps and budgets are checked and consumed atomically; the database also enforces
 * uniqueness per award key and per (promotion, purchase).
 */
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { loyaltyPurchaseEvents } from '../../db/schema/loyalty-purchase-events';
import { promotionAwardRecords, promotions } from '../../db/schema/promotions';
import { AppError } from '../../lib/errors';
import type { OverlayCandidate, OverlayPolicy, OverlayRefusal } from '../overlays/overlay-guard';
import { explicitStacking, selectPromotions } from './promotion-selection';
import { parsePromotion, simulatePromotion, type PromotionDefinition } from './promotion';

export type PromotionRow = typeof promotions.$inferSelect;
export type AwardRecordRow = typeof promotionAwardRecords.$inferSelect;

export const awardKeyFor = (promotionId: string, customerId: string, purchaseId: string): string => `promo:${promotionId}:${customerId}:${purchaseId}`;

const NEXT: Record<string, readonly string[]> = { draft: ['active', 'ended'], active: ['paused', 'ended'], paused: ['active', 'ended'], ended: [] };

export interface EvaluationOutcome {
  purchaseId: string;
  recorded: { promotionId: string; points: number; recordId: string }[];
  refused: { promotionId: string; reason: OverlayRefusal | 'BELOW_MINIMUM_OR_NO_BONUS' | 'NOT_STACKABLE_LOWER_BENEFIT' }[];
}

export class PromotionService {
  constructor(private readonly db: Db) {}

  async create(businessId: string, createdBy: string, input: unknown): Promise<PromotionRow> {
    const parsed = parsePromotion(input);
    if (!parsed.ok) throw new AppError(parsed.errors.join(' '), 422, 'PROMOTION_INVALID');
    const d = parsed.definition;
    const [row] = await this.db.insert(promotions).values({ businessId, name: d.name, kind: d.kind, definition: d as unknown as Record<string, unknown>, status: 'draft', createdBy }).returning();
    return row!;
  }

  async list(businessId: string): Promise<PromotionRow[]> {
    return this.db.select().from(promotions).where(eq(promotions.businessId, businessId)).orderBy(desc(promotions.createdAt)).limit(200);
  }

  async get(businessId: string, id: string): Promise<PromotionRow> {
    const [row] = await this.db.select().from(promotions).where(and(eq(promotions.id, id), eq(promotions.businessId, businessId))).limit(1);
    if (!row) throw new AppError('Promotion not found.', 404, 'NOT_FOUND');
    return row;
  }

  async transition(businessId: string, id: string, to: 'active' | 'paused' | 'ended', now: Date): Promise<PromotionRow> {
    return this.db.transaction(async (tx) => {
      const [row] = await tx.select().from(promotions).where(and(eq(promotions.id, id), eq(promotions.businessId, businessId))).for('update').limit(1);
      if (!row) throw new AppError('Promotion not found.', 404, 'NOT_FOUND');
      if (!NEXT[row.status]!.includes(to)) throw new AppError(`A ${row.status} promotion cannot become ${to}.`, 409, 'PROMOTION_TRANSITION_INVALID');
      const [updated] = await tx.update(promotions).set({ status: to, updatedAt: now }).where(eq(promotions.id, id)).returning();
      return updated!;
    });
  }

  /** Ends active or paused promotions whose end time has passed. Idempotent. */
  async endExpired(now: Date): Promise<number> {
    const rows = await this.db.update(promotions).set({ status: 'ended', updatedAt: now })
      .where(and(inArray(promotions.status, ['active', 'paused']), sql`(${promotions.definition} ->> 'endsAt') IS NOT NULL AND (${promotions.definition} ->> 'endsAt')::timestamptz <= ${now}`))
      .returning({ id: promotions.id });
    return rows.length;
  }

  /**
   * Evaluates one CONFIRMED purchase against the business's active promotions and records the attributions the overlay engine allows under `policy`.
   * `basePoints` is what the programme's own earning gave for the purchase (supplied by the caller; this service never recomputes the earning engine).
   */
  async evaluatePurchase(businessId: string, purchaseId: string, basePoints: number, policy: OverlayPolicy, now: Date): Promise<EvaluationOutcome> {
    if (!Number.isSafeInteger(basePoints) || basePoints < 0) throw new AppError('basePoints must be a non-negative whole number.', 400, 'VALIDATION_ERROR');
    return this.db.transaction(async (tx) => {
      const [purchase] = await tx.select({ id: loyaltyPurchaseEvents.id, customerId: loyaltyPurchaseEvents.customerId, amount: loyaltyPurchaseEvents.qualifyingAmount, status: loyaltyPurchaseEvents.paymentStatus })
        .from(loyaltyPurchaseEvents).where(and(eq(loyaltyPurchaseEvents.id, purchaseId), eq(loyaltyPurchaseEvents.businessId, businessId))).limit(1);
      if (!purchase) throw new AppError('Purchase not found.', 404, 'NOT_FOUND');
      const out: EvaluationOutcome = { purchaseId, recorded: [], refused: [] };
      if (purchase.status !== 'confirmed') return out; // a refunded or reversed purchase earns no promotion
      const active = await tx.select().from(promotions).where(and(eq(promotions.businessId, businessId), eq(promotions.status, 'active'))).orderBy(asc(promotions.id)).for('update');

      type Eligible = { row: PromotionRow; def: PromotionDefinition; points: number; candidate: OverlayCandidate };
      const eligible: Eligible[] = [];
      for (const row of active) {
        const parsed = parsePromotion(row.definition);
        if (!parsed.ok) continue; // a stored definition that no longer parses is never applied
        const def = parsed.definition;
        const key = awardKeyFor(row.id, purchase.customerId, purchase.id);
        const [mine] = await tx.select({ n: sql<number>`count(*) filter (where ${promotionAwardRecords.customerId} = ${purchase.customerId})::int`, spent: sql<number>`coalesce(sum(${promotionAwardRecords.points}), 0)::int` })
          .from(promotionAwardRecords).where(and(eq(promotionAwardRecords.promotionId, row.id), eq(promotionAwardRecords.status, 'active')));
        const dup = await tx.select({ id: promotionAwardRecords.id }).from(promotionAwardRecords).where(and(eq(promotionAwardRecords.businessId, businessId), eq(promotionAwardRecords.awardKey, key))).limit(1);
        const sim = simulatePromotion(def, {
          businessId, now, purchaseAmount: String(purchase.amount), basePoints, customerAwardsInPeriod: mine?.n ?? 0, spentPoints: mine?.spent ?? 0,
          existingAwardKeys: new Set(dup.length > 0 ? [key] : []), awardKey: key,
        }, policy);
        if (!sim.live.ok) { out.refused.push({ promotionId: row.id, reason: sim.live.reason }); continue; }
        if (sim.wouldAward <= 0) { out.refused.push({ promotionId: row.id, reason: 'BELOW_MINIMUM_OR_NO_BONUS' }); continue; }
        eligible.push({ row, def, points: sim.wouldAward, candidate: {
          id: row.id, kind: def.kind, businessId, startsAt: new Date(def.startsAt), endsAt: def.endsAt === null ? null : new Date(def.endsAt), customerCap: def.customerCap,
          budget: def.budgetPoints === null ? null : String(def.budgetPoints), spent: String(mine?.spent ?? 0), awardValue: String(sim.wouldAward), awardKey: key,
        } });
      }

      // Non-stacking by default; the highest comparable benefit wins unless one explicitly lists the other.
      const stacks = new Map(eligible.map((e) => [e.row.id, new Set<string>(e.def.stacksWith)] as const));
      const prior = await tx.select({ id: promotionAwardRecords.promotionId, points: promotionAwardRecords.points }).from(promotionAwardRecords)
        .where(and(eq(promotionAwardRecords.businessId, businessId), eq(promotionAwardRecords.sourcePurchaseId, purchase.id), eq(promotionAwardRecords.status, 'active')));
      for (const r of prior) if (!stacks.has(r.id)) { const row = active.find((a) => a.id === r.id); const pd = row ? parsePromotion(row.definition) : null; stacks.set(r.id, new Set(pd?.ok ? pd.definition.stacksWith : [])); }
      const sel = selectPromotions(eligible.map((e) => ({ id: e.row.id, points: e.points })), explicitStacking(stacks), prior.map((r) => ({ id: r.id, points: r.points })));
      for (const x of sel.suppressed) out.refused.push({ promotionId: x.id, reason: x.reason });
      const chosen = new Set(sel.selected.map((x) => x.id));
      for (const e of eligible.filter((x) => chosen.has(x.row.id))) {
        const inserted = await tx.insert(promotionAwardRecords).values({
          businessId, promotionId: e.row.id, customerId: purchase.customerId, sourcePurchaseId: purchase.id, awardKey: e.candidate.awardKey, points: e.points, policyVersion: policy.version,
        }).onConflictDoNothing().returning({ id: promotionAwardRecords.id });
        if (inserted.length > 0) out.recorded.push({ promotionId: e.row.id, points: e.points, recordId: inserted[0]!.id });
        else out.refused.push({ promotionId: e.row.id, reason: 'DUPLICATE_AWARD' });
      }
      return out;
    });
  }

  /** A refunded or reversed purchase reverses the attributions it earned, freeing their cap and budget use. Idempotent; returns how many records were reversed now. */
  async reversePurchase(businessId: string, purchaseId: string, now: Date): Promise<number> {
    const rows = await this.db.update(promotionAwardRecords).set({ status: 'reversed', reversedAt: now })
      .where(and(eq(promotionAwardRecords.businessId, businessId), eq(promotionAwardRecords.sourcePurchaseId, purchaseId), eq(promotionAwardRecords.status, 'active'))).returning({ id: promotionAwardRecords.id });
    return rows.length;
  }

  async listAwards(businessId: string, promotionId: string): Promise<AwardRecordRow[]> {
    await this.get(businessId, promotionId);
    return this.db.select().from(promotionAwardRecords).where(and(eq(promotionAwardRecords.businessId, businessId), eq(promotionAwardRecords.promotionId, promotionId))).orderBy(desc(promotionAwardRecords.createdAt)).limit(500);
  }
}

