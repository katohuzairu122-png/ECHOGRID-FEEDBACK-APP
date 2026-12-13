import { z } from 'zod';
import { sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { AppError } from '../lib/errors';
import { createRepositories } from '../repositories';

export const ticketInput = z.strictObject({
  requestId: z.uuid(),
  category: z.enum(['technical_issue','loyalty_issue','business_conduct','account_help','other']),
  businessId: z.uuid().optional(),
  traceId: z.uuid().optional(),
});
export const transitionInput = z.strictObject({ next: z.enum(['triaged','escalated','resolved']), expectedRevision: z.number().int().min(0).max(3) });
type TicketInput = z.infer<typeof ticketInput>;
type Status = 'open' | 'triaged' | 'escalated' | 'resolved';
export function canTransition(from: string, to: string): boolean {
  return (from === 'open' && to === 'triaged') || (from === 'triaged' && (to === 'escalated' || to === 'resolved')) || (from === 'escalated' && to === 'resolved');
}
export function incidentProjection(row: { id: string; category: string; status: string; traceId: string | null }) {
  return { caseId: row.id, category: row.category, status: row.status, reportedTraceId: row.traceId, traceVerified: false as const };
}
const missing = () => new AppError('Case unavailable.', 404, 'SUPPORT_CASE_NOT_FOUND');
const conflict = () => new AppError('Case request conflict.', 409, 'SUPPORT_CASE_CONFLICT');
type Actor = { kind: 'customer' | 'business'; id: string };
type TicketRow = { id: string; category: string; status: Status; revision: number; traceId: string | null; createdAt: Date };
/** Synthetic-only until approved retention, durable migration, grants and acceptance. No arbitrary text or uploaded evidence. */
export async function submitSupportTicket(db: Database, actor: Actor, input: TicketInput) {
  const body = ticketInput.parse(input);
  if (body.category === 'business_conduct' && (!body.businessId || actor.kind !== 'customer')) throw new AppError('Business complaint requires a customer membership.', 400, 'INVALID_SUPPORT_CASE');
  return db.transaction(async (tx) => {
    if (actor.kind === 'business') {
      if (!body.businessId) throw missing();
      const grant = await tx.execute(sql`select 1 from user_business_roles g join roles r on r.id=g.role_id
        where g.user_id=${actor.id}::uuid and g.business_id=${body.businessId}::uuid and g.branch_id is null and g.deleted_at is null and r.business_id=g.business_id and r.is_system and r.name='Owner' and not r.is_deleted limit 1`);
      if (!grant.rows.length) throw missing();
    } else if (body.businessId) {
      const member = await tx.execute(sql`select 1 from business_customer_memberships where customer_id=${actor.id}::uuid and business_id=${body.businessId}::uuid limit 1`);
      if (!member.rows.length) throw missing();
    }
    const inserted = await tx.execute(sql`insert into gov_eng_support_cases
      (source_kind,actor_id,request_id,business_id,category,trace_id)
      values (${actor.kind},${actor.id}::uuid,${body.requestId}::uuid,${body.businessId ?? null}::uuid,${body.category},${body.traceId ?? null}::uuid)
      on conflict(source_kind,actor_id,request_id) do nothing returning id,category,status,trace_id as "traceId",revision,created_at as "createdAt"`);
    const row = inserted.rows[0] as TicketRow | undefined;
    if (row) {
      await tx.execute(sql`insert into gov_eng_support_case_events (case_id,revision,from_status,to_status) values (${row.id}::uuid,0,null,'open')`);
      return row;
    }
    const prior = await tx.execute(sql`select id,category,status,trace_id as "traceId",revision,created_at as "createdAt" from gov_eng_support_cases
      where source_kind=${actor.kind} and actor_id=${actor.id}::uuid and request_id=${body.requestId}::uuid
      and category=${body.category} and business_id is not distinct from ${body.businessId ?? null}::uuid and trace_id is not distinct from ${body.traceId ?? null}::uuid`);
    const replay = prior.rows[0] as TicketRow | undefined;
    if (!replay) throw conflict();
    return replay;
  });
}
export async function ownSupportTicket(db: Database, actor: Actor, id: string, businessId?: string) {
  const result = await db.execute(sql`select id,category,status,trace_id as "traceId",revision,created_at as "createdAt" from gov_eng_support_cases
    where id=${id}::uuid and source_kind=${actor.kind} and actor_id=${actor.id}::uuid
    and (${actor.kind}='customer' or (business_id=${businessId ?? null}::uuid and exists (
      select 1 from user_business_roles g join roles r on r.id=g.role_id where g.user_id=${actor.id}::uuid and g.business_id=gov_eng_support_cases.business_id
      and g.branch_id is null and g.deleted_at is null and r.business_id=g.business_id and r.is_system and r.name='Owner' and not r.is_deleted)))`);
  const row = result.rows[0] as TicketRow | undefined;
  if (!row) throw missing();
  return row;
}
/** Bounded, reporter-scoped history. No other actor IDs or internal notes. */
export async function ownSupportHistory(db: Database, actor: Actor, id: string, businessId?: string) {
  return db.transaction(async (tx) => {
    const ticket = await tx.execute(sql`select id from gov_eng_support_cases
      where id=${id}::uuid and source_kind=${actor.kind} and actor_id=${actor.id}::uuid
      and (${actor.kind}='customer' or (business_id=${businessId ?? null}::uuid and exists (
        select 1 from user_business_roles g join roles r on r.id=g.role_id where g.user_id=${actor.id}::uuid and g.business_id=gov_eng_support_cases.business_id
        and g.branch_id is null and g.deleted_at is null and r.business_id=g.business_id and r.is_system and r.name='Owner' and not r.is_deleted)))`);
    if (!ticket.rows.length) throw missing();
    const events = await tx.execute(sql`select revision,from_status as "from",to_status as "to",created_at as "createdAt" from gov_eng_support_case_events
      where case_id=${id}::uuid order by revision limit 4`);
    return events.rows;
  });
}

/** Reporter list is deliberately scoped; no global participant search. */
export async function listOwnSupportTickets(db: Database, actor: Actor, businessId?: string) {
  const result = await db.execute(sql`select id,category,status,revision,trace_id as "traceId",created_at as "createdAt"
    from gov_eng_support_cases where source_kind=${actor.kind} and actor_id=${actor.id}::uuid
    and (${actor.kind}='customer' or (business_id=${businessId ?? null}::uuid and exists (
      select 1 from user_business_roles g join roles r on r.id=g.role_id where g.user_id=${actor.id}::uuid and g.business_id=gov_eng_support_cases.business_id
      and g.branch_id is null and g.deleted_at is null and r.business_id=g.business_id and r.is_system and r.name='Owner' and not r.is_deleted)))
    order by created_at desc,id desc limit 50`);
  return result.rows;
}
// No reporter identity or business identifiers in the engineering handoff. Claimed trace IDs are not proof.
const independent = (reviewer: string) => sql`not (source_kind='business' and actor_id=${reviewer}::uuid)
  and not exists(select 1 from user_business_roles g where g.user_id=${reviewer}::uuid and g.business_id=gov_eng_support_cases.business_id and g.deleted_at is null)`;
export async function listSupportQueue(db: Database, reviewer: string) {
  return db.transaction(async (tx) => {
    const result = await tx.execute(sql`select id,category,status,trace_id as "traceId",revision,created_at as "createdAt" from gov_eng_support_cases
      where status<>'resolved' and ${independent(reviewer)} order by created_at,id limit 50`);
    await createRepositories(tx).auditLog.record({ actorUserId: reviewer, action: 'support.queue_viewed', entityType: 'support_case', metadata: { resultCount: result.rows.length } });
    return result.rows;
  });
}
export async function advanceSupportTicket(db: Database, reviewer: string, id: string, next: string, expectedRevision: number) {
  const to = transitionInput.parse({ next, expectedRevision }).next;
  return db.transaction(async (tx) => {
    const current = await tx.execute(sql`select id,status,revision from gov_eng_support_cases where id=${id}::uuid and ${independent(reviewer)} for update`);
    const row = current.rows[0] as { status: string; revision: number } | undefined;
    if (!row) throw missing();
    if (row.revision !== expectedRevision || !canTransition(row.status, to)) throw conflict();
    const updated = await tx.execute(sql`update gov_eng_support_cases set status=${to},revision=revision+1,updated_at=now()
      where id=${id}::uuid and revision=${expectedRevision} and ${independent(reviewer)} returning id,category,status,revision,trace_id as "traceId"`);
    const result = updated.rows[0] as TicketRow | undefined;
    if (!result) throw conflict();
    await tx.execute(sql`insert into gov_eng_support_case_events (case_id,revision,from_status,to_status) values (${id}::uuid,${result.revision},${row.status},${to})`);
    await createRepositories(tx).auditLog.record({ actorUserId: reviewer, action: 'support.case_transitioned', entityType: 'support_case', entityId: id, metadata: { from: row.status, to } });
    return { ...incidentProjection(result), revision: result.revision };
  });
}
