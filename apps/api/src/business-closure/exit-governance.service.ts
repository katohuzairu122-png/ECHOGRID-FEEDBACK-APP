import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import type { Database, Db } from '../db/client';
import { auditLog, businesses, businessClosureRequests, userBusinessRoles, users } from '../db/schema';
import { AppError } from '../lib/errors';
import { BusinessClosureService } from './business-closure.service';

const ENTITY = 'business_exit_assessment';
const PREPARED = 'business.exit_assessment_prepared';
const REVIEWED = 'business.exit_assessment_reviewed';
const notFound = () => new AppError('Business or assessment not found.', 404, 'EXIT_ASSESSMENT_NOT_FOUND');
const stale = () => new AppError('Assessment has changed. Prepare a fresh assessment.', 409, 'EXIT_ASSESSMENT_STALE');

/** Current operational facts only. Never reconstruct a historical cohort from
 * current membership rows, or interpret a status flag as proof of permanent exit. */
async function readFacts(db: Db, businessId: string) {
  const [business] = await db.select({ id: businesses.id, status: businesses.status, updatedAt: businesses.updatedAt })
    .from(businesses).where(and(eq(businesses.id, businessId), eq(businesses.isDeleted, false))).limit(1);
  if (!business) throw notFound();
  const [request] = await db.select({
    id: businessClosureRequests.id, status: businessClosureRequests.status,
    requestedAt: businessClosureRequests.requestedAt, cancelledAt: businessClosureRequests.cancelledAt,
  }).from(businessClosureRequests).where(eq(businessClosureRequests.businessId, businessId))
    .orderBy(desc(businessClosureRequests.requestedAt), desc(businessClosureRequests.id)).limit(1);
  const eligibility = await new BusinessClosureService(db).eligibility(businessId);
  // Count current non-erased, active global customers with current active or
  // suspended membership; no customer identifiers or contact values returned.
  // Issued entitlements are an inventory, NOT adjudicated orphan eligibility.
  const result = await db.execute<{ members: number; issued: number; members_with_issued: number }>(sql`
    WITH members AS (
      SELECT m.id, m.customer_id FROM business_customer_memberships m
      JOIN customers c ON c.id=m.customer_id
      WHERE m.business_id=${businessId}::uuid AND NOT m.is_deleted
        AND m.status IN ('active','suspended') AND m.joined_at<=now()
        AND c.status='active' AND NOT c.is_deleted AND c.anonymized_at IS NULL
    ), issued AS (
      SELECT lt.id, m.customer_id FROM members m
      JOIN loyalty_accounts a ON a.membership_id=m.id AND a.customer_id=m.customer_id
        AND a.business_id=${businessId}::uuid AND NOT a.is_deleted
      JOIN loyalty_transactions lt ON lt.loyalty_account_id=a.id
      JOIN loyalty_rewards r ON r.id=lt.related_reward_id AND r.business_id=a.business_id
      WHERE lt.type='redemption' AND lt.issuance_status='issued'
        AND lt.redemption_confirmed_at IS NULL
        AND r.type IN ('discount','free_item','voucher')
        AND (r.expiry_date IS NULL OR r.expiry_date>now())
    )
    SELECT (SELECT count(*)::int FROM members) AS members,
           (SELECT count(*)::int FROM issued) AS issued,
           (SELECT count(DISTINCT customer_id)::int FROM issued) AS members_with_issued
  `);
  const counts = result.rows[0];
  if (!counts) throw new Error('Exit assessment count query returned no result');
  const signal = business.status === 'archived' ? 'archived_requires_verification'
    : request?.status === 'pending' ? 'pending_request' : 'no_exit_signal';
  return {
    businessId: business.id, businessStatus: business.status, businessUpdatedAt: business.updatedAt.toISOString(),
    latestRequest: request ? { id: request.id, status: request.status, requestedAt: request.requestedAt.toISOString(),
      cancelledAt: request.cancelledAt?.toISOString() ?? null } : null,
    signal,
    obligations: eligibility.obligations,
    closureBlockers: eligibility.blockers,
    inventory: { currentMembers: counts.members, issuedUnconfirmedRewards: counts.issued,
      currentMembersWithIssuedRewards: counts.members_with_issued,
      currentMembersWithoutIssuedRewards: counts.members - counts.members_with_issued },
    historicalCohort: 'not_established' as const,
    processing: 'blocked' as const, verifiedExit: false as const, continuityEnabled: false as const,
  };
}
type Facts = Awaited<ReturnType<typeof readFacts>>;
async function digest(facts: Facts): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(facts)));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,'0')).join('');
}

/** An audit receipt records review of a current assessment, not a case,
 * legal determination, approval, or authorization to close/redistribute. */
export class ExitGovernanceService {
  constructor(private readonly db: Database) {}

