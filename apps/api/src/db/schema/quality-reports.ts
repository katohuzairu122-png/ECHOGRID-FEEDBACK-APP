import { pgTable, uuid, text, timestamp, boolean, integer, index, uniqueIndex, check, type AnyPgColumn } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { customers } from './customers';
import { users } from './users';
import { QUALITY_REPORT_CATEGORIES, QUALITY_REPORT_STATUSES, QUALITY_DEVICE_CATEGORIES, QUALITY_REPORTER_ROLES, QUALITY_DESCRIPTION_MAX, QUALITY_NOTE_MAX, QUALITY_PUBLIC_MESSAGE_MAX } from '@echo-grid-feedback/shared-types';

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
    // Batch 2: the only fields staff handling may change (a database trigger freezes everything else).
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    duplicateOfId: uuid('duplicate_of_id').references((): AnyPgColumn => qualityReports.id, { onDelete: 'set null' }),
    publicMessage: text('public_message'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    check('quality_reports_one_reporter', sql`(${t.reporterCustomerId} IS NOT NULL)::int + (${t.reporterUserId} IS NOT NULL)::int = (CASE WHEN ${t.reporterRole} = 'anonymous' THEN 0 ELSE 1 END)`),
    check('quality_reports_role_matches', sql`(${t.reporterRole} = 'customer') = (${t.reporterCustomerId} IS NOT NULL)`),
    check('quality_reports_role_valid', sql`${t.reporterRole} IN (${list(QUALITY_REPORTER_ROLES)})`),
    check('quality_reports_category_valid', sql`${t.category} IN (${list(QUALITY_REPORT_CATEGORIES)}) AND ${t.category} <> 'SECURITY_VULNERABILITY'`),
    check('quality_reports_status_valid', sql`${t.status} IN (${list(QUALITY_REPORT_STATUSES)})`),
    check('quality_reports_description_length', sql`char_length(${t.description}) BETWEEN 5 AND ${sql.raw(String(QUALITY_DESCRIPTION_MAX))}`),
    check('quality_reports_route_shape', sql`${t.route} ~ '^/[a-z0-9:._/-]{0,199}$'`),
    check('quality_reports_device_valid', sql`${t.deviceCategory} IN (${list(QUALITY_DEVICE_CATEGORIES)})`),
    check('quality_reports_revision_shape', sql`${t.catalogueRevision} IS NULL OR ${t.catalogueRevision} ~ '^sha256:[0-9a-f]{64}$'`),
    check('quality_reports_dedupe_shape', sql`${t.dedupeKey} ~ '^[0-9a-f]{64}$'`),
    check('quality_reports_public_message_length', sql`${t.publicMessage} IS NULL OR char_length(${t.publicMessage}) BETWEEN 1 AND ${sql.raw(String(QUALITY_PUBLIC_MESSAGE_MAX))}`),
    check('quality_reports_duplicate_shape', sql`(${t.status} = 'DUPLICATE') = (${t.duplicateOfId} IS NOT NULL)`),
    check('quality_reports_not_own_duplicate', sql`${t.duplicateOfId} IS NULL OR ${t.duplicateOfId} <> ${t.id}`),
    check('quality_reports_expiry', sql`${t.expiresAt} > ${t.createdAt}`),
    // One OPEN report per reporter and identical content: a repeat is answered with the existing report, so a queue cannot be inflated.
    uniqueIndex('quality_reports_open_customer_uq').on(t.reporterCustomerId, t.dedupeKey).where(sql`${t.reporterCustomerId} IS NOT NULL AND ${t.status} IN ('SUBMITTED','TRIAGED','UNDER_REVIEW','IN_PROGRESS','REOPENED')`),
    uniqueIndex('quality_reports_open_user_uq').on(t.reporterUserId, t.dedupeKey).where(sql`${t.reporterUserId} IS NOT NULL AND ${t.status} IN ('SUBMITTED','TRIAGED','UNDER_REVIEW','IN_PROGRESS','REOPENED')`),
    // Anonymous reports have no reporter, so identical OPEN content is unique across all visitors (a repeat is answered, not stored again).
    uniqueIndex('quality_reports_open_anonymous_uq').on(t.dedupeKey).where(sql`${t.reporterRole} = 'anonymous' AND ${t.status} IN ('SUBMITTED','TRIAGED','UNDER_REVIEW','IN_PROGRESS','REOPENED')`),
    index('quality_reports_queue_idx').on(t.status, t.createdAt),
    index('quality_reports_customer_idx').on(t.reporterCustomerId, t.createdAt),
    index('quality_reports_user_idx').on(t.reporterUserId, t.createdAt),
    index('quality_reports_expiry_idx').on(t.expiresAt),
  ],
);

