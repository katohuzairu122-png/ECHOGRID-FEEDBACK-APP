import { sql } from 'drizzle-orm';
import type { Db } from '../db/client';

/**
 * G8 CUST-DEL-03 readiness (NON-DESTRUCTIVE). A reviewed inventory of EVERY table that holds a customer reference, so a deletion policy can be written and later executed against a
 * complete, machine-checked list (an integration test compares this list with the live database catalogue, so a new customer-linked table fails CI until it is classified here).
 * NOTHING is deleted, anonymised or changed by this module, and no treatment is invented: every entry's treatment is `UNDECIDED_REQUIRES_OWNER_POLICY` (retention, legal-hold and
 * anonymisation policies are Owner/legal decisions; the named privacy operator and approver do not exist yet).
 */
export const CUSTOMER_DATA_CATEGORIES = ['identity_authentication', 'relationship_consent', 'loyalty_financial_ledger', 'evidence_reference', 'tentaship_synthetic', 'governance_hold', 'communications_log'] as const;
export type CustomerDataCategory = (typeof CUSTOMER_DATA_CATEGORIES)[number];
export interface CustomerDataEntry { table: string; column: string; category: CustomerDataCategory; appendOnly: boolean; treatment: 'UNDECIDED_REQUIRES_OWNER_POLICY' }
const e = (table: string, column: string, category: CustomerDataCategory, appendOnly = false): CustomerDataEntry => ({ table, column, category, appendOnly, treatment: 'UNDECIDED_REQUIRES_OWNER_POLICY' });

