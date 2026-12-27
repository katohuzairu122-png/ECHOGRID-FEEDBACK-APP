import { and, eq, sql } from 'drizzle-orm';
import type { TransitionImpact } from '@echo-grid-feedback/shared-types';
import type { Database } from '../../db/client';
import { loyaltyPrograms } from '../../db/schema';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
type Executor = Database | Tx;
type ProgrammeRow = typeof loyaltyPrograms.$inferSelect;

/**
 * D12-MASTER-R02 (R03): reads what a transition would touch, scoped to ONE business. Read-only. Every query filters by the verified business id,
 * so a guessed programme id from another tenant is simply "not found".
 */
export async function readTransitionImpact(
  tx: Executor,
  businessId: string,
  targetProgramId: string,
): Promise<{ current: ProgrammeRow | null; target: ProgrammeRow | null; impact: TransitionImpact | null }> {
  const [target] = await tx.select().from(loyaltyPrograms).where(and(eq(loyaltyPrograms.id, targetProgramId), eq(loyaltyPrograms.businessId, businessId))).limit(1);
  const [current] = await tx.select().from(loyaltyPrograms).where(and(eq(loyaltyPrograms.businessId, businessId), eq(loyaltyPrograms.status, 'active'))).limit(1);
  if (!target) return { current: current ?? null, target: null, impact: null };
  const balances = await tx.execute(sql`
    SELECT COALESCE(SUM(points), 0)::bigint AS points, COUNT(*) FILTER (WHERE points > 0)::int AS holders
    FROM loyalty_accounts WHERE business_id = ${businessId}`);
  const entitlements = await tx.execute(sql`
    SELECT COUNT(*)::int AS n FROM loyalty_program_entitlements WHERE business_id = ${businessId} AND status = 'available'`);
  const redemptions = await tx.execute(sql`
    SELECT COUNT(*)::int AS n
    FROM loyalty_transactions t JOIN loyalty_accounts a ON a.id = t.loyalty_account_id
    WHERE a.business_id = ${businessId} AND t.type = 'redemption'
      AND ((t.issuance_status = 'issued') OR (t.issuance_status IS NULL AND t.redemption_confirmed_at IS NULL AND t.redemption_code IS NOT NULL))`);
  const row = <T>(r: { rows?: T[] } | T[]): T => ((Array.isArray(r) ? r : (r.rows ?? []))[0] as T);
  const b = row<{ points: string | number; holders: number }>(balances as never);
  return {
    current: current ?? null,
    target,
    impact: {
      currentProgrammeId: current?.id ?? null,
      currentType: current?.type ?? null,
      currentVersion: current?.currentVersion ?? null,
      targetProgrammeId: target.id,
      targetType: target.type,
      targetVersion: target.currentVersion,
      targetStatus: target.status,
      outstandingPoints: Number(b.points),
      accountsWithBalance: Number(b.holders),
      availableEntitlements: Number(row<{ n: number }>(entitlements as never).n),
      unconfirmedRedemptions: Number(row<{ n: number }>(redemptions as never).n),
    },
  };
}