/**
 * Append-only history of every status change (QUALITY-01 batch 2). `note` is INTERNAL staff text and is never returned to a reporter; `publicMessage` is
 * the only staff text a reporter may see. An event is never updated or deleted (database trigger), except that it disappears with its report when the
 * report is erased with the reporter's account.
 */
export const qualityReportEvents = pgTable(
  'quality_report_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    reportId: uuid('report_id').notNull().references(() => qualityReports.id, { onDelete: 'cascade' }),
    fromStatus: text('from_status'),
    toStatus: text('to_status').notNull(),
    actorKind: text('actor_kind').notNull(),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    actorCustomerId: uuid('actor_customer_id').references(() => customers.id, { onDelete: 'set null' }),
    note: text('note'),
    publicMessage: text('public_message'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('quality_events_actor_kind', sql`${t.actorKind} IN ('staff','reporter','system')`),
    check('quality_events_status_valid', sql`${t.toStatus} IN (${list(QUALITY_REPORT_STATUSES)}) AND (${t.fromStatus} IS NULL OR ${t.fromStatus} IN (${list(QUALITY_REPORT_STATUSES)}))`),
    check('quality_events_note_length', sql`${t.note} IS NULL OR char_length(${t.note}) BETWEEN 1 AND ${sql.raw(String(QUALITY_NOTE_MAX))}`),
    check('quality_events_public_length', sql`${t.publicMessage} IS NULL OR char_length(${t.publicMessage}) BETWEEN 1 AND ${sql.raw(String(QUALITY_PUBLIC_MESSAGE_MAX))}`),
    index('quality_events_report_idx').on(t.reportId, t.createdAt),
  ],
);

/**
 * MASTER-05: staff handling state, one optional row per report (created on first handling action; absence means NORMAL priority, unassigned, STANDARD
 * retention, no hold). Kept apart from the frozen report row. A legal hold or EVIDENCE class exempts the report from the retention purge.
 */
export const qualityReportHandling = pgTable(
  'quality_report_handling',
  {
    reportId: uuid('report_id').primaryKey().references(() => qualityReports.id, { onDelete: 'cascade' }),
    priority: text('priority').notNull().default('NORMAL'),
    assigneeUserId: uuid('assignee_user_id').references(() => users.id, { onDelete: 'set null' }),
    escalatedAt: timestamp('escalated_at', { withTimezone: true }),
    retentionClass: text('retention_class').notNull().default('STANDARD'),
    legalHold: boolean('legal_hold').notNull().default(false),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('qrh_priority_valid', sql`${t.priority} IN ('LOW','NORMAL','HIGH','URGENT')`),
    check('qrh_class_valid', sql`${t.retentionClass} IN ('STANDARD','EXTENDED','EVIDENCE')`),
    index('qrh_assignee_idx').on(t.assigneeUserId),
  ],
);

/**
 * MASTER-05: private screenshot attachments of a report. The object lives in the private EVIDENCE_BUCKET under `quality-reports/<report>/<attachment>` (random
 * ids, no client file name, metadata stripped before hashing). It is served ONLY when the malware scan verdict is CLEAN. Deleting a row (report purge, account
 * erasure cascade) leaves a tombstone through a database trigger, so the object is removed by the sweep and never orphaned.
 */
export const qualityReportAttachments = pgTable(
  'quality_report_attachments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    reportId: uuid('report_id').notNull().references(() => qualityReports.id, { onDelete: 'cascade' }),
    objectKey: text('object_key').notNull(),
    contentType: text('content_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    sha256: text('sha256').notNull(),
    scanStatus: text('scan_status').notNull().default('PENDING'),
    scannedAt: timestamp('scanned_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('qra_type_valid', sql`${t.contentType} IN ('image/png','image/jpeg')`),
    check('qra_size_valid', sql`${t.sizeBytes} BETWEEN 1 AND 2097152`),
    check('qra_sha_shape', sql`${t.sha256} ~ '^[0-9a-f]{64}$'`),
    check('qra_scan_valid', sql`${t.scanStatus} IN ('PENDING','CLEAN','INFECTED','SCAN_UNAVAILABLE')`),
    uniqueIndex('qra_key_uq').on(t.objectKey),
    index('qra_report_idx').on(t.reportId, t.createdAt),
  ],
);

/** Object keys whose attachment row no longer exists; the platform sweep deletes the R2 object, then the tombstone. */
export const qualityAttachmentTombstones = pgTable('quality_attachment_tombstones', {
  objectKey: text('object_key').primaryKey(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