export const CUSTOMER_DATA_INVENTORY: readonly CustomerDataEntry[] = [
  e('customer_credentials', 'customer_id', 'identity_authentication'), e('customer_sessions', 'customer_id', 'identity_authentication'), e('customer_auth_challenges', 'customer_id', 'identity_authentication'),
  e('customer_auth_events', 'customer_id', 'identity_authentication', true), e('customer_recovery_attempts', 'customer_id', 'identity_authentication', true), e('customer_recovery_code_sets', 'customer_id', 'identity_authentication'),
  e('customer_recovery_codes', 'customer_id', 'identity_authentication'), e('customer_action_authorizations', 'customer_id', 'identity_authentication'), e('customer_sanctions', 'customer_id', 'identity_authentication', true), e('customer_sanction_appeals', 'customer_id', 'governance_hold'), e('appeal_messages', 'customer_id', 'governance_hold'),
  e('business_customer_memberships', 'customer_id', 'relationship_consent'), e('community_memberships', 'customer_id', 'relationship_consent'), e('network_follows', 'customer_id', 'relationship_consent'),
  e('conversations', 'customer_id', 'relationship_consent'), e('notification_preferences', 'customer_id', 'relationship_consent'), e('consent_grants', 'customer_id', 'relationship_consent'),
  e('loyalty_accounts', 'customer_id', 'loyalty_financial_ledger'), e('loyalty_accounts', 'referred_by_customer_id', 'loyalty_financial_ledger'), e('loyalty_purchase_events', 'customer_id', 'loyalty_financial_ledger', true),
  e('loyalty_cashback_ledger', 'customer_id', 'loyalty_financial_ledger', true), e('loyalty_memberships', 'customer_id', 'loyalty_financial_ledger'), // D12-MASTER-R02: merchant-funded store credit ledger (append-only) and membership records
  e('loyalty_referrals', 'referrer_customer_id', 'loyalty_financial_ledger'), e('loyalty_referrals', 'invitee_customer_id', 'loyalty_financial_ledger'),
  e('loyalty_program_progress', 'customer_id', 'loyalty_financial_ledger'), // LPC-01: per-account programme counters (stamps, streaks, missions); frozen, never deleted by the platform
  e('orphan_reward_claims', 'customer_id', 'loyalty_financial_ledger'), e('orphan_settlements', 'customer_id', 'loyalty_financial_ledger'), e('orphan_settlement_events', 'customer_id', 'loyalty_financial_ledger', true),
  e('community_point_accounts', 'customer_id', 'loyalty_financial_ledger'), e('community_point_award_decisions', 'customer_id', 'loyalty_financial_ledger', true), e('community_point_transactions', 'customer_id', 'loyalty_financial_ledger', true),
  e('customer_referrals', 'referred_customer_id', 'evidence_reference'), e('customer_referrals', 'referring_customer_id', 'evidence_reference'), e('customer_onboarding_events', 'customer_id', 'evidence_reference', true),
  e('network_engagement_events', 'customer_id', 'evidence_reference', true), e('survey_participations', 'participant_customer_id', 'evidence_reference'), e('community_pilot_eligibility_events', 'customer_id', 'evidence_reference', true),
  e('tentaship_badge_awards', 'customer_id', 'tentaship_synthetic'), e('shuffle_eligibility_snapshots', 'customer_id', 'tentaship_synthetic', true), e('shuffle_invitations', 'customer_id', 'tentaship_synthetic'),
  e('shuffle_entries', 'customer_id', 'tentaship_synthetic'), e('shuffle_notification_deliveries', 'customer_id', 'tentaship_synthetic', true), e('shuffle_drop_allocations', 'customer_id', 'tentaship_synthetic', true),
  e('drop_reservations', 'customer_id', 'tentaship_synthetic'),
  // HFR-12F: the operator-assisted identity reconciliation case (isolated, no route). Audit-bearing record of a proposed merge; never deleted; treatment stays an Owner/legal decision.
  e('identity_merge_cases', 'survivor_customer_id', 'governance_hold', true), e('identity_merge_cases', 'retired_customer_id', 'governance_hold', true),
  // TSH-OD-02 redesigned Shuffle: voluntary location, interests and a 90-day exposure history. The customer can clear all three (DELETE /customer-discovery/preferences) and they cascade with the customer.
  e('discovery_customer_preferences', 'customer_id', 'relationship_consent'), e('discovery_customer_interests', 'customer_id', 'relationship_consent'), e('discovery_exposures', 'customer_id', 'evidence_reference'),
  // QUALITY-01: a customer's own product-problem report (minimal context, no contact details). Erased with the account by the foreign-key cascade; carries its own retention date.
  e('quality_reports', 'reporter_customer_id', 'evidence_reference'), e('quality_report_events', 'actor_customer_id', 'evidence_reference'),
  // I18N-GOV-02C: a customer's acknowledgement of the translation notice (language, notice version, time); erased with the account by the foreign-key cascade.
  e('translation_notice_acknowledgements', 'customer_id', 'evidence_reference'),
  e('legal_holds', 'customer_id', 'governance_hold'), e('privacy_requests', 'customer_id', 'governance_hold'), e('privacy_rights_requests', 'customer_id', 'governance_hold'), // LC-01H: the customer's own access/correction/portability/objection/restriction requests; evidence of a rights request, never deleted by the runtime role; treatment stays an Owner/legal decision
  e('customer_deletion_requests', 'customer_id', 'governance_hold'),
  e('notifications', 'customer_id', 'communications_log', true),
  e('automation_runs', 'customer_id', 'evidence_reference', true), // CONT-07: record of what an automation did for a customer; rows are never deleted (DB guard) so append-only evidence; facts hold only allowlisted non-identifying values; treatment stays an Owner/legal decision
  e('communication_suppressions', 'customer_id', 'evidence_reference', true), // CONT-12: opt-out/bounce record that must survive so a withdrawn customer is never messaged again; append-only (trigger); no contact details stored
  e('communication_deliveries', 'customer_id', 'evidence_reference', true), // CONT-12: audit of what was (or was not) sent to a customer and why; rows never deleted (trigger); message content stays on the campaign, not the row; treatment remains an Owner/legal decision
  e('tcsa_discovery_preferences', 'customer_id', 'relationship_consent'), // TCSA-09E (0201): the customer's own opt-in discovery choices (default off); deleted with the account by cascade
  e('tcsa_product_sales', 'customer_id', 'evidence_reference', true), // TCSA-06-R01 (0200): merchant-attested product sale and its reversal; append-only (trigger), never deleted; no contact details; treatment remains an Owner/legal decision
  e('tcsa_tickets', 'customer_id', 'evidence_reference', true), // TCSA-05 (0199): a customer's campaign ticket; rows are never deleted (trigger), state transitions only; no contact details; treatment remains an Owner/legal decision
  e('promotion_award_records', 'customer_id', 'evidence_reference', true), // CCP-FINAL-02: attribution of promotional points to a customer and purchase; rows are never deleted (trigger), reversal only; no contact details; treatment remains an Owner/legal decision
  e('kiosk_checkins', 'customer_id', 'evidence_reference', true), // CONT-16: append-only visit record (a check-in is not a purchase and awards nothing); rows are never deleted (trigger); no contact details; treatment remains an Owner/legal decision
  // COM-LIVE controlled social network (default-off controls): customer-authored or customer-linked Community records. Treatment on account deletion (cascade vs anonymise) stays an Owner decision (AMD-COM-03); no contact details are held.
  e('community_customer_profiles', 'customer_id', 'relationship_consent'), e('community_customer_follows', 'follower_id', 'relationship_consent'), e('community_customer_follows', 'followee_id', 'relationship_consent'),
  e('community_customer_blocks', 'blocker_id', 'relationship_consent'), e('community_customer_blocks', 'blocked_id', 'relationship_consent'), e('community_customer_post_likes', 'customer_id', 'relationship_consent'),
  e('community_customer_reshares', 'sharer_customer_id', 'relationship_consent'), e('community_customer_posts', 'author_customer_id', 'evidence_reference'), e('community_customer_publications', 'author_customer_id', 'evidence_reference'), e('community_customer_post_comments', 'author_customer_id', 'evidence_reference'),
  e('community_business_reviews', 'reviewer_customer_id', 'evidence_reference'), e('community_content_reports', 'reporter_customer_id', 'evidence_reference'), e('business_post_reports', 'reporter_customer_id', 'evidence_reference'), // SCREEN-01F (0161): a customer's report of a business post; moderation evidence, no post text, reporter never shown to the author
  e('community_customer_media', 'owner_customer_id', 'evidence_reference'), // COM-LIVE-09: metadata of a customer-owned post image; the bytes are in the customer-scoped media bucket and MUST be deleted with the record (deletion treatment still an Owner decision, AMD-COM-03)
  e('community_notifications', 'recipient_id', 'relationship_consent'), e('community_notifications', 'actor_id', 'relationship_consent'), e('community_notification_preferences', 'customer_id', 'relationship_consent'), // COM-LIVE-24: in-app social inbox and per-kind opt-outs
  e('customer_notification_categories', 'customer_id', 'relationship_consent'), // GCLAP-01E (0208): the customer's own global on/off choice per optional notification category (key, boolean, timestamp); removed with the customer
  e('customer_reward_notifications', 'customer_id', 'relationship_consent'), // REWARD-NOTIFY-01: in-app loyalty inbox (business and reward name snapshots); derived from committed loyalty rows, removed with the customer
  e('customer_guidance_progress', 'customer_id', 'relationship_consent'), // UGS-02: the customer's own tutorial and setup-guide progress (ids, steps, flags; no personal data)
  e('community_journey_shares', 'customer_id', 'relationship_consent'), // COM-LIVE-13: the customer's own choice to show one badge award on their profile; the award itself is not touched
  e('identity_links', 'customer_id', 'identity_authentication', true), // CX-27: verified customer-to-business-user link; rows are never deleted (revoked instead), so append-only evidence; treatment stays an Owner/legal decision
];