  async assessment(businessId: string) {
    return this.db.transaction(async tx => {
      const facts = await readFacts(tx,businessId);
      return { ...facts, assessmentDigest: await digest(facts) };
    }, { isolationLevel:'repeatable read', accessMode:'read only' });
  }

  private async requireIndependentAdmin(db: Db, businessId: string, actor: string) {
    const [user] = await db.select({ id: users.id }).from(users)
      .where(and(eq(users.id,actor),eq(users.status,'active'),eq(users.platformRole,'admin'))).limit(1);
    const [grant] = await db.select({ id: userBusinessRoles.id }).from(userBusinessRoles)
      .where(and(eq(userBusinessRoles.userId,actor),eq(userBusinessRoles.businessId,businessId),
        isNull(userBusinessRoles.deletedAt))).limit(1);
    if (!user || grant) throw new AppError('Independent platform administrator required.',403,'EXIT_ASSESSMENT_INDEPENDENCE_REQUIRED');
  }

  async prepare(businessId: string, actor: string, expectedDigest: string) {
    return this.db.transaction(async tx => {
      // Serialize this nonbinding review workflow; do not lock or modify
      // the business lifecycle, membership, or any economic ledger.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${'pca-exit-assessment:'+businessId},0))`);
      await this.requireIndependentAdmin(tx,businessId,actor);
      const facts = await readFacts(tx,businessId);
      if (facts.signal==='no_exit_signal') throw new AppError('No exit assessment signal.',409,'EXIT_ASSESSMENT_NO_SIGNAL');
      const currentDigest = await digest(facts);
      if(currentDigest!==expectedDigest) throw stale();
      const [existing] = await tx.select({ id:auditLog.id }).from(auditLog).where(and(
        eq(auditLog.businessId,businessId),eq(auditLog.entityType,ENTITY),eq(auditLog.action,PREPARED),
        eq(auditLog.actorUserId,actor),sql`${auditLog.metadata}->>'assessmentDigest'=${currentDigest}`,
      )).limit(1);
      if(existing) return { receiptId:existing.id, assessmentDigest:currentDigest, processing:'blocked' as const, replayed:true };
      const [row] = await tx.insert(auditLog).values({businessId,actorUserId:actor,entityType:ENTITY,
        entityId:businessId,action:PREPARED,metadata:{assessmentDigest:currentDigest, facts, nonbinding:true}}).returning({id:auditLog.id});
      if(!row) throw new Error('Assessment preparation receipt missing');
      return {receiptId:row.id,assessmentDigest:currentDigest,processing:'blocked' as const,replayed:false};
    });
  }

  async review(businessId: string, actor: string, receiptId: string, expectedDigest: string, decision: 'acknowledged'|'needs_investigation') {
    return this.db.transaction(async tx => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${'pca-exit-assessment:'+businessId},0))`);
      await this.requireIndependentAdmin(tx,businessId,actor);
      const [prepared] = await tx.select({id:auditLog.id,actor:auditLog.actorUserId,metadata:auditLog.metadata}).from(auditLog)
        .where(and(eq(auditLog.id,receiptId),eq(auditLog.businessId,businessId),eq(auditLog.entityType,ENTITY),eq(auditLog.action,PREPARED))).limit(1);
      if(!prepared) throw notFound();
      if(!prepared.actor||prepared.actor===actor) throw new AppError('A different administrator must review.',403,'EXIT_ASSESSMENT_SELF_REVIEW_DENIED');
      const metadata = prepared.metadata as { assessmentDigest?:unknown } | null;
      if(metadata?.assessmentDigest!==expectedDigest) throw stale();
      const [existing] = await tx.select({id:auditLog.id,actor:auditLog.actorUserId,metadata:auditLog.metadata}).from(auditLog)
        .where(and(eq(auditLog.businessId,businessId),eq(auditLog.entityId,receiptId),eq(auditLog.entityType,ENTITY),eq(auditLog.action,REVIEWED))).limit(1);
      if(existing) {
        const old=existing.metadata as {decision?:unknown}|null;
        if(existing.actor!==actor||old?.decision!==decision) throw new AppError('Assessment already reviewed.',409,'EXIT_ASSESSMENT_ALREADY_REVIEWED');
        return {receiptId:existing.id,decision,processing:'blocked' as const,verifiedExit:false as const,replayed:true};
      }
      const current = await readFacts(tx,businessId);
      if(await digest(current)!==expectedDigest||current.signal==='no_exit_signal') throw stale();
      const [row] = await tx.insert(auditLog).values({businessId,actorUserId:actor,entityType:ENTITY,entityId:receiptId,
        action:REVIEWED,metadata:{assessmentDigest:expectedDigest,decision,nonbinding:true}}).returning({id:auditLog.id});
      if(!row) throw new Error('Assessment review receipt missing');
      return {receiptId:row.id,decision,processing:'blocked' as const,verifiedExit:false as const,replayed:false};
    });
  }
}
