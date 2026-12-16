import { pgTable, uuid, text, timestamp, index, uniqueIndex, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { customers } from './customers';
import { users } from './users';
import { QUALITY_REPORT_CATEGORIES, QUALITY_REPORT_STATUSES, QUALITY_DEVICE_CATEGORIES, QUALITY_REPORTER_ROLES, QUALITY_DESCRIPTION_MAX } from '@echo-grid-feedback/shared-types';

const list = (xs: readonly string[]) => sql.raw(xs.map((x) => `'${x}'`).join(','));

/**
 * QUALITY-01 batch 1: a person's report of a problem with the product (spelling, translation, display, behaviour, accessibility, suggestion). One row per
 * report; the lifecycle statuses are all declared now (batch 2 adds history and the workflow) but a new row is always SUBMITTED.
 *
 * Minimal by construction: the context columns are the closed allow-list of the shared contract (route template, locale, app version, catalogue revision,
 * translation key, device category). There is no column for a token, a payment value, a phone number, an email or a customer record. The reporter is the
 * authenticated customer OR staff user, taken from the verified session, with the role derived by the server.
 * SECURITY_VULNERABILITY is refused by a CHECK: vulnerability reports go to the confidential path, never to this table.
 * A report is erased with its reporter's account (same precedent as community_content_reports) and carries its own retention date.
 */
export const qualityReports = pgTable(
  'quality_reports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    reporterCustomerId: uuid('reporter_customer_id').references(() => customers.id, { onDelete: 'cascade' }),
    reporterUserId: uuid('reporter_user_id').references(() => users.id, { onDelete: 'cascade' }),
    reporterRole: text('reporter_role').notNull(),
    category: text('category').notNull(),
    status: text('status').notNull().default('SUBMITTED'),
    description: text('description').notNull(),
    route: text('route').notNull(),
    locale: text('locale').notNull(),
    appVersion: text('app_version'),
    catalogueRevision: text('catalogue_revision'),
    translationKey: text('translation_key'),
    deviceCategory: text('device_category').notNull().default('unknown'),
    dedupeKey: text('dedupe_key').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    check('quality_reports_one_reporter', sql`(${t.reporterCustomerId} IS NOT NULL)::int + (${t.reporterUserId} IS NOT NULL)::int = 1`),
    check('quality_reports_role_matches', sql`(${t.reporterRole} = 'customer') = (${t.reporterCustomerId} IS NOT NULL)`),
    check('quality_reports_role_valid', sql`${t.reporterRole} IN (${list(QUALITY_REPORTER_ROLES)})`),
    check('quality_reports_category_valid', sql`${t.category} IN (${list(QUALITY_REPORT_CATEGORIES)}) AND ${t.category} <> 'SECURITY_VULNERABILITY'`),
    check('quality_reports_status_valid', sql`${t.status} IN (${list(QUALITY_REPORT_STATUSES)})`),
    check('quality_reports_description_length', sql`char_length(${t.description}) BETWEEN 5 AND ${sql.raw(String(QUALITY_DESCRIPTION_MAX))}`),
    check('quality_reports_route_shape', sql`${t.route} ~ '^/[a-z0-9:._/-]{0,199}$'`),
    check('quality_reports_device_valid', sql`${t.deviceCategory} IN (${list(QUALITY_DEVICE_CATEGORIES)})`),
    check('quality_reports_revision_shape', sql`${t.catalogueRevision} IS NULL OR ${t.catalogueRevision} ~ '^sha256:[0-9a-f]{64}$'`),
    check('quality_reports_dedupe_shape', sql`${t.dedupeKey} ~ '^[0-9a-f]{64}$'`),
    check('quality_reports_expiry', sql`${t.expiresAt} > ${t.createdAt}`),
    // One OPEN report per reporter and identical content: a repeat is answered with the existing report, so a queue cannot be inflated.
    uniqueIndex('quality_reports_open_customer_uq').on(t.reporterCustomerId, t.dedupeKey).where(sql`${t.reporterCustomerId} IS NOT NULL AND ${t.status} IN ('SUBMITTED','TRIAGED','UNDER_REVIEW','IN_PROGRESS','REOPENED')`),
    uniqueIndex('quality_reports_open_user_uq').on(t.reporterUserId, t.dedupeKey).where(sql`${t.reporterUserId} IS NOT NULL AND ${t.status} IN ('SUBMITTED','TRIAGED','UNDER_REVIEW','IN_PROGRESS','REOPENED')`),
    index('quality_reports_queue_idx').on(t.status, t.createdAt),
    index('quality_reports_customer_idx').on(t.reporterCustomerId, t.createdAt),
    index('quality_reports_user_idx').on(t.reporterUserId, t.createdAt),
    index('quality_reports_expiry_idx').on(t.expiresAt),
  ],
);