export const DELETION_EXECUTION_BLOCKERS = ['RETENTION_POLICY_NOT_APPROVED', 'LEGAL_HOLD_POLICY_NOT_APPROVED', 'ANONYMISATION_POLICY_NOT_APPROVED', 'NAMED_PRIVACY_OPERATOR_REQUIRED', 'NAMED_APPROVER_REQUIRED', 'MIGRATION_NOT_REVIEWED'] as const;

export interface CustomerDeletionReadiness {
  customerFound: boolean;
  /** Aggregate row counts per category (counts only; never identities or values). */
  holdings: Record<CustomerDataCategory, number>;
  appendOnlyRowsPresent: boolean;
  /** An existing legal hold (not released) is a fact the platform already records; its POLICY is still unapproved. */
  activeLegalHold: boolean;
  openDeletionRequest: boolean;
  execution: 'blocked';
  blockers: readonly (typeof DELETION_EXECUTION_BLOCKERS)[number][];
}

/** Read-only reconciliation of what exists for a customer. It cannot delete or change anything and always reports execution as blocked. */
export async function assessCustomerDeletionReadiness(db: Db, customerId: string): Promise<CustomerDeletionReadiness> {
  const found = await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM customers WHERE id = ${customerId}`);
  const holdings = Object.fromEntries(CUSTOMER_DATA_CATEGORIES.map((c) => [c, 0])) as Record<CustomerDataCategory, number>;
  let appendOnlyRowsPresent = false;
  for (const entry of CUSTOMER_DATA_INVENTORY) {
    // identifiers come ONLY from the reviewed constant list above (never from input), so interpolation is safe
    const r = await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM ${sql.identifier(entry.table)} WHERE ${sql.identifier(entry.column)} = ${customerId}`);
    const n = Number(r.rows[0]?.n ?? 0); holdings[entry.category] += n; if (n > 0 && entry.appendOnly) appendOnlyRowsPresent = true;
  }
  const hold = await db.execute<{ ok: boolean }>(sql`SELECT EXISTS (SELECT 1 FROM legal_holds WHERE customer_id = ${customerId} AND released_at IS NULL) AS ok`);
  const req = await db.execute<{ ok: boolean }>(sql`SELECT EXISTS (SELECT 1 FROM customer_deletion_requests WHERE customer_id = ${customerId}) AS ok`);
  return { customerFound: Number(found.rows[0]?.n ?? 0) === 1, holdings, appendOnlyRowsPresent, activeLegalHold: hold.rows[0]?.ok === true, openDeletionRequest: req.rows[0]?.ok === true, execution: 'blocked', blockers: DELETION_EXECUTION_BLOCKERS };
}
