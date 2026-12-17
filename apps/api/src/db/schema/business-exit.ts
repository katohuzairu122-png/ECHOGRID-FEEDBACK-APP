import { pgTable, uuid, text, timestamp, check, uniqueIndex, index, primaryKey, foreignKey } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { businesses } from './businesses';
import { users } from './users';
import { auditLog } from './audit-log';
import { businessCustomerMemberships } from './business-customer-memberships';

/** PCA-02-FINAL candidate. Operator-controlled authorization registry.
 * No row is seeded and no application runtime grant is introduced. */
export const businessExitPolicies = pgTable('business_exit_policies', {
  version: text('version').primaryKey(),
  authorizationDigest: text('authorization_digest').notNull(),
  effectiveAt: timestamp('effective_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
}, t => [
  check('business_exit_policy_digest_check', sql`${t.authorizationDigest} ~ '^[0-9a-f]{64}$'`),
  check('business_exit_policy_dates_check', sql`${t.revokedAt} IS NULL OR ${t.revokedAt} >= ${t.effectiveAt}`),
]);

/** Verified evidence must be reviewed outside the app under an approved
 * evidence-custody procedure. A digest is a reference, not proof by itself.
 * No personal documents or member roster are stored here. */
export const businessExitEvidence = pgTable('business_exit_evidence', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete:'restrict' }),
  policyVersion: text('policy_version').notNull(),
  reason: text('reason').$type<'permanent_closure'|'permanent_platform_exit'>().notNull(),
  preparedReceiptId: uuid('prepared_receipt_id').notNull().references(() => auditLog.id, { onDelete:'restrict' }),
  reviewedReceiptId: uuid('reviewed_receipt_id').notNull().references(() => auditLog.id, { onDelete:'restrict' }),
  evidenceDigest: text('evidence_digest').notNull(),
  dispositionDigest: text('disposition_digest').notNull(),
  retentionDigest: text('retention_digest').notNull(),
  preparedBy: uuid('prepared_by').notNull().references(() => users.id, { onDelete:'restrict' }),
  reviewedBy: uuid('reviewed_by').notNull().references(() => users.id, { onDelete:'restrict' }),
  recordedAt: timestamp('recorded_at', { withTimezone:true }).notNull().defaultNow(),
}, t => [
  foreignKey({name:'business_exit_evidence_policy_fk',columns:[t.policyVersion],foreignColumns:[businessExitPolicies.version]}).onDelete('restrict'),
  uniqueIndex('business_exit_evidence_review_uq').on(t.reviewedReceiptId),
  check('business_exit_evidence_reason_check', sql`${t.reason} IN ('permanent_closure','permanent_platform_exit')`),
  check('business_exit_evidence_independence_check', sql`${t.preparedBy} <> ${t.reviewedBy} AND ${t.preparedReceiptId} <> ${t.reviewedReceiptId}`),
  check('business_exit_evidence_digests_check', sql`${t.evidenceDigest} ~ '^[0-9a-f]{64}$' AND ${t.dispositionDigest} ~ '^[0-9a-f]{64}$' AND ${t.retentionDigest} ~ '^[0-9a-f]{64}$'`),
]);

/** The effective time is the platform confirmation snapshot, never a
 * retrospectively guessed date of physical closure. Reversal stops use. */
export const businessExitOccurrences = pgTable('business_exit_occurrences', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => businesses.id,{onDelete:'restrict'}),
  evidenceId: uuid('evidence_id').notNull(),
  effectiveAt: timestamp('effective_at',{withTimezone:true}).notNull(),
  revokedAt: timestamp('revoked_at',{withTimezone:true}),
  revokedBy: uuid('revoked_by').references(() => users.id,{onDelete:'restrict'}),
  reversalDigest: text('reversal_digest'),
}, t => [
  foreignKey({name:'business_exit_occurrence_evidence_fk',columns:[t.evidenceId],foreignColumns:[businessExitEvidence.id]}).onDelete('restrict'),
  uniqueIndex('business_exit_occurrence_evidence_uq').on(t.evidenceId),
  uniqueIndex('business_exit_occurrence_active_uq').on(t.businessId).where(sql`${t.revokedAt} IS NULL`),
  check('business_exit_occurrence_reversal_check', sql`(${t.revokedAt} IS NULL AND ${t.revokedBy} IS NULL AND ${t.reversalDigest} IS NULL) OR (${t.revokedAt} IS NOT NULL AND ${t.revokedBy} IS NOT NULL AND ${t.reversalDigest} IS NOT NULL AND ${t.revokedAt} >= ${t.effectiveAt} AND ${t.reversalDigest} ~ '^[0-9a-f]{64}$')`),
]);

/** No copied customer ID, balance, contact data or purchase payload.
 * Deletion of the membership severs the link. Soft-erasure handling and
 * retention schedule require separate approval before runtime grants. */
export const businessExitCohort = pgTable('business_exit_cohort', {
  occurrenceId: uuid('occurrence_id').notNull(),
  membershipId: uuid('membership_id').notNull(),
}, t => [
  foreignKey({name:'business_exit_cohort_occurrence_fk',columns:[t.occurrenceId],foreignColumns:[businessExitOccurrences.id]}).onDelete('restrict'),
  foreignKey({name:'business_exit_cohort_membership_fk',columns:[t.membershipId],foreignColumns:[businessCustomerMemberships.id]}).onDelete('cascade'),
  primaryKey({columns:[t.occurrenceId,t.membershipId]}),
  index('business_exit_cohort_membership_idx').on(t.membershipId),
]);
