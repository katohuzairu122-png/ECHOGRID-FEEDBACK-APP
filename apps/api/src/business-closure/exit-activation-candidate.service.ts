import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Database, Db } from '../db/client';
import { auditLog, businesses, businessExitPolicies, businessExitEvidence, businessExitOccurrences, userBusinessRoles, users } from '../db/schema';
import { AppError } from '../lib/errors';
import { BusinessClosureService } from './business-closure.service';

const invalid = () => new AppError('Authoritative exit evidence is missing, stale or unauthorized.',409,'EXIT_EVIDENCE_NOT_AUTHORIZED');
const SHA = /^[0-9a-f]{64}$/;
const canon = (x: Record<string,unknown>) => JSON.stringify(Object.fromEntries(Object.entries(x).sort(([a],[b])=>a.localeCompare(b))));

async function independentAdmin(db: Db, businessId: string, userId: string) {
  const [user]=await db.select({id:users.id}).from(users).where(and(eq(users.id,userId),eq(users.status,'active'),eq(users.platformRole,'admin'))).limit(1);
  const [grant]=await db.select({id:userBusinessRoles.id}).from(userBusinessRoles).where(and(eq(userBusinessRoles.userId,userId),eq(userBusinessRoles.businessId,businessId),isNull(userBusinessRoles.deletedAt))).limit(1);
  if(!user||grant)throw new AppError('Independent platform administrator required.',403,'EXIT_AUTHORITY_DENIED');
}

/**
 * PCA-02-FINAL transactional candidate, deliberately NOT mounted in the
 * application. Only a separately authorized operator-controlled evidence
 * custody process may populate the policy/evidence registry. Neither the
 * application runtime nor an API client has access to the new tables.
 *
 * The operator attests actual closure/exit and documented dispositions under
 * the policy. A prior PCA-02 assessment review alone is never sufficient.
 * This service records platform exit, not legal dissolution; it changes
 * neither business status, loyalty balances, membership nor subscriptions.
 */
export class ExitActivationCandidateService {
  constructor(private readonly db: Database) {}

  async activate(businessId: string, evidenceId: string, actorUserId: string) {
    return this.db.transaction(async tx=>{
      const [business]=await tx.select({id:businesses.id,status:businesses.status,updatedAt:businesses.updatedAt})
        .from(businesses).where(and(eq(businesses.id,businessId),eq(businesses.isDeleted,false))).for('update').limit(1);
      if(!business||business.status!=='archived')throw invalid();
      const [record]=await tx.select({e:businessExitEvidence,p:businessExitPolicies}).from(businessExitEvidence)
        .innerJoin(businessExitPolicies,eq(businessExitPolicies.version,businessExitEvidence.policyVersion))
        .where(and(eq(businessExitEvidence.id,evidenceId),eq(businessExitEvidence.businessId,businessId))).limit(1);
      if(!record)throw invalid();
      const {e,p}=record;
      if(e.preparedBy===e.reviewedBy||e.reviewedBy!==actorUserId)
        throw new AppError('Final authority must be the independent reviewer.',403,'EXIT_AUTHORITY_DENIED');
      await independentAdmin(tx,businessId,e.preparedBy);
      await independentAdmin(tx,businessId,e.reviewedBy);
      const [clock]= (await tx.execute<{now:Date|string}>(sql`SELECT date_trunc('milliseconds',transaction_timestamp()) AS now`)).rows;
      if(!clock)throw invalid();
      const now=clock.now instanceof Date ? clock.now : new Date(clock.now);
      if(p.revokedAt||p.effectiveAt>now||e.recordedAt>now)throw invalid();

      const [prior]=await tx.select().from(businessExitOccurrences).where(eq(businessExitOccurrences.evidenceId,evidenceId)).limit(1);
      if(prior) {
        if(prior.businessId!==businessId||prior.revokedAt)throw invalid();
        return {occurrenceId:prior.id,effectiveAt:prior.effectiveAt.toISOString(),replayed:true};
      }
      const [active]=await tx.select({id:businessExitOccurrences.id}).from(businessExitOccurrences)
        .where(and(eq(businessExitOccurrences.businessId,businessId),isNull(businessExitOccurrences.revokedAt))).limit(1);
      if(active)throw new AppError('An active exit occurrence already exists.',409,'EXIT_OCCURRENCE_CONFLICT');

      // Reconcile the nonbinding assessment with the approved operator
      // evidence; no historical cohort is reconstructed from its counts.
      const [prep]=await tx.select().from(auditLog).where(eq(auditLog.id,e.preparedReceiptId)).limit(1);
      const [review]=await tx.select().from(auditLog).where(eq(auditLog.id,e.reviewedReceiptId)).limit(1);
      const pm=prep?.metadata as {assessmentDigest?:string;facts?:{businessId?:string;businessStatus?:string;businessUpdatedAt?:string;obligations?:Record<string,unknown>};nonbinding?:boolean}|null;
      const rm=review?.metadata as {assessmentDigest?:string;decision?:string;nonbinding?:boolean}|null;
      if(!prep||!review||prep.businessId!==businessId||review.businessId!==businessId||
        prep.actorUserId!==e.preparedBy||review.actorUserId!==e.reviewedBy||
        prep.entityType!=='business_exit_assessment'||review.entityType!=='business_exit_assessment'||
        prep.action!=='business.exit_assessment_prepared'||review.action!=='business.exit_assessment_reviewed'||
        prep.entityId!==businessId||review.entityId!==prep.id||
        review.createdAt<prep.createdAt||e.recordedAt<review.createdAt||
        !pm||!rm||pm.nonbinding!==true||rm.nonbinding!==true||
        !pm.assessmentDigest||!SHA.test(pm.assessmentDigest)||rm.assessmentDigest!==pm.assessmentDigest||rm.decision!=='acknowledged'||
        pm.facts?.businessId!==businessId||pm.facts.businessStatus!=='archived'||
        pm.facts.businessUpdatedAt!==business.updatedAt.toISOString()||!pm.facts.obligations)throw invalid();
      const current=await new BusinessClosureService(tx).obligations(businessId);
      if(canon(current)!==canon(pm.facts.obligations))throw invalid();

      // Effective time is this consistent platform authorization snapshot,
      // NOT a backdated real-world closure time. All members come from the
      // same serializable transaction. No raw points or customer IDs copied.
      const [occurrence]=await tx.insert(businessExitOccurrences).values({businessId,evidenceId,effectiveAt:now}).returning();
      if(!occurrence)throw new Error('Exit occurrence insert failed');
      const inserted=await tx.execute(sql`
        INSERT INTO business_exit_cohort (occurrence_id,membership_id)
        SELECT ${occurrence.id}::uuid,m.id FROM business_customer_memberships m
        JOIN customers c ON c.id=m.customer_id
        WHERE m.business_id=${businessId}::uuid AND m.status IN ('active','suspended')
          AND NOT m.is_deleted AND m.joined_at<=${now}
          AND NOT c.is_deleted AND c.anonymized_at IS NULL AND c.status='active'
      `);
      await tx.insert(auditLog).values({businessId,actorUserId,action:'business.exit_occurrence_recorded',entityType:'business_exit_occurrence',entityId:occurrence.id,
        metadata:{evidenceId,policyVersion:e.policyVersion,cohortCount:inserted.rowCount??0,effectiveAt:now.toISOString()}});
      return {occurrenceId:occurrence.id,effectiveAt:now.toISOString(),replayed:false};
    },{isolationLevel:'serializable'});
  }

