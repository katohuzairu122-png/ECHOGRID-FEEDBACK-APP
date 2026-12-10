import { pgTable, uuid, text, timestamp, integer, date, jsonb, index, uniqueIndex, check, type AnyPgColumn } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { users } from './users';

/**
 * LEGAL-CENTER-01A: governed legal documents. Fourteen fixed documents, each with versions per locale and jurisdiction
 * that move draft -> in_review -> approved -> published -> superseded. Rules are enforced by database triggers
 * (migration 0155) as well as by the service. A draft is never legally effective; nothing here records a lawyer's
 * signature -- `legalReviewReference` is an optional free reference entered by an authorized admin.
 */
export const LEGAL_DOCUMENT_SLUGS = [
  'terms-of-service', 'privacy-policy', 'cookie-notice', 'loyalty-rewards-terms', 'community-participation-terms',
  'community-standards', 'business-services-agreement', 'b2b-participation-terms', 'survey-research-terms',
  'messaging-policy', 'data-processing-agreement', 'moderation-appeals-policy', 'international-addenda', 'legal-contact-notices',
] as const;
export type LegalDocumentSlug = (typeof LEGAL_DOCUMENT_SLUGS)[number];
export const LEGAL_LOCALES = ['en', 'fr', 'es', 'ar'] as const;
export type LegalLocale = (typeof LEGAL_LOCALES)[number];
export const LEGAL_VERSION_STATUSES = ['draft', 'in_review', 'approved', 'published', 'superseded'] as const;
export type LegalVersionStatus = (typeof LEGAL_VERSION_STATUSES)[number];
export const LEGAL_TRANSLATION_STATUSES = ['not_applicable', 'draft', 'in_review', 'approved'] as const;
export type LegalTranslationStatus = (typeof LEGAL_TRANSLATION_STATUSES)[number];
export const LEGAL_EVENTS = ['created', 'edited', 'submitted', 'returned', 'approved', 'published', 'superseded', 'translation_status_changed'] as const;
export type LegalEvent = (typeof LEGAL_EVENTS)[number];

const slugList = sql.raw(LEGAL_DOCUMENT_SLUGS.map((s) => `'${s}'`).join(','));
const localeList = sql.raw(LEGAL_LOCALES.map((s) => `'${s}'`).join(','));

export const legalDocuments = pgTable('legal_documents', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').$type<LegalDocumentSlug>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('legal_documents_slug_uq').on(t.slug),
  check('legal_documents_slug_valid', sql`${t.slug} IN (${slugList})`),
]);

export const legalDocumentVersions = pgTable('legal_document_versions', {
  id: uuid('id').primaryKey().defaultRandom(),
  documentId: uuid('document_id').notNull().references(() => legalDocuments.id, { onDelete: 'restrict' }),
  locale: text('locale').$type<LegalLocale>().notNull(),
  jurisdiction: text('jurisdiction').notNull().default('GLOBAL'),
  versionNo: integer('version_no').notNull(),
  status: text('status').$type<LegalVersionStatus>().notNull().default('draft'),
  title: text('title').notNull(),
  body: text('body').notNull(),
  contentDigest: text('content_digest').notNull(),
  effectiveDate: date('effective_date'),
  legalReviewReference: text('legal_review_reference'),
  translationStatus: text('translation_status').$type<LegalTranslationStatus>().notNull().default('not_applicable'),
  governingLocale: text('governing_locale').$type<LegalLocale>(),
  authorUserId: uuid('author_user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  submittedAt: timestamp('submitted_at', { withTimezone: true }),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  approvedBy: uuid('approved_by').references(() => users.id, { onDelete: 'restrict' }),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  publishedBy: uuid('published_by').references(() => users.id, { onDelete: 'restrict' }),
  supersededAt: timestamp('superseded_at', { withTimezone: true }),
  supersededByVersionId: uuid('superseded_by_version_id').references((): AnyPgColumn => legalDocumentVersions.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('legal_versions_no_uq').on(t.documentId, t.locale, t.jurisdiction, t.versionNo),
  uniqueIndex('legal_versions_one_published_uq').on(t.documentId, t.locale, t.jurisdiction).where(sql`${t.status} = 'published'`),
  uniqueIndex('legal_versions_one_open_uq').on(t.documentId, t.locale, t.jurisdiction).where(sql`${t.status} IN ('draft','in_review','approved')`),
  index('legal_versions_queue_idx').on(t.status, t.submittedAt),
  check('legal_versions_locale', sql`${t.locale} IN (${localeList})`),
  check('legal_versions_jurisdiction', sql`${t.jurisdiction} ~ '^(GLOBAL|[A-Z]{2}(-[A-Z0-9]{1,3})?)$'`),
  check('legal_versions_no_positive', sql`${t.versionNo} >= 1`),
  check('legal_versions_status_valid', sql`${t.status} IN ('draft','in_review','approved','published','superseded')`),
  check('legal_versions_title_length', sql`char_length(${t.title}) BETWEEN 1 AND 200`),
  check('legal_versions_body_nonempty', sql`char_length(btrim(${t.body})) >= 1`),
  check('legal_versions_digest_format', sql`${t.contentDigest} ~ '^[0-9a-f]{64}$'`),
  check('legal_versions_translation_valid', sql`${t.translationStatus} IN ('not_applicable','draft','in_review','approved')`),
  check('legal_versions_governing_locale', sql`${t.governingLocale} IS NULL OR ${t.governingLocale} IN (${localeList})`),
  check('legal_versions_review_reference_length', sql`${t.legalReviewReference} IS NULL OR char_length(${t.legalReviewReference}) BETWEEN 1 AND 200`),
  check('legal_versions_submitted_evidence', sql`(${t.status} = 'draft') OR ${t.submittedAt} IS NOT NULL`),
  check('legal_versions_approval_evidence', sql`${t.status} NOT IN ('approved','published','superseded') OR (${t.approvedAt} IS NOT NULL AND ${t.approvedBy} IS NOT NULL)`),
  check('legal_versions_publication_evidence', sql`${t.status} NOT IN ('published','superseded') OR (${t.publishedAt} IS NOT NULL AND ${t.publishedBy} IS NOT NULL AND ${t.effectiveDate} IS NOT NULL)`),
  check('legal_versions_superseded_evidence', sql`(${t.status} = 'superseded') = (${t.supersededAt} IS NOT NULL)`),
  check('legal_versions_approver_not_author', sql`${t.approvedBy} IS NULL OR ${t.approvedBy} <> ${t.authorUserId}`),
  check('legal_versions_publisher_not_author', sql`${t.publishedBy} IS NULL OR ${t.publishedBy} <> ${t.authorUserId}`),
]);

export const legalDocumentEvents = pgTable('legal_document_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  versionId: uuid('version_id').notNull().references(() => legalDocumentVersions.id, { onDelete: 'restrict' }),
  event: text('event').$type<LegalEvent>().notNull(),
  actorUserId: uuid('actor_user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  details: jsonb('details'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index('legal_events_version_idx').on(t.versionId, t.createdAt),
  check('legal_events_event_valid', sql`${t.event} IN ('created','edited','submitted','returned','approved','published','superseded','translation_status_changed')`),
]);

export type LegalDocumentVersionRow = typeof legalDocumentVersions.$inferSelect;
