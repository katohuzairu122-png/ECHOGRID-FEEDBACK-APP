import { sql } from 'drizzle-orm';
import type { Database } from '../db/client';

/** Counts-only, tenant-scoped read model. Active members/cards are current; reward counts are all recorded history on retained accounts.
 * An issued reward is a recorded redemption claim (points or a non-pending issuance), or an earned programme entitlement.
 * A redemption is a confirmed handover. Entitlement handovers are recorded on the entitlement, not a second ledger redemption.
 * No identities, balances, amounts, codes, or notes leave this read model. One query, no per-account/per-reward requests.
 */
export type LoyaltyOverviewSummary = {
  activeMembers: number;
  activeCards: number;
  rewardsIssued: number;
  redemptions: number;
  recent: { kind: 'purchase' | 'checkin' | 'rewardIssued' | 'rewardRedeemed'; at: string }[];
};

export async function readLoyaltyOverview(db: Database, businessId: string): Promise<LoyaltyOverviewSummary> {
  const result = await db.execute<LoyaltyOverviewSummary>(sql`
    WITH accounts AS (
      SELECT id, customer_id, status
      FROM loyalty_accounts WHERE business_id = ${businessId}::uuid AND is_deleted = false
    ), active_members AS (
      SELECT m.customer_id FROM business_customer_memberships m
      JOIN customers c ON c.id = m.customer_id
      WHERE m.business_id = ${businessId}::uuid AND m.status = 'active' AND m.is_deleted = false
        AND c.status = 'active' AND c.is_deleted = false
    ), claims AS (
      SELECT t.created_at, t.redemption_confirmed_at
      FROM loyalty_transactions t JOIN accounts a ON a.id = t.loyalty_account_id
      WHERE t.type = 'redemption' AND (t.issuance_status IS NULL OR t.issuance_status <> 'pending')
    ), earned AS (
      SELECT e.earned_at, e.redeemed_at
      FROM loyalty_program_entitlements e JOIN accounts a ON a.id = e.loyalty_account_id
      WHERE e.business_id = ${businessId}::uuid
    ), events AS (
      SELECT t.type AS kind, t.created_at AS at
      FROM loyalty_transactions t JOIN accounts a ON a.id = t.loyalty_account_id
      WHERE t.type IN ('purchase', 'checkin')
      UNION ALL SELECT 'rewardIssued', created_at FROM claims
      UNION ALL SELECT 'rewardRedeemed', redemption_confirmed_at FROM claims WHERE redemption_confirmed_at IS NOT NULL
      UNION ALL SELECT 'rewardIssued', earned_at FROM earned
      UNION ALL SELECT 'rewardRedeemed', redeemed_at FROM earned WHERE redeemed_at IS NOT NULL
    ), recent AS (
      SELECT kind, at FROM events ORDER BY at DESC, kind LIMIT 5
    )
    SELECT
      (SELECT count(*)::int FROM active_members) AS "activeMembers",
      (SELECT count(*)::int FROM accounts a JOIN active_members m USING(customer_id) WHERE a.status = 'active') AS "activeCards",
      ((SELECT count(*) FROM claims) + (SELECT count(*) FROM earned))::int AS "rewardsIssued",
      ((SELECT count(*) FROM claims WHERE redemption_confirmed_at IS NOT NULL) +
       (SELECT count(*) FROM earned WHERE redeemed_at IS NOT NULL))::int AS "redemptions",
      coalesce((SELECT json_agg(json_build_object('kind', kind, 'at', at) ORDER BY at DESC, kind) FROM recent), '[]'::json) AS recent
  `);
  const row = result.rows[0];
  if (!row) throw new Error('Loyalty summary unavailable');
  return row;
}
