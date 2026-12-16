import { sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { AppError } from '../lib/errors';
import {
  QUALITY_ANONYMOUS_HOURLY_CAP, QUALITY_CONFIDENTIAL_CATEGORY, QUALITY_DAILY_REPORT_CAP, QUALITY_REPORT_RETENTION_DAYS,
  type QualityReportInput, type QualityReporterRole,
} from '@echo-grid-feedback/shared-types';

export type QualityReporter =
  | { kind: 'customer'; id: string; role: 'customer' }
  | { kind: 'user'; id: string; role: Exclude<QualityReporterRole, 'customer' | 'anonymous'> };

export type SubmittedReport = { id: string; status: 'SUBMITTED'; duplicate: boolean; createdAt: string };

/** Hash of the content that makes two reports "the same": category, route, locale, key and the description with case and spacing removed. */
export async function qualityDedupeKey(input: QualityReportInput): Promise<string> {
  const normal = input.description.toLowerCase().replace(/\s+/g, ' ').trim();
  const material = [input.category, input.context.route, input.context.locale, input.context.translationKey ?? '', normal].join('\u0001');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(material));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Stores one report. Order matters and is the whole abuse model: the vulnerability category is refused first (it never reaches this table), then the
 * per-reporter daily cap, then an idempotent insert against the open-report unique index so a repeat returns the existing report instead of a second row.
 * The role, reporter and timestamps come from the server; the body supplies only the closed contract.
 */
export async function submitQualityReport(db: Pick<Database, 'execute'>, reporter: QualityReporter, input: QualityReportInput): Promise<SubmittedReport> {
  if (input.category === QUALITY_CONFIDENTIAL_CATEGORY) {
    throw new AppError('Security reports use the confidential path.', 422, 'USE_CONFIDENTIAL_PATH');
  }
  const customerId = reporter.kind === 'customer' ? reporter.id : null;
  const userId = reporter.kind === 'user' ? reporter.id : null;

  const recent = await db.execute(sql`
    select count(*)::int as n from quality_reports
     where created_at > now() - interval '24 hours'
       and ((${customerId}::uuid is not null and reporter_customer_id = ${customerId}::uuid)
         or (${userId}::uuid is not null and reporter_user_id = ${userId}::uuid))`);
  if (Number((recent.rows[0] as { n: number }).n) >= QUALITY_DAILY_REPORT_CAP) {
    throw new AppError('Daily report limit reached. Please try again tomorrow.', 429, 'REPORT_LIMIT_REACHED');
  }

  const dedupeKey = await qualityDedupeKey(input);
  const c = input.context;
  const inserted = await db.execute(sql`
    insert into quality_reports (reporter_customer_id, reporter_user_id, reporter_role, category, description, route, locale, app_version,
                                 catalogue_revision, translation_key, device_category, dedupe_key, expires_at)
    values (${customerId}::uuid, ${userId}::uuid, ${reporter.role}, ${input.category}, ${input.description}, ${c.route}, ${c.locale}, ${c.appVersion ?? null},
            ${c.catalogueRevision ?? null}, ${c.translationKey ?? null}, ${c.deviceCategory}, ${dedupeKey},
            now() + make_interval(days => ${QUALITY_REPORT_RETENTION_DAYS}))
    on conflict do nothing
    returning id, created_at`);
  if (inserted.rows.length > 0) {
    const row = inserted.rows[0] as { id: string; created_at: string | Date };
    return { id: row.id, status: 'SUBMITTED', duplicate: false, createdAt: new Date(row.created_at).toISOString() };
  }
  const existing = await db.execute(sql`
    select id, created_at from quality_reports
     where dedupe_key = ${dedupeKey}
       and ((${customerId}::uuid is not null and reporter_customer_id = ${customerId}::uuid) or (${userId}::uuid is not null and reporter_user_id = ${userId}::uuid))
       and status in ('SUBMITTED','TRIAGED','UNDER_REVIEW','IN_PROGRESS','REOPENED')
     order by created_at desc limit 1`);
  const row = existing.rows[0] as { id: string; created_at: string | Date } | undefined;
  if (!row) throw new AppError('Could not record the report. Please try again.', 409, 'REPORT_CONFLICT');
  return { id: row.id, status: 'SUBMITTED', duplicate: true, createdAt: new Date(row.created_at).toISOString() };
}

/**
 * QUALITY-01 batch 6: an anonymous report (signed-out visitor on a public page). No identity of any kind is stored or derived: no reporter id, no address, no
 * cookie, no contact detail. Because nothing identifies the sender, abuse is bounded three ways: the per-source rate limit on the route, a global hourly
 * circuit breaker here (counted from the table itself), and the open-report content dedupe (an identical open report is answered, not duplicated).
 * The response never reveals another report: it says only whether the content already exists.
 */
export async function submitAnonymousQualityReport(db: Pick<Database, 'execute'>, input: QualityReportInput): Promise<{ duplicate: boolean }> {
  if (input.category === QUALITY_CONFIDENTIAL_CATEGORY) {
    throw new AppError('Security reports use the confidential path.', 422, 'USE_CONFIDENTIAL_PATH');
  }
  const recent = await db.execute(sql`
    select count(*)::int as n from quality_reports where reporter_role = 'anonymous' and created_at > now() - interval '1 hour'`);
  if (Number((recent.rows[0] as { n: number }).n) >= QUALITY_ANONYMOUS_HOURLY_CAP) {
    throw new AppError('Reports are temporarily limited. Please try again later.', 429, 'REPORT_LIMIT_REACHED');
  }
  const dedupeKey = await qualityDedupeKey(input);
  const c = input.context;
  const inserted = await db.execute(sql`
    insert into quality_reports (reporter_customer_id, reporter_user_id, reporter_role, category, description, route, locale, app_version,
                                 catalogue_revision, translation_key, device_category, dedupe_key, expires_at)
    values (null, null, 'anonymous', ${input.category}, ${input.description}, ${c.route}, ${c.locale}, ${c.appVersion ?? null},
            ${c.catalogueRevision ?? null}, ${c.translationKey ?? null}, ${c.deviceCategory}, ${dedupeKey},
            now() + make_interval(days => ${QUALITY_REPORT_RETENTION_DAYS}))
    on conflict do nothing
    returning id`);
  return { duplicate: inserted.rows.length === 0 };
}

/** The reporter's role for a staff-plane session: a cashier token, a platform staff member (platform role set) or ordinary business staff. */
export async function resolveStaffReporterRole(db: Pick<Database, 'execute'>, userId: string, cashier: boolean): Promise<Exclude<QualityReporterRole, 'customer' | 'anonymous'>> {
  if (cashier) return 'cashier';
  const r = await db.execute(sql`select platform_role from users where id = ${userId}::uuid limit 1`);
  const role = (r.rows[0] as { platform_role: string | null } | undefined)?.platform_role ?? null;
  return role ? 'platform_staff' : 'business_staff';
}
