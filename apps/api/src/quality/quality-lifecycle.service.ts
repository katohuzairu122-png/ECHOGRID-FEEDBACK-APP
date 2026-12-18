import { sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { AppError } from '../lib/errors';
import {
  QUALITY_OPEN_STATUSES, QUALITY_REPORTER_REOPEN_FROM, QUALITY_REPORTER_REOPEN_WINDOW_DAYS, isLegalQualityTransition,
  type QualityReportStatus, type QualityTransitionInput, type QualityHandlingInput,
} from '@echo-grid-feedback/shared-types';

type Q = Pick<Database, 'execute'>;
export type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
const iso = (v: unknown) => new Date(v as string).toISOString();
const notFound = () => new AppError('Report not found.', 404, 'NOT_FOUND');
const openList = sql.raw(QUALITY_OPEN_STATUSES.map((s) => `'${s}'`).join(','));

export type QueueQuery = { status?: string | undefined; category?: string | undefined; locale?: string | undefined; limit: number; offset: number };

/** Staff queue. The reporter is NEVER identified: only the role. The text is cut to an excerpt; the full text is on the detail view. */
export async function listQualityQueue(db: Q, q: QueueQuery) {
  const r = await db.execute(sql`
    select r.id, r.category, r.status, r.reporter_role, r.locale, r.route, r.translation_key, left(r.description, 240) as excerpt, r.device_category,
           r.created_at, r.updated_at, r.duplicate_of_id,
           coalesce(h.priority, 'NORMAL') as priority, h.assignee_user_id, (h.escalated_at is not null) as escalated, coalesce(h.legal_hold, false) as legal_hold
      from quality_reports r left join quality_report_handling h on h.report_id = r.id
     where (${q.status ?? null}::text is null or r.status = ${q.status ?? null})
       and (${q.category ?? null}::text is null or r.category = ${q.category ?? null})
       and (${q.locale ?? null}::text is null or r.locale = ${q.locale ?? null})
     order by (h.escalated_at is not null) desc, case coalesce(h.priority,'NORMAL') when 'URGENT' then 0 when 'HIGH' then 1 when 'NORMAL' then 2 else 3 end, r.created_at desc, r.id
     limit ${q.limit + 1} offset ${q.offset}`);
  const rows = (r.rows as Array<Record<string, unknown>>).slice(0, q.limit).map((x) => ({
    id: x.id as string, category: x.category as string, status: x.status as string, reporterRole: x.reporter_role as string, locale: x.locale as string,
    route: x.route as string, translationKey: (x.translation_key as string | null) ?? null, excerpt: x.excerpt as string, deviceCategory: x.device_category as string,
    createdAt: iso(x.created_at), updatedAt: iso(x.updated_at), duplicateOfId: (x.duplicate_of_id as string | null) ?? null,
    priority: x.priority as string, assigneeUserId: (x.assignee_user_id as string | null) ?? null, escalated: x.escalated === true, legalHold: x.legal_hold === true,
  }));
  return { items: rows, hasMore: r.rows.length > q.limit };
}

/** Counts only, by status and by category (open reports) for the workspace header. */
export async function qualitySummary(db: Q) {
  const byStatus = await db.execute(sql`select status, count(*)::int as n from quality_reports group by status`);
  const byCategory = await db.execute(sql`select category, count(*)::int as n from quality_reports where status in (${openList}) group by category`);
  const oldest = await db.execute(sql`select min(created_at) as t from quality_reports where status in ('SUBMITTED','REOPENED')`);
  return {
    byStatus: Object.fromEntries((byStatus.rows as Array<{ status: string; n: number }>).map((x) => [x.status, Number(x.n)])),
    openByCategory: Object.fromEntries((byCategory.rows as Array<{ category: string; n: number }>).map((x) => [x.category, Number(x.n)])),
    oldestUntriagedAt: (oldest.rows[0] as { t: string | null }).t ? iso((oldest.rows[0] as { t: string }).t) : null,
  };
}

/** Full report and its history for staff. Internal notes are included here and nowhere that a reporter can read. */
export async function getQualityReport(db: Q, id: string) {
  const r = await db.execute(sql`
    select id, category, status, reporter_role, description, route, locale, app_version, catalogue_revision, translation_key, device_category,
           created_at, updated_at, expires_at, duplicate_of_id, public_message from quality_reports where id = ${id}::uuid`);
  const x = r.rows[0] as Record<string, unknown> | undefined;
  if (!x) throw notFound();
  const ev = await db.execute(sql`
    select id, from_status, to_status, actor_kind, actor_user_id, note, public_message, created_at
      from quality_report_events where report_id = ${id}::uuid order by created_at, id`);
  const hr = await db.execute(sql`select priority, assignee_user_id, escalated_at, retention_class, legal_hold from quality_report_handling where report_id = ${id}::uuid`);
  const h = hr.rows[0] as Record<string, unknown> | undefined;
  const au = await db.execute(sql`select actor_user_id, action, metadata, created_at from audit_log where entity_type = 'quality_report' and entity_id = ${id}::uuid and action = 'quality.report_handled' order by created_at, id`);
  return {
    handling: {
      priority: (h?.priority as string | undefined) ?? 'NORMAL', assigneeUserId: (h?.assignee_user_id as string | null | undefined) ?? null,
      escalatedAt: h?.escalated_at ? iso(h.escalated_at) : null, retentionClass: (h?.retention_class as string | undefined) ?? 'STANDARD', legalHold: h?.legal_hold === true,
      history: (au.rows as Array<Record<string, unknown>>).map((a) => ({ actorUserId: (a.actor_user_id as string | null) ?? null, changes: a.metadata, at: iso(a.created_at) })),
    },
    id: x.id as string, category: x.category as string, status: x.status as string, reporterRole: x.reporter_role as string, description: x.description as string,
    route: x.route as string, locale: x.locale as string, appVersion: (x.app_version as string | null) ?? null, catalogueRevision: (x.catalogue_revision as string | null) ?? null,
    translationKey: (x.translation_key as string | null) ?? null, deviceCategory: x.device_category as string, createdAt: iso(x.created_at), updatedAt: iso(x.updated_at),
    expiresAt: iso(x.expires_at), duplicateOfId: (x.duplicate_of_id as string | null) ?? null, publicMessage: (x.public_message as string | null) ?? null,
    events: (ev.rows as Array<Record<string, unknown>>).map((e) => ({
      id: e.id as string, fromStatus: (e.from_status as string | null) ?? null, toStatus: e.to_status as string, actorKind: e.actor_kind as string,
      actorUserId: (e.actor_user_id as string | null) ?? null, note: (e.note as string | null) ?? null, publicMessage: (e.public_message as string | null) ?? null, createdAt: iso(e.created_at),
    })),
  };
}

export type Locked = { status: QualityReportStatus; reporter_customer_id: string | null; reporter_user_id: string | null; category: string; updated_at: string };
export async function lock(tx: Tx, id: string): Promise<Locked> {
  const r = await tx.execute(sql`select status, reporter_customer_id, reporter_user_id, category, updated_at from quality_reports where id = ${id}::uuid for update`);
  if (!r.rows[0]) throw notFound();
  return r.rows[0] as unknown as Locked;
}
const isUniqueViolation = (e: unknown): boolean => {
  const cause = (e as { cause?: { code?: string }; code?: string });
  return cause?.cause?.code === '23505' || cause?.code === '23505';
};

/**
 * One staff transition, atomically: row lock, legality, the verification and duplicate rules, the update, the append-only event and the audit row all in
 * one transaction. The audit row records the move and the category only: never the text, never the reporter.
 */
export async function transitionQualityReport(db: Database, actorUserId: string, id: string, input: QualityTransitionInput) {
  try {
    return await db.transaction(async (tx) => {
      const cur = await lock(tx, id);
      if (!isLegalQualityTransition(cur.status, input.to)) throw new AppError(`A ${cur.status} report cannot move to ${input.to}.`, 409, 'ILLEGAL_TRANSITION');
      if (input.to === 'VERIFIED') {
        const resolver = await tx.execute(sql`select actor_user_id from quality_report_events where report_id = ${id}::uuid and to_status = 'RESOLVED' order by created_at desc, id desc limit 1`);
        const by = (resolver.rows[0] as { actor_user_id: string | null } | undefined)?.actor_user_id ?? null;
        if (by !== null && by === actorUserId) throw new AppError('Verification must be done by someone other than the person who resolved the report.', 409, 'VERIFIER_MUST_DIFFER');
      }
      if (input.to === 'DUPLICATE') {
        const target = await tx.execute(sql`select status from quality_reports where id = ${input.duplicateOfId!}::uuid`);
        const t = target.rows[0] as { status: string } | undefined;
        if (!t || input.duplicateOfId === id) throw new AppError('The report it duplicates was not found.', 404, 'DUPLICATE_TARGET_NOT_FOUND');
        if (t.status === 'DUPLICATE') throw new AppError('Point to the original report, not to another duplicate.', 409, 'DUPLICATE_CHAIN');
      }
      const keepLink = input.to === 'DUPLICATE' ? input.duplicateOfId! : null;
      await tx.execute(sql`
        update quality_reports set status = ${input.to}, updated_at = now(), duplicate_of_id = ${keepLink}::uuid,
               public_message = coalesce(${input.publicMessage ?? null}, public_message)
         where id = ${id}::uuid`);
      await tx.execute(sql`
        insert into quality_report_events (report_id, from_status, to_status, actor_kind, actor_user_id, note, public_message)
        values (${id}::uuid, ${cur.status}, ${input.to}, 'staff', ${actorUserId}::uuid, ${input.note ?? null}, ${input.publicMessage ?? null})`);
      await tx.execute(sql`
        insert into audit_log (actor_user_id, action, entity_type, entity_id, metadata)
        values (${actorUserId}::uuid, 'quality.report_transitioned', 'quality_report', ${id}::uuid,
                ${JSON.stringify({ from: cur.status, to: input.to, category: cur.category, hasPublicMessage: input.publicMessage !== undefined })}::jsonb)`);
      return { id, status: input.to };
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new AppError('An identical open report from the same reporter already exists.', 409, 'REOPEN_CONFLICT');
    throw e;
  }
}

export type Reporter = { kind: 'customer' | 'user'; id: string };
const ownerFilter = (r: Reporter) => (r.kind === 'customer' ? sql`reporter_customer_id = ${r.id}::uuid` : sql`reporter_user_id = ${r.id}::uuid`);

/** The reporter's own reports. Only the category, the status, dates and the latest PUBLIC message: no internal note, no staff identity, no other person's report. */
export async function listOwnQualityReports(db: Q, who: Reporter) {
  const r = await db.execute(sql`
    select id, category, status, created_at, updated_at, public_message,
           (status in (${sql.raw(QUALITY_REPORTER_REOPEN_FROM.map((s) => `'${s}'`).join(','))}) and updated_at > now() - make_interval(days => ${QUALITY_REPORTER_REOPEN_WINDOW_DAYS})) as can_reopen
      from quality_reports where ${ownerFilter(who)} order by created_at desc limit 100`);
  return (r.rows as Array<Record<string, unknown>>).map((x) => ({
    id: x.id as string, category: x.category as string, status: x.status as string, createdAt: iso(x.created_at), updatedAt: iso(x.updated_at),
    publicMessage: (x.public_message as string | null) ?? null, canReopen: x.can_reopen === true,
  }));
}

/** The reporter reopens their own RESOLVED or CLOSED report within the window. A report that is not theirs is simply "not found". */
export async function reopenOwnQualityReport(db: Database, who: Reporter, id: string, note: string) {
  try {
    return await db.transaction(async (tx) => {
      const cur = await lock(tx, id);
      const mine = who.kind === 'customer' ? cur.reporter_customer_id === who.id : cur.reporter_user_id === who.id;
      if (!mine) throw notFound();
      if (!QUALITY_REPORTER_REOPEN_FROM.includes(cur.status)) throw new AppError('This report cannot be reopened.', 409, 'ILLEGAL_TRANSITION');
      const ageDays = (Date.now() - new Date(cur.updated_at).getTime()) / 86_400_000;
      if (ageDays > QUALITY_REPORTER_REOPEN_WINDOW_DAYS) throw new AppError('The reopening period has ended.', 409, 'REOPEN_WINDOW_ENDED');
      await tx.execute(sql`update quality_reports set status = 'REOPENED', updated_at = now(), duplicate_of_id = null where id = ${id}::uuid`);
      await tx.execute(sql`
        insert into quality_report_events (report_id, from_status, to_status, actor_kind, actor_user_id, actor_customer_id, note)
        values (${id}::uuid, ${cur.status}, 'REOPENED', 'reporter', ${who.kind === 'user' ? who.id : null}::uuid, ${who.kind === 'customer' ? who.id : null}::uuid, ${note})`);
      return { id, status: 'REOPENED' as const };
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new AppError('You already have an identical open report.', 409, 'REOPEN_CONFLICT');
    throw e;
  }
}

/**
 * MASTER-05: assignment, priority, escalation, retention class and legal hold, atomically under the report's row lock, with an audit row that names the
 * changed fields and the internal reason, never the report text or the reporter. The assignee must be an active support or admin user. Escalation is
 * one-way (it cannot be withdrawn here); a legal hold may be released but only with a reason, and the release is audited.
 */
export async function handleQualityReport(db: Database, actorUserId: string, id: string, input: QualityHandlingInput) {
  return db.transaction(async (tx) => {
    const cur = await lock(tx, id);
    if (input.assigneeUserId) {
      const a = await tx.execute(sql`select 1 from users where id = ${input.assigneeUserId}::uuid and status = 'active' and platform_role in ('support','admin')`);
      if (!a.rows[0]) throw new AppError('The assignee must be an active support or admin user.', 422, 'ASSIGNEE_INVALID');
    }
    await tx.execute(sql`insert into quality_report_handling (report_id) values (${id}::uuid) on conflict (report_id) do nothing`);
    const before = (await tx.execute(sql`select priority, assignee_user_id, escalated_at, retention_class, legal_hold from quality_report_handling where report_id = ${id}::uuid for update`)).rows[0] as Record<string, unknown>;
    const next = {
      priority: input.priority ?? (before.priority as string),
      assignee: input.assigneeUserId === undefined ? ((before.assignee_user_id as string | null) ?? null) : input.assigneeUserId,
      escalated: before.escalated_at !== null || input.escalate === true,
      cls: input.retentionClass ?? (before.retention_class as string),
      hold: input.legalHold ?? (before.legal_hold === true),
    };
    if (input.escalate === false) throw new AppError('Escalation cannot be withdrawn.', 409, 'ESCALATION_IRREVERSIBLE');
    if (before.retention_class === 'EVIDENCE' && next.cls !== 'EVIDENCE') throw new AppError('Evidence classification cannot be lowered.', 409, 'EVIDENCE_IRREVERSIBLE');
    await tx.execute(sql`
      update quality_report_handling set priority = ${next.priority}, assignee_user_id = ${next.assignee}::uuid,
             escalated_at = case when ${next.escalated} then coalesce(escalated_at, now()) else null end,
             retention_class = ${next.cls}, legal_hold = ${next.hold}, updated_at = now()
       where report_id = ${id}::uuid`);
    const changed = [
      next.priority !== before.priority && 'priority', next.assignee !== ((before.assignee_user_id as string | null) ?? null) && 'assignee',
      next.escalated !== (before.escalated_at !== null) && 'escalation', next.cls !== before.retention_class && 'retentionClass', next.hold !== (before.legal_hold === true) && 'legalHold',
    ].filter(Boolean);
    if (changed.length === 0) return { id, changed: [] as string[] };
    await tx.execute(sql`
      insert into audit_log (actor_user_id, action, entity_type, entity_id, metadata)
      values (${actorUserId}::uuid, 'quality.report_handled', 'quality_report', ${id}::uuid,
              ${JSON.stringify({ changed, priority: next.priority, assigneeUserId: next.assignee, escalated: next.escalated, retentionClass: next.cls, legalHold: next.hold, category: cur.category, reason: input.reason ?? null })}::jsonb)`);
    return { id, changed: changed as string[] };
  });
}
