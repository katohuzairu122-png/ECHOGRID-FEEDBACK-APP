import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/client';
import { createRepositories } from '../repositories';
import { AppError } from '../lib/errors';
import { isCustomerLimited } from '../lib/customer-limits';

/**
 * MASTER-02c: customer appeals against platform sanctions. A customer appeals only a sanction recorded against their own account, once per
 * sanction. A platform administrator decides, and never the administrator who imposed the sanction. An overturn is applied through a normal 'lift'
 * entry in the append-only, hash-chained sanction history, and only when the appealed sanction is the restriction currently in force.
 */
export const submitSanctionAppealSchema = z.strictObject({
  sanctionId: z.uuid(),
  statement: z.string().trim().min(10).max(1000),
});
export const decideSanctionAppealSchema = z.strictObject({
  outcome: z.enum(['upheld', 'overturned']),
  reason: z.string().trim().min(1).max(500),
});

const missing = () => new AppError('Appeal not found.', 404, 'NOT_FOUND');

export async function listOwnSanctions(db: Database, customerId: string) {
  const rows = await db.execute(sql`select s.id as "sanctionId", s.action, s.reason, s.created_at as "createdAt",
      a.id as "appealId", a.status as "appealStatus", a.submitted_at as "appealSubmittedAt", a.reviewed_at as "appealReviewedAt", a.review_reason as "appealReviewReason"
    from customer_sanctions s left join customer_sanction_appeals a on a.sanction_id = s.id
    where s.customer_id = ${customerId}::uuid and s.action in ('warning','limit','suspend','ban')
    order by s.chain_seq desc limit 50`);
  return rows.rows;
}

export async function submitSanctionAppeal(db: Database, customerId: string, input: z.infer<typeof submitSanctionAppealSchema>) {
  const body = submitSanctionAppealSchema.parse(input);
  return db.transaction(async (tx) => {
    const sanction = await tx.execute(sql`select id from customer_sanctions where id = ${body.sanctionId}::uuid and customer_id = ${customerId}::uuid
      and action in ('warning','limit','suspend','ban') for update`);
    if (!sanction.rows.length) throw missing();
    const inserted = await tx.execute(sql`insert into customer_sanction_appeals (customer_id, sanction_id, statement)
      values (${customerId}::uuid, ${body.sanctionId}::uuid, ${body.statement}) on conflict (sanction_id) do nothing returning id, status, submitted_at as "submittedAt"`);
    if (!inserted.rows.length) throw new AppError('This sanction has already been appealed.', 409, 'APPEAL_ALREADY_SUBMITTED');
    const row = inserted.rows[0] as { id: string };
    await createRepositories(tx).auditLog.record({ actorUserId: null, action: 'customer.sanction_appeal_submitted', entityType: 'customer_sanction_appeal', entityId: row.id, metadata: { sanctionId: body.sanctionId } });
    return inserted.rows[0];
  });
}

export async function listAppealQueue(db: Database, reviewerId: string) {
  return db.transaction(async (tx) => {
    const rows = await tx.execute(sql`select a.id, a.customer_id as "customerId", s.action, a.submitted_at as "submittedAt"
      from customer_sanction_appeals a join customer_sanctions s on s.id = a.sanction_id
      where a.status = 'submitted' and s.actor_user_id is distinct from ${reviewerId}::uuid order by a.submitted_at, a.id limit 50`);
    await createRepositories(tx).auditLog.record({ actorUserId: reviewerId, action: 'customer.sanction_appeal_queue_viewed', entityType: 'customer_sanction_appeal', metadata: { resultCount: rows.rows.length } });
    return rows.rows;
  });
}

export async function getAppealForReview(db: Database, appealId: string, reviewerId: string) {
  return db.transaction(async (tx) => {
    const rows = await tx.execute(sql`select a.id, a.customer_id as "customerId", a.statement, a.status, a.submitted_at as "submittedAt", a.reviewed_at as "reviewedAt", a.review_reason as "reviewReason", a.lift_id is not null as "liftApplied",
        s.action as "sanctionAction", s.reason as "sanctionReason", s.created_at as "sanctionCreatedAt", s.suspended_until as "suspendedUntil"
      from customer_sanction_appeals a join customer_sanctions s on s.id = a.sanction_id where a.id = ${appealId}::uuid`);
    const row = rows.rows[0] as ({ id: string } & Record<string, unknown>) | undefined;
    if (!row) throw missing();
    await createRepositories(tx).auditLog.record({ actorUserId: reviewerId, action: 'customer.sanction_appeal_viewed', entityType: 'customer_sanction_appeal', entityId: appealId });
    return row;
  });
}

export async function decideSanctionAppeal(db: Database, appealId: string, reviewerId: string, input: z.infer<typeof decideSanctionAppealSchema>) {
  const body = decideSanctionAppealSchema.parse(input);
  return db.transaction(async (tx) => {
    const repos = createRepositories(tx);
    const found = await tx.execute(sql`select a.id, a.customer_id as "customerId", a.status, a.sanction_id as "sanctionId", s.action, s.actor_user_id as "actorUserId"
      from customer_sanction_appeals a join customer_sanctions s on s.id = a.sanction_id where a.id = ${appealId}::uuid for update of a`);
    const row = found.rows[0] as { id: string; customerId: string; status: string; sanctionId: string; action: string; actorUserId: string | null } | undefined;
    if (!row) throw missing();
    if (row.status !== 'submitted') throw new AppError('This appeal has already been decided.', 409, 'APPEAL_ALREADY_DECIDED');
    if (row.actorUserId === reviewerId) throw new AppError('The administrator who applied the sanction cannot decide its appeal.', 409, 'APPEAL_REVIEW_CONFLICT');

    let liftId: string | null = null;
    if (body.outcome === 'overturned' && row.action !== 'warning') {
      const latest = (await tx.execute(sql`select id from customer_sanctions where customer_id = ${row.customerId}::uuid and action <> 'warning' order by chain_seq desc limit 1`)).rows[0] as { id: string } | undefined;
      const customer = await repos.customers.findById(row.customerId);
      const restricted = customer != null && (customer.status !== 'active' || isCustomerLimited(customer));
      if (latest?.id === row.sanctionId && restricted) {
        await repos.customers.setModeration(row.customerId, { status: 'active', suspendedUntil: null, limitedUntil: null });
        const lift = await repos.customerSanctions.record({ customerId: row.customerId, action: 'lift', reason: `Appeal overturned: ${body.reason}`.slice(0, 500), suspendedUntil: null, actorUserId: reviewerId });
        liftId = lift.id;
      }
    }
    await tx.execute(sql`update customer_sanction_appeals set status = ${body.outcome}, reviewed_by = ${reviewerId}::uuid, review_reason = ${body.reason}, reviewed_at = now(), lift_id = ${liftId}::uuid where id = ${appealId}::uuid`);
    await repos.auditLog.record({ actorUserId: reviewerId, action: 'customer.sanction_appeal_decided', entityType: 'customer_sanction_appeal', entityId: appealId, metadata: { outcome: body.outcome, liftApplied: liftId !== null, sanctionId: row.sanctionId } });
    return { id: appealId, status: body.outcome, liftApplied: liftId !== null };
  });
}
