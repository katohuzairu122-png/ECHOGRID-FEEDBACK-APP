import { sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { AppError } from '../lib/errors';
import {
  QUALITY_OPEN_STATUSES, QUALITY_REPORTER_REOPEN_FROM, QUALITY_REPORTER_REOPEN_WINDOW_DAYS, isLegalQualityTransition,
  type QualityReportStatus, type QualityTransitionInput,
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
    select id, category, status, reporter_role, locale, route, translation_key, left(description, 240) as excerpt, device_category,
           created_at, updated_at, duplicate_of_id
      from quality_reports
     where (${q.status ?? null}::text is null or status = ${q.status ?? null})
       and (${q.category ?? null}::text is null or category = ${q.category ?? null})
       and (${q.locale ?? null}::text is null or locale = ${q.locale ?? null})
     order by created_at desc, id
     limit ${q.limit + 1} offset ${q.offset}`);
  const rows = (r.rows as Array<Record<string, unknown>>).slice(0, q.limit).map((x) => ({
    id: x.id as string, category: x.category as string, status: x.status as string, reporterRole: x.reporter_role as string, locale: x.locale as string,
    route: x.route as string, translationKey: (x.translation_key as string | null) ?? null, excerpt: x.excerpt as string, deviceCategory: x.device_category as string,
    createdAt: iso(x.created_at), updatedAt: iso(x.updated_at), duplicateOfId: (x.duplicate_of_id as string | null) ?? null,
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
  return {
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

type Locked = { status: QualityReportStatus; reporter_customer_id: string | null; reporter_user_id: string | null; category: string; updated_at: string };
async function lock(tx: Tx, id: string): Promise<Locked> {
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
