import { z } from 'zod';
import { sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { createRepositories } from '../repositories';
import { AppError } from '../lib/errors';

// Existing moderation taxonomy subset; proposed for loyalty reports, not a new sanction policy.
export const ACCOUNT_REPORT_REASONS = ['fraud_or_scam', 'hate_or_harassment', 'threats', 'impersonation', 'personal_data', 'spam_or_duplicate'] as const;
export const accountReportSchema = z.strictObject({
  reasonCode: z.enum(ACCOUNT_REPORT_REASONS),
  reason: z.string().trim().min(1).max(300),
  purchaseEventId: z.uuid().optional(),
  requestId: z.uuid(),
});
export const reviewAccountReportSchema = z.strictObject({
  outcome: z.enum(['dismissed', 'reviewed']),
  reason: z.string().trim().min(1).max(300),
});
type ReportInput = z.infer<typeof accountReportSchema>;
type ReviewInput = z.infer<typeof reviewAccountReportSchema>;
const missing = () => new AppError('Report or account not found.', 404, 'NOT_FOUND');
const denied = () => new AppError('Report administration is not permitted.', 403, 'PERMISSION_DENIED');

export async function submitAccountReport(db: Database, input: ReportInput & { businessId: string; accountId: string; actorId: string }) {
  const body = accountReportSchema.parse({ reasonCode: input.reasonCode, reason: input.reason, purchaseEventId: input.purchaseEventId, requestId: input.requestId });
  return db.transaction(async (tx) => {
    // Conservative initial boundary: current business-wide system Owner only.
    const grant = await tx.execute(sql`select 1 from user_business_roles g join roles r on r.id=g.role_id
      where g.user_id=${input.actorId}::uuid and g.business_id=${input.businessId}::uuid and g.branch_id is null
        and g.deleted_at is null and r.business_id=g.business_id and r.is_system and r.name='Owner' and not r.is_deleted
      limit 1`);
    if (!grant.rows.length) throw denied();
    const scoped = await tx.execute(sql`select m.id from loyalty_accounts a join business_customer_memberships m
      on m.customer_id=a.customer_id and m.business_id=a.business_id
      where a.id=${input.accountId}::uuid and a.business_id=${input.businessId}::uuid and not a.is_deleted and not m.is_deleted
        and (a.membership_id is null or a.membership_id=m.id) for share of m`);
    if (!scoped.rows.length) throw missing();
    if (body.purchaseEventId) {
      const evidence = await tx.execute(sql`select 1 from loyalty_purchase_events where id=${body.purchaseEventId}::uuid
        and business_id=${input.businessId}::uuid and loyalty_account_id=${input.accountId}::uuid`);
      if (!evidence.rows.length) throw missing();
    }
    const result = await tx.execute(sql`insert into loyalty_account_reports
      (business_id,account_id,reporter_user_id,request_id,reason_code,reason,purchase_event_id)
      values (${input.businessId}::uuid,${input.accountId}::uuid,${input.actorId}::uuid,${body.requestId}::uuid,${body.reasonCode},${body.reason},${body.purchaseEventId ?? null}::uuid)
      on conflict (business_id,request_id) do nothing returning id,status`);
    const row = result.rows[0] as { id: string; status: string } | undefined;
    if (!row) {
      const prior = await tx.execute(sql`select id,status from loyalty_account_reports where business_id=${input.businessId}::uuid
        and request_id=${body.requestId}::uuid and account_id=${input.accountId}::uuid and reporter_user_id=${input.actorId}::uuid
        and reason_code=${body.reasonCode} and reason=${body.reason} and purchase_event_id is not distinct from ${body.purchaseEventId ?? null}::uuid`);
      const replay = prior.rows[0] as { id: string; status: string } | undefined;
      if (!replay) throw new AppError('Report request conflicts with an existing request.', 409, 'IDEMPOTENCY_CONFLICT');
      return replay;
    }
    // The general audit trail holds only the opaque case ID, never allegations or customer identifiers.
    await createRepositories(tx).auditLog.record({ businessId: input.businessId, actorUserId: input.actorId,
      action: 'loyalty.account_report_submitted', entityType: 'loyalty_account_report', entityId: row.id });
    return row;
  });
}

export async function listAccountReports(db: Database, businessId: string, accountId: string) {
  const repos = createRepositories(db);
  const account = await repos.loyaltyAccounts.findById(accountId, businessId);
  if (!account) throw missing();
  const result = await db.execute(sql`select id,reason_code as "reasonCode",status,created_at as "createdAt",reviewed_at as "reviewedAt"
    from loyalty_account_reports where business_id=${businessId}::uuid and account_id=${accountId}::uuid
    order by created_at desc,id desc limit 50`);
  return result.rows;
}

export async function listOpenAccountReports(db: Database, reviewerId: string) {
  return db.transaction(async (tx) => {
    const result = await tx.execute(sql`select id,business_id as "businessId",reason_code as "reasonCode",created_at as "createdAt"
      from loyalty_account_reports r where status='open' and reporter_user_id<>${reviewerId}::uuid
      and not exists (select 1 from user_business_roles g where g.business_id=r.business_id
        and g.user_id=${reviewerId}::uuid and g.deleted_at is null)
      order by created_at,id limit 50`);
    await createRepositories(tx).auditLog.record({ actorUserId: reviewerId, action: 'loyalty.account_report_queue_viewed',
      entityType: 'loyalty_account_report', metadata: { resultCount: result.rows.length } });
    return result.rows;
  });
}

// A case-specific read, never a global customer lookup or an unrestricted export.
export async function getAccountReportForReview(db: Database, reportId: string, reviewerId: string) {
  return db.transaction(async (tx) => {
    const result = await tx.execute(sql`select id,business_id as "businessId",account_id as "accountId",reason_code as "reasonCode",
      reason,purchase_event_id as "purchaseEventId",status,created_at as "createdAt",reviewed_at as "reviewedAt",review_reason as "reviewReason"
      from loyalty_account_reports r where id=${reportId}::uuid and reporter_user_id<>${reviewerId}::uuid
      and not exists (select 1 from user_business_roles g where g.business_id=r.business_id
        and g.user_id=${reviewerId}::uuid and g.deleted_at is null)`);
    const row = result.rows[0] as ({ businessId: string } & Record<string, unknown>) | undefined;
    if (!row) throw missing();
    await createRepositories(tx).auditLog.record({ businessId: row.businessId, actorUserId: reviewerId,
      action: 'loyalty.account_report_viewed', entityType: 'loyalty_account_report', entityId: reportId });
    return row;
  });
}

export async function reviewAccountReport(db: Database, reportId: string, reviewerId: string, input: ReviewInput) {
  const body = reviewAccountReportSchema.parse(input);
  return db.transaction(async (tx) => {
    const result = await tx.execute(sql`update loyalty_account_reports set status=${body.outcome},review_reason=${body.reason},
      reviewed_by=${reviewerId}::uuid,reviewed_at=now() where id=${reportId}::uuid and status='open'
      and reporter_user_id<>${reviewerId}::uuid and not exists (
        select 1 from user_business_roles g where g.business_id=loyalty_account_reports.business_id
        and g.user_id=${reviewerId}::uuid and g.deleted_at is null)
      returning id,business_id as "businessId",status`);
    const row = result.rows[0] as { id: string; businessId: string; status: string } | undefined;
    if (!row) throw new AppError('Report cannot be reviewed.', 409, 'REPORT_REVIEW_UNAVAILABLE');
    await createRepositories(tx).auditLog.record({ businessId: row.businessId, actorUserId: reviewerId,
      action: 'loyalty.account_report_reviewed', entityType: 'loyalty_account_report', entityId: row.id, metadata: { outcome: row.status } });
    // A review is evidence only. No membership, customer, balance, consent or notification mutation.
    return { id: row.id, status: row.status };
  });
}
