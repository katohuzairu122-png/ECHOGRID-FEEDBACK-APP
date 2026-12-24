import { pgTable, uuid, text, timestamp, jsonb, index, uniqueIndex, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { customers } from './customers';
import { users } from './users';
import { customerAuthChallenges } from './customer-auth-challenges';

/**
 * HFR-12F operator-assisted identity reconciliation case. DESIGN AND ISOLATED IMPLEMENTATION ONLY: no route reads or writes this table and the execution
 * path is closed in every deployed environment (see identity-merge.service.ts). A case is the audit-bearing record of one proposed merge of a RETIRED
 * customer into a SURVIVOR: the dry-run plan and its digest, the ownership proofs of BOTH holders (consumed customer proof challenges), the operator
 * multi-factor verification, a second approver, and the rollback snapshot. Nothing is ever deleted: the retired customer row stays.
 */
export const identityMergeCases = pgTable('identity_merge_cases', {
  id: uuid('id').primaryKey().defaultRandom(),
  survivorCustomerId: uuid('survivor_customer_id').notNull().references(() => customers.id, { onDelete: 'restrict' }),
  retiredCustomerId: uuid('retired_customer_id').notNull().references(() => customers.id, { onDelete: 'restrict' }),
  status: text('status').$type<'proposed' | 'approved' | 'executed' | 'rolled_back' | 'cancelled'>().notNull().default('proposed'),
  reason: text('reason').notNull(),
  planDigest: text('plan_digest').notNull(),
  plan: jsonb('plan').$type<Record<string, unknown>>().notNull(),
  proposedByUserId: uuid('proposed_by_user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  survivorProofChallengeId: uuid('survivor_proof_challenge_id').references(() => customerAuthChallenges.id, { onDelete: 'restrict' }),
  retiredProofChallengeId: uuid('retired_proof_challenge_id').references(() => customerAuthChallenges.id, { onDelete: 'restrict' }),
  mfaVerifiedAt: timestamp('mfa_verified_at', { withTimezone: true }),
  mfaVerifiedByUserId: uuid('mfa_verified_by_user_id').references(() => users.id, { onDelete: 'restrict' }),
  approvedByUserId: uuid('approved_by_user_id').references(() => users.id, { onDelete: 'restrict' }),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  executedByUserId: uuid('executed_by_user_id').references(() => users.id, { onDelete: 'restrict' }),
  executedAt: timestamp('executed_at', { withTimezone: true }),
  /** Row ids moved per table, so the merge can be exactly reversed. Held until `rollbackExpiresAt`. */
  rollbackSnapshot: jsonb('rollback_snapshot').$type<Record<string, string[]>>(),
  rollbackExpiresAt: timestamp('rollback_expires_at', { withTimezone: true }),
  rolledBackByUserId: uuid('rolled_back_by_user_id').references(() => users.id, { onDelete: 'restrict' }),
  rolledBackAt: timestamp('rolled_back_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index('identity_merge_cases_survivor_idx').on(t.survivorCustomerId),
  index('identity_merge_cases_retired_idx').on(t.retiredCustomerId),
  // One OPEN case per retired customer: two operators cannot race to merge the same record into different survivors.
  uniqueIndex('identity_merge_cases_open_retired_uq').on(t.retiredCustomerId).where(sql`${t.status} IN ('proposed','approved')`),
  // A proof challenge proves one holder once: it can back only one case side.
  uniqueIndex('identity_merge_cases_survivor_proof_uq').on(t.survivorProofChallengeId).where(sql`${t.survivorProofChallengeId} IS NOT NULL`),
  uniqueIndex('identity_merge_cases_retired_proof_uq').on(t.retiredProofChallengeId).where(sql`${t.retiredProofChallengeId} IS NOT NULL`),
  check('identity_merge_cases_distinct', sql`${t.survivorCustomerId} <> ${t.retiredCustomerId}`),
  check('identity_merge_cases_status_valid', sql`${t.status} IN ('proposed','approved','executed','rolled_back','cancelled')`),
  check('identity_merge_cases_reason_length', sql`char_length(${t.reason}) BETWEEN 10 AND 500`),
  check('identity_merge_cases_digest', sql`${t.planDigest} ~ '^[0-9a-f]{64}$'`),
  // Separation of duties, enforced by the database: the approver is never the proposer.
  check('identity_merge_cases_approver_differs', sql`${t.approvedByUserId} IS NULL OR ${t.approvedByUserId} <> ${t.proposedByUserId}`),
  check('identity_merge_cases_approval_shape', sql`(${t.approvedByUserId} IS NULL) = (${t.approvedAt} IS NULL)`),
  check('identity_merge_cases_mfa_shape', sql`(${t.mfaVerifiedAt} IS NULL) = (${t.mfaVerifiedByUserId} IS NULL)`),
  // An executed (or later rolled-back) case provably had BOTH proofs, MFA, a distinct approver and a snapshot.
  check('identity_merge_cases_executed_evidence', sql`${t.status} NOT IN ('executed','rolled_back') OR (${t.approvedAt} IS NOT NULL AND ${t.mfaVerifiedAt} IS NOT NULL AND ${t.survivorProofChallengeId} IS NOT NULL AND ${t.retiredProofChallengeId} IS NOT NULL AND ${t.executedAt} IS NOT NULL AND ${t.rollbackSnapshot} IS NOT NULL AND ${t.rollbackExpiresAt} IS NOT NULL)`),
  check('identity_merge_cases_rollback_shape', sql`(${t.status} = 'rolled_back') = (${t.rolledBackAt} IS NOT NULL)`),
]);
