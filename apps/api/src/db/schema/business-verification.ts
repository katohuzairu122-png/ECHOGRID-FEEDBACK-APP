import { pgTable, uuid, text, integer, timestamp, jsonb, index, uniqueIndex, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { businesses } from './businesses';
import { users } from './users';

/**
 * OD-33 (migration 0135, NOT applied anywhere): platform-administered business verification. The single authoritative source for the public verified
 * badge and for B2B eligibility. `business_verifications` is the CURRENT state (one row per business, created lazily); `business_verification_events`
 * is the append-only decision history (never updated, deleted or truncated); `business_verification_evidence` is the PRIVATE document registry
 * (metadata only, no public URL; the bytes live in a private bucket that is separate from public marketing assets). States, transitions and evidence
 * requirements are defined once in `business-verification/verification-lifecycle.ts`; a DB trigger enforces the same transition table.
 */
export const businessVerifications = pgTable(
  'business_verifications',
  {
    businessId: uuid('business_id').primaryKey().references(() => businesses.id, { onDelete: 'restrict' }),
    state: text('state').notNull().default('unverified'),
    version: integer('version').notNull().default(0),
    entityType: text('entity_type'),
    countryCode: text('country_code'),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    reviewDueAt: timestamp('review_due_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('business_verifications_state_check', sql`${t.state} IN ('unverified','pending','under_review','verified','restricted','rejected','revoked')`),
    check('business_verifications_entity_check', sql`${t.entityType} IS NULL OR ${t.entityType} IN ('registered_company','sole_trader','nonprofit')`),
    check('business_verifications_country_check', sql`${t.countryCode} IS NULL OR ${t.countryCode} ~ '^[A-Z]{2}$'`),
    check('business_verifications_verified_stamp', sql`${t.state} <> 'verified' OR ${t.verifiedAt} IS NOT NULL`),
    index('business_verifications_state_idx').on(t.state),
    index('business_verifications_expiry_idx').on(t.expiresAt).where(sql`${t.state} = 'verified'`),
  ],
);

export const businessVerificationEvents = pgTable(
  'business_verification_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
    decision: text('decision').notNull(),
    previousState: text('previous_state').notNull(),
    newState: text('new_state').notNull(),
    actorKind: text('actor_kind').notNull(),
    /** The authorised administrator (or the submitting business user). NULL only for the system's `expire`. */
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'restrict' }),
    reasonCode: text('reason_code'),
    reasonNote: text('reason_note'),
    /** Ids of `business_verification_evidence` rows the decision relied on. */
    evidenceRefs: jsonb('evidence_refs').notNull().default(sql`'[]'::jsonb`),
    reviewDueAt: timestamp('review_due_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('business_verification_events_business_idx').on(t.businessId, t.createdAt),
    check('business_verification_events_decision_check', sql`${t.decision} IN ('submit','start_review','request_more_information','verify','reject','restrict','revoke','reopen','expire')`),
    check('business_verification_events_actor_check', sql`${t.actorKind} IN ('business','platform_admin','system')`),
    check('business_verification_events_actor_user', sql`(${t.actorKind} = 'system') = (${t.actorUserId} IS NULL)`),
    check('business_verification_events_evidence_array', sql`jsonb_typeof(${t.evidenceRefs}) = 'array' AND jsonb_array_length(${t.evidenceRefs}) <= 50`),
    // A judgement is never recorded for or by the business itself.
    check('business_verification_events_judge', sql`${t.decision} IN ('submit') OR ${t.actorKind} <> 'business'`),
    check('business_verification_events_note_len', sql`${t.reasonNote} IS NULL OR char_length(${t.reasonNote}) <= 500`),
  ],
);

export const businessVerificationEvidence = pgTable(
  'business_verification_evidence',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
    documentType: text('document_type').notNull(),
    countryCode: text('country_code'),
    storageKey: text('storage_key').notNull(),
    contentType: text('content_type').notNull(),
    byteSize: integer('byte_size').notNull(),
    sha256: text('sha256').notNull(),
    status: text('status').notNull().default('pending'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    readyAt: timestamp('ready_at', { withTimezone: true }),
    removedAt: timestamp('removed_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('business_verification_evidence_storage_key_uq').on(t.storageKey),
    index('business_verification_evidence_business_idx').on(t.businessId),
    check('business_verification_evidence_type_check', sql`${t.documentType} IN ('registration_certificate','operating_location_proof','representative_authorisation','identity_document','other')`),
    check('business_verification_evidence_status_check', sql`${t.status} IN ('pending','ready','removed')`),
    check('business_verification_evidence_content_check', sql`${t.contentType} IN ('application/pdf','image/png','image/jpeg','image/webp')`),
    check('business_verification_evidence_size_check', sql`${t.byteSize} BETWEEN 1 AND 10485760`),
    check('business_verification_evidence_sha_check', sql`${t.sha256} ~ '^[0-9a-f]{64}$'`),
    check('business_verification_evidence_country_check', sql`${t.countryCode} IS NULL OR ${t.countryCode} ~ '^[A-Z]{2}$'`),
    check('business_verification_evidence_ready_stamp', sql`(${t.status} = 'ready') = (${t.readyAt} IS NOT NULL) OR ${t.status} = 'removed'`),
  ],
);
