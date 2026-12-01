import { and, desc, eq, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { customerReferralEvents, customerReferrals, qualificationRuleVersions } from '../db/schema';
import { evaluateQualification, hashSpec, parseQualificationSpec, type PathwayMeasure, type QualificationOutcome } from './qualification-spec';
import { measureRecordedPurchases } from './qualification-evidence';

export type RuleVersionRow = typeof qualificationRuleVersions.$inferSelect;
export type CustomerEvaluation = { outcome: QualificationOutcome; evidenceIds: string[]; purchaseEvidenceIds: string[]; referralId: string | null };

/**
 * The shared customer evaluator for Badges, Shuffle, Drops and referral qualification.
 * A caller's earlier rule read is not continuing approval: revalidate and SHARE-lock
 * the immutable version in the consuming transaction. Standalone calls return a
 * read observation only; an award/consumption caller must keep its transaction open.
 */
export async function evaluateRuleForCustomer(
  db: Db, customerId: string, rule: RuleVersionRow,
  ctx: { consumerKind: 'referral' | 'badge' | 'campaign'; between?: { start: Date; end: Date } | null },
): Promise<CustomerEvaluation | null> {
  if (rule.approvalState !== 'approved' || rule.participantType !== 'customer') return null;
  let spec;
  try { spec = parseQualificationSpec(rule.spec); } catch { return null; }
  if (hashSpec(spec) !== rule.specHash) return null;
  if (ctx.between && (!Number.isFinite(ctx.between.start.getTime()) || !Number.isFinite(ctx.between.end.getTime()) || ctx.between.start >= ctx.between.end)) return null;
  const [current] = await db.select().from(qualificationRuleVersions).where(and(
    eq(qualificationRuleVersions.id, rule.id), eq(qualificationRuleVersions.participantType, 'customer'),
    eq(qualificationRuleVersions.approvalState, 'approved'), eq(qualificationRuleVersions.specHash, rule.specHash),
  )).limit(1).for('share');
  if (!current) return null;
  try { if (hashSpec(parseQualificationSpec(current.spec)) !== rule.specHash) return null; } catch { return null; }
  const eligible = await db.execute<{ eligible: boolean }>(sql`
    select exists(select 1 from customers c where c.id=${customerId}::uuid and c.status='active'
      and not c.is_deleted and c.deleted_at is null
      and not exists(select 1 from customer_deletion_requests d where d.customer_id=c.id and d.status='pending')) as eligible`);
  if (!eligible.rows[0]?.eligible) return null;
  const allowedTypes = spec.referralTypes ?? ['customer_referral'];
  const [referral] = await db.select({ id: customerReferrals.id, type: customerReferrals.referralType, attributedAt: customerReferrals.attributedAt })
    .from(customerReferrals).where(eq(customerReferrals.referredCustomerId, customerId)).limit(1).for('share');
  const [lifecycle] = referral ? await db.select({ state: customerReferralEvents.eventType }).from(customerReferralEvents)
    .where(eq(customerReferralEvents.referralId, referral.id)).orderBy(desc(customerReferralEvents.seq)).limit(1) : [];
  const referralUsable = referral && lifecycle && ['attributed', 'pending_qualification', 'verified'].includes(lifecycle.state) && allowedTypes.includes(referral.type);
  const measures: PathwayMeasure[] = [];
  for (const p of spec.pathways) {
    if (p.metric === 'recorded_purchases') {
      measures.push(await measureRecordedPurchases(db, { customerId, pathway: p, ruleVersionId: rule.id, consumerKind: ctx.consumerKind, since: referralUsable ? referral.attributedAt : null, between: ctx.between ?? null }));
    } else if (referralUsable) {
      const within = await db.execute<{ allowed: boolean }>(sql`
        select ${referral.attributedAt.toISOString()}::timestamptz <= now()
          ${p.windowDays === undefined ? sql`` : sql`and ${referral.attributedAt.toISOString()}::timestamptz >= now()-make_interval(days => ${p.windowDays})`}
          ${ctx.between ? sql`and ${referral.attributedAt.toISOString()}::timestamptz >= ${ctx.between.start.toISOString()}::timestamptz and ${referral.attributedAt.toISOString()}::timestamptz < ${ctx.between.end.toISOString()}::timestamptz` : sql``} as allowed`);
      measures.push(within.rows[0]?.allowed ? { observed: 1, evidenceIds: [referral.id] } : { observed: 0, evidenceIds: [] });
    } else measures.push({ observed: 0, evidenceIds: [] });
  }
  const outcome = evaluateQualification(spec, measures);
  const referralId = referralUsable ? referral.id : null;
  return { outcome, evidenceIds: outcome.evidenceIds, purchaseEvidenceIds: outcome.evidenceIds.filter((id) => id !== referralId), referralId };
}
