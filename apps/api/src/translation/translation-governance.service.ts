import { sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { AppError } from '../lib/errors';
import {
  BATCH_2_DRAFT_LOCALES, TRANSLATION_ADMIN_ONLY_STATUSES, TRANSLATION_CORRECTION_STATUSES, classifyAllPriorityLocales, getReviewedLocaleRevision, isLegalCorrectionTransition,
  translationNoticeApplies, AI_VALIDATION_RECORDS, COMMUNITY_REVIEW_RECORDS,
  type PriorityLocale, type TranslationCorrectionCreate, type TranslationCorrectionTransition, type TranslationNoticeAck,
} from '@echo-grid-feedback/shared-types';

type Q = Pick<Database, 'execute'>;
type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
const iso = (v: unknown) => new Date(v as string).toISOString();
const notFound = () => new AppError('Correction not found.', 404, 'NOT_FOUND');
const OPEN = ['REPORTED', 'VALIDATION', 'REVIEW', 'APPROVED', 'CORRECTED'] as const;
const openList = sql.raw(OPEN.map((s) => `'${s}'`).join(','));

/** 02C. Records that a signed-in person saw the notice for a language and version. Idempotent; only for a language that actually owes the notice. */
export async function acknowledgeTranslationNotice(db: Q, who: { kind: 'customer' | 'user'; id: string }, ack: TranslationNoticeAck): Promise<{ recorded: boolean }> {
  if (!translationNoticeApplies(ack.locale)) throw new AppError('This language does not carry the translation notice.', 422, 'NOTICE_NOT_APPLICABLE');
  const r = await db.execute(sql`
    insert into translation_notice_acknowledgements (customer_id, user_id, locale, notice_version)
    values (${who.kind === 'customer' ? who.id : null}::uuid, ${who.kind === 'user' ? who.id : null}::uuid, ${ack.locale}, ${ack.noticeVersion})
    on conflict do nothing returning id`);
  return { recorded: r.rows.length > 0 };
}

/** 02E. A proposal for one text in a drafted language. The catalogue is never touched; the revision it was proposed against is taken from the registry, not the caller. */
export async function createTranslationCorrection(db: Database, actorUserId: string, input: TranslationCorrectionCreate) {
  const revision = getReviewedLocaleRevision(input.locale as PriorityLocale);
  if (!revision) throw new AppError('This language has no released revision.', 422, 'NO_RELEASED_REVISION');
  return db.transaction(async (tx) => {
    if (input.qualityReportId) {
      const q = await tx.execute(sql`select 1 from quality_reports where id = ${input.qualityReportId}::uuid`);
      if (q.rows.length === 0) throw new AppError('The report was not found.', 404, 'REPORT_NOT_FOUND');
    }
    const r = await tx.execute(sql`
      insert into translation_corrections (quality_report_id, locale, translation_key, catalogue_revision, proposed_text, created_by_user_id)
      values (${input.qualityReportId ?? null}::uuid, ${input.locale}, ${input.translationKey}, ${revision}, ${input.proposedText}, ${actorUserId}::uuid) returning id`);
    const id = (r.rows[0] as { id: string }).id;
    await tx.execute(sql`insert into translation_correction_events (correction_id, from_status, to_status, actor_user_id) values (${id}::uuid, null, 'REPORTED', ${actorUserId}::uuid)`);
    await tx.execute(sql`
      insert into audit_log (actor_user_id, action, entity_type, entity_id, metadata)
      values (${actorUserId}::uuid, 'translation.correction_created', 'translation_correction', ${id}::uuid, ${JSON.stringify({ locale: input.locale, translationKey: input.translationKey })}::jsonb)`);
    return { id, status: 'REPORTED' as const };
  });
}

type Row = { id: string; quality_report_id: string | null; locale: string; translation_key: string; catalogue_revision: string; proposed_text: string; status: string; created_by_user_id: string | null; approved_by_user_id: string | null; release_reference: string | null; created_at: string; updated_at: string };
const shape = (x: Row) => ({
  id: x.id, qualityReportId: x.quality_report_id, locale: x.locale, translationKey: x.translation_key, catalogueRevision: x.catalogue_revision, proposedText: x.proposed_text,
  status: x.status, releaseReference: x.release_reference, createdAt: iso(x.created_at), updatedAt: iso(x.updated_at),
});

export async function listTranslationCorrections(db: Q, q: { status?: string | undefined; locale?: string | undefined; limit: number; offset: number }) {
  const r = await db.execute(sql`
    select * from translation_corrections
     where (${q.status ?? null}::text is null or status = ${q.status ?? null}) and (${q.locale ?? null}::text is null or locale = ${q.locale ?? null})
     order by created_at desc, id limit ${q.limit + 1} offset ${q.offset}`);
  const rows = (r.rows as Row[]).slice(0, q.limit).map(shape);
  return { rows, hasMore: r.rows.length > q.limit };
}

export async function getTranslationCorrection(db: Q, id: string) {
  const r = await db.execute(sql`select * from translation_corrections where id = ${id}::uuid`);
  const row = r.rows[0] as Row | undefined;
  if (!row) throw notFound();
  const ev = await db.execute(sql`select from_status, to_status, note, created_at from translation_correction_events where correction_id = ${id}::uuid order by created_at, id`);
  return { ...shape(row), events: (ev.rows as Array<Record<string, unknown>>).map((e) => ({ from: (e.from_status as string | null) ?? null, to: e.to_status as string, note: (e.note as string | null) ?? null, at: iso(e.created_at) })) };
}

/**
 * Atomic, audited transition. Approval and release are the platform administrator's; the approver can never be the proposer; a release must be a NEW revision
 * (the language's current registry revision differs from the one the proposal was made against), so a release cannot be recorded without the hash having been regenerated.
 */
export async function transitionTranslationCorrection(db: Database, actor: { userId: string; role: 'support' | 'admin' }, id: string, input: TranslationCorrectionTransition) {
  return db.transaction(async (tx: Tx) => {
    const r = await tx.execute(sql`select * from translation_corrections where id = ${id}::uuid for update`);
    const cur = r.rows[0] as Row | undefined;
    if (!cur) throw notFound();
    if (!isLegalCorrectionTransition(cur.status, input.to)) throw new AppError(`A ${cur.status} correction cannot move to ${input.to}.`, 409, 'ILLEGAL_TRANSITION');
    if ((TRANSLATION_ADMIN_ONLY_STATUSES as readonly string[]).includes(input.to) && actor.role !== 'admin') throw new AppError('Only a platform administrator can do this.', 403, 'ADMIN_ONLY');
    if (input.to === 'APPROVED' && cur.created_by_user_id !== null && cur.created_by_user_id === actor.userId) throw new AppError('The proposer cannot approve their own correction.', 409, 'APPROVER_MUST_DIFFER');
    if (input.to === 'RELEASED' && getReviewedLocaleRevision(cur.locale as PriorityLocale) === cur.catalogue_revision) {
      throw new AppError('The catalogue revision of this language has not changed since the proposal; release the governed change first.', 409, 'REVISION_NOT_REGENERATED');
    }
    await tx.execute(sql`
      update translation_corrections set status = ${input.to}, updated_at = now(), release_reference = ${input.to === 'RELEASED' ? input.releaseReference! : null},
             approved_by_user_id = ${input.to === 'APPROVED' ? actor.userId : null}::uuid
       where id = ${id}::uuid`);
    await tx.execute(sql`insert into translation_correction_events (correction_id, from_status, to_status, actor_user_id, note) values (${id}::uuid, ${cur.status}, ${input.to}, ${actor.userId}::uuid, ${input.note ?? null})`);
    await tx.execute(sql`
      insert into audit_log (actor_user_id, action, entity_type, entity_id, metadata)
      values (${actor.userId}::uuid, 'translation.correction_transitioned', 'translation_correction', ${id}::uuid, ${JSON.stringify({ from: cur.status, to: input.to, locale: cur.locale })}::jsonb)`);
    return { id, status: input.to };
  });
}

/**
 * 02F. Read-only readiness of the 12 drafted languages: the derived class and its basis, the recorded revision, how many validation and community records exist
 * (none today), and the open correction and translation-report counts. Derived from code and counts only: no text, no reporter.
 */
export async function translationGovernanceOverview(db: Q) {
  const corr = await db.execute(sql`select locale, count(*)::int as n from translation_corrections where status in (${openList}) group by locale`);
  const reports = await db.execute(sql`
    select locale, count(*)::int as n from quality_reports
     where category in ('WRONG_TRANSLATION','SPELLING_ERROR','UNCLEAR_WORDING') and status in ('SUBMITTED','TRIAGED','UNDER_REVIEW','IN_PROGRESS','REOPENED') group by locale`);
  const byLocale = (rows: Array<Record<string, unknown>>) => new Map(rows.map((x) => [x.locale as string, x.n as number]));
  const c = byLocale(corr.rows as never), p = byLocale(reports.rows as never);
  const classes = classifyAllPriorityLocales();
  return {
    languages: BATCH_2_DRAFT_LOCALES.map((locale) => {
      const k = classes.find((x) => x.locale === locale);
      return { locale, class: k?.class ?? null, basis: k?.basis ?? null, revision: k?.revision ?? null, openCorrections: c.get(locale) ?? 0, openTextReports: p.get(locale) ?? 0 };
    }),
    evidence: { aiValidationRecords: AI_VALIDATION_RECORDS.length, communityReviewRecords: COMMUNITY_REVIEW_RECORDS.length },
    statuses: TRANSLATION_CORRECTION_STATUSES,
  };
}
