import { pgTable, uuid, text, integer, timestamp, index, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { users } from './users';

export const LEGAL_TRANSLATION_REPORT_STATUSES = ['open', 'accepted', 'rejected', 'resolved'] as const;
export type LegalTranslationReportStatus = (typeof LEGAL_TRANSLATION_REPORT_STATUSES)[number];

/**
 * MASTER-03B/D: a reported error in a localized legal document (provisional machine-assisted text or a governed translation). A report is evidence and a
 * work item; it never edits a document. Corrections go through the ordinary Legal Center authoring, review and publication path.
 */
export const legalTranslationReports = pgTable(
  'legal_translation_reports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: text('slug').notNull(),
    locale: text('locale').notNull(),
    sectionNo: integer('section_no'),
    issue: text('issue').notNull(),
    suggestedText: text('suggested_text'),
    status: text('status').$type<LegalTranslationReportStatus>().notNull().default('open'),
    reporterUserId: uuid('reporter_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    handledBy: uuid('handled_by').references(() => users.id, { onDelete: 'set null' }),
    handledAt: timestamp('handled_at', { withTimezone: true }),
    handlerNote: text('handler_note'),
  },
  (t) => [
    index('ltr_status_idx').on(t.status, t.createdAt),
    index('ltr_doc_idx').on(t.slug, t.locale),
    check('ltr_status_check', sql`${t.status} IN ('open','accepted','rejected','resolved')`),
    check('ltr_issue_check', sql`char_length(btrim(${t.issue})) BETWEEN 5 AND 1000`),
    check('ltr_suggested_check', sql`${t.suggestedText} IS NULL OR char_length(btrim(${t.suggestedText})) BETWEEN 1 AND 1000`),
    check('ltr_section_check', sql`${t.sectionNo} IS NULL OR ${t.sectionNo} BETWEEN 1 AND 99`),
    check('ltr_handled_shape', sql`(${t.status} = 'open') = (${t.handledAt} IS NULL)`),
    check('ltr_note_check', sql`${t.handlerNote} IS NULL OR char_length(btrim(${t.handlerNote})) BETWEEN 1 AND 500`),
  ],
);
