import { pgTable, uuid, text, timestamp, index, uniqueIndex, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { customers } from './customers';
import { users } from './users';
import { qualityReports } from './quality-reports';
import { BATCH_2_DRAFT_LOCALES, INTENDED_UI_LOCALES, TRANSLATION_CORRECTION_STATUSES, TRANSLATION_TEXT_MAX, TRANSLATION_NOTE_MAX } from '@echo-grid-feedback/shared-types';

const list = (xs: readonly string[]) => sql.raw(xs.map((x) => `'${x}'`).join(','));

/**
 * I18N-GOV-02C. One row per person, language and notice version that acknowledged the translation notice. Stored apart from marketing, Community and legal
 * consents (its own table, no shared columns). The person is the authenticated customer OR staff user, never a body field. Append-only: a row is never updated.
 */
export const translationNoticeAcknowledgements = pgTable(
  'translation_notice_acknowledgements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    customerId: uuid('customer_id').references(() => customers.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    locale: text('locale').notNull(),
    noticeVersion: text('notice_version').notNull(),
    acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('translation_ack_one_person', sql`(${t.customerId} IS NOT NULL)::int + (${t.userId} IS NOT NULL)::int = 1`),
    check('translation_ack_locale_valid', sql`${t.locale} IN (${list(INTENDED_UI_LOCALES)})`),
    check('translation_ack_version_shape', sql`${t.noticeVersion} ~ '^[a-z0-9.-]{1,24}$'`),
    uniqueIndex('translation_ack_customer_uq').on(t.customerId, t.locale, t.noticeVersion).where(sql`${t.customerId} IS NOT NULL`),
    uniqueIndex('translation_ack_user_uq').on(t.userId, t.locale, t.noticeVersion).where(sql`${t.userId} IS NOT NULL`),
  ],
);

/**
 * I18N-GOV-02E. A PROPOSED correction of one interface text in a drafted language. It never edits a catalogue: the reporter's input is a quality report, the
 * proposal is staff-authored, and RELEASED only records the reference of the governed change that regenerated the revision. The content columns are frozen by a
 * database trigger; only the status, the approver, the release reference and the update time change.
 */
export const translationCorrections = pgTable(
  'translation_corrections',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    qualityReportId: uuid('quality_report_id').references(() => qualityReports.id, { onDelete: 'set null' }),
    locale: text('locale').notNull(),
    translationKey: text('translation_key').notNull(),
    catalogueRevision: text('catalogue_revision').notNull(),
    proposedText: text('proposed_text').notNull(),
    status: text('status').notNull().default('REPORTED'),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    releaseReference: text('release_reference'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('translation_corrections_locale_valid', sql`${t.locale} IN (${list(BATCH_2_DRAFT_LOCALES)})`),
    check('translation_corrections_status_valid', sql`${t.status} IN (${list(TRANSLATION_CORRECTION_STATUSES)})`),
    check('translation_corrections_key_shape', sql`${t.translationKey} ~ '^[A-Za-z0-9_]+(\\.[A-Za-z0-9_]+){1,8}$' AND char_length(${t.translationKey}) <= 160`),
    check('translation_corrections_revision_shape', sql`${t.catalogueRevision} ~ '^sha256:[0-9a-f]{64}$'`),
    check('translation_corrections_text_length', sql`char_length(${t.proposedText}) BETWEEN 1 AND ${sql.raw(String(TRANSLATION_TEXT_MAX))}`),
    check('translation_corrections_release_shape', sql`(${t.status} = 'RELEASED') = (${t.releaseReference} IS NOT NULL)`),
    check('translation_corrections_release_ref', sql`${t.releaseReference} IS NULL OR ${t.releaseReference} ~ '^[A-Za-z0-9._:/#@+-]{4,200}$'`),
    index('translation_corrections_queue_idx').on(t.status, t.createdAt),
    index('translation_corrections_locale_idx').on(t.locale, t.status),
  ],
);

/** Append-only history of every correction status change. `note` is internal staff text. Never updated or deleted (database trigger), except anonymising an actor. */
export const translationCorrectionEvents = pgTable(
  'translation_correction_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    correctionId: uuid('correction_id').notNull().references(() => translationCorrections.id, { onDelete: 'restrict' }),
    fromStatus: text('from_status'),
    toStatus: text('to_status').notNull(),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('translation_events_status_valid', sql`${t.toStatus} IN (${list(TRANSLATION_CORRECTION_STATUSES)}) AND (${t.fromStatus} IS NULL OR ${t.fromStatus} IN (${list(TRANSLATION_CORRECTION_STATUSES)}))`),
    check('translation_events_note_length', sql`${t.note} IS NULL OR char_length(${t.note}) BETWEEN 1 AND ${sql.raw(String(TRANSLATION_NOTE_MAX))}`),
    index('translation_events_correction_idx').on(t.correctionId, t.createdAt),
  ],
);