  /** Operator-only candidate lookup of current cohort membership. This is
   * not acquisition consent, offer eligibility or permission to send a notice. */
  async hasCurrentCohortLink(occurrenceId:string, customerId:string):Promise<boolean> {
    const r=await this.db.execute(sql`
      SELECT 1 FROM business_exit_occurrences o
      JOIN business_exit_evidence e ON e.id=o.evidence_id AND e.business_id=o.business_id
      JOIN business_exit_policies p ON p.version=e.policy_version
      JOIN businesses b ON b.id=o.business_id
      JOIN business_exit_cohort x ON x.occurrence_id=o.id
      JOIN business_customer_memberships m ON m.id=x.membership_id AND m.business_id=o.business_id
      JOIN customers c ON c.id=m.customer_id
      WHERE o.id=${occurrenceId}::uuid AND c.id=${customerId}::uuid
        AND o.revoked_at IS NULL AND p.revoked_at IS NULL AND p.effective_at<=now()
        AND b.status='archived' AND NOT b.is_deleted
        AND NOT m.is_deleted AND m.status IN ('active','suspended')
        AND NOT c.is_deleted AND c.anonymized_at IS NULL AND c.status='active'
      LIMIT 1
    `);
    return r.rows.length===1;
  }

  /** Reversal never alters already-completed independent memberships or
   * economic records. Evidence digest is supplied only by the operator's
   * approved custody process; no public route accepts it. */
  async reverse(occurrenceId:string, actorUserId:string, reversalDigest:string) {
    if(!SHA.test(reversalDigest))throw invalid();
    return this.db.transaction(async tx=>{
      const [o]=await tx.select().from(businessExitOccurrences).where(eq(businessExitOccurrences.id,occurrenceId)).for('update').limit(1);
      if(!o)throw invalid();
      await independentAdmin(tx,o.businessId,actorUserId);
      if(o.revokedAt){
        if(o.revokedBy!==actorUserId||o.reversalDigest!==reversalDigest)throw invalid();
        return {occurrenceId,replayed:true};
      }
      const now=new Date();
      await tx.update(businessExitOccurrences).set({revokedAt:now,revokedBy:actorUserId,reversalDigest})
        .where(eq(businessExitOccurrences.id,occurrenceId));
      await tx.insert(auditLog).values({businessId:o.businessId,actorUserId,action:'business.exit_occurrence_reversed',entityType:'business_exit_occurrence',entityId:occurrenceId,metadata:{reversalDigest}});
      return {occurrenceId,replayed:false};
    });
  }
}
