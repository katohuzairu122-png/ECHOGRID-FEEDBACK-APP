import { pgTable, uuid, text, integer, timestamp, uniqueIndex, index, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { businesses } from './businesses';
import { users } from './users';
import { legalDocumentVersions } from './legal-documents';

/**
 * LEGAL-CENTER-01G: a business owner's acceptance of the Business Services Agreement, bound to the exact published Legal Center version.
 * Deliberately separate from (a) the customer-level `consent_grants` ledger (a business is not a customer), (b) the platform Terms of Service
 * and (c) B2B participation terms (`b2b_terms_acceptance_receipts`), which stay governed by their own authority. Rows are only ever inserted by
 * the application; business or user deletion nulls the reference but the version, digest and time remain as evidence.
 */
export const BUSINESS_AGREEMENT_SOURCES = ['business_creation'] as const;
export type BusinessAgreementSource = (typeof BUSINESS_AGREEMENT_SOURCES)[number];

export const businessAgreementAcceptances = pgTable('business_agreement_acceptances', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').references(() => businesses.id, { onDelete: 'set null' }),
  acceptedByUserId: uuid('accepted_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  legalDocumentVersionId: uuid('legal_document_version_id').notNull().references(() => legalDocumentVersions.id, { onDelete: 'restrict' }),
  versionNo: integer('version_no').notNull(),
  locale: text('locale').notNull(),
  contentDigest: text('content_digest').notNull(),
  source: text('source').$type<BusinessAgreementSource>().notNull().default('business_creation'),
  acceptedAt: timestamp('accepted_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('business_agreement_acceptances_business_version_uq').on(t.businessId, t.legalDocumentVersionId),
  index('business_agreement_acceptances_version_idx').on(t.legalDocumentVersionId),
  check('business_agreement_acceptances_source_valid', sql`${t.source} IN ('business_creation')`),
  check('business_agreement_acceptances_digest_valid', sql`${t.contentDigest} ~ '^[a-f0-9]{64}$'`),
]);
