import type { RedemptionAvailability } from '@echo-grid-feedback/shared-types';
import { assertRedemptionWindow, prepareRedemptionAvailability } from '../redemption-schedule.service';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { Database, Db } from '../../db/client';
import { loyaltyAccounts, loyaltyProgramEntitlements, loyaltyRewards } from '../../db/schema';
import { AppError } from '../../lib/errors';
import { evaluateMembershipGate } from '../../customer-relationships/membership-gate';
import { createRepositories } from '../../repositories';
import { consumeEntitlement } from './stamp.service';

export interface AvailableEntitlement {
  id: string;
  rewardId: string;
  rewardName: string;
  rewardType: string;
  earnedAt: Date;
  expiresAt: Date | null;
  redemptionAvailability?: RedemptionAvailability;

}

/** The account must belong to this business and not be suspended; anything else is a uniform 404 (no cross-tenant probing). */
async function requireServableAccount(db: Db, businessId: string, accountId: string) {
  const [account] = await db
    .select({ id: loyaltyAccounts.id, status: loyaltyAccounts.status, customerId: loyaltyAccounts.customerId })
    .from(loyaltyAccounts)
    .where(and(eq(loyaltyAccounts.id, accountId), eq(loyaltyAccounts.businessId, businessId), eq(loyaltyAccounts.isDeleted, false)))
    .limit(1);
  if (!account) throw new AppError('Loyalty account not found.', 404, 'LOYALTY_ACCOUNT_NOT_FOUND');
  return account;
}

/** Earned, unused, unexpired programme rewards a cashier can hand over for this account. Branch-limited rewards show only at their branch. */
export async function listAvailableEntitlements(
  db: Db,
  input: { businessId: string; accountId: string; branchId?: string | undefined; enforceSchedule?: boolean | undefined },
): Promise<AvailableEntitlement[]> {
  await requireServableAccount(db, input.businessId, input.accountId);
  const rows = await db
    .select({
      id: loyaltyProgramEntitlements.id,
      programId: loyaltyProgramEntitlements.programId,
      rewardId: loyaltyProgramEntitlements.rewardId,
      rewardName: loyaltyRewards.name,
      rewardType: loyaltyRewards.type,
      earnedAt: loyaltyProgramEntitlements.earnedAt,
      expiresAt: loyaltyProgramEntitlements.expiresAt,
    })
    .from(loyaltyProgramEntitlements)
    .innerJoin(loyaltyRewards, eq(loyaltyRewards.id, loyaltyProgramEntitlements.rewardId))
    .where(
      and(
        eq(loyaltyProgramEntitlements.businessId, input.businessId),
        eq(loyaltyProgramEntitlements.loyaltyAccountId, input.accountId),
        eq(loyaltyProgramEntitlements.status, 'available'),
        sql`(${loyaltyProgramEntitlements.expiresAt} IS NULL OR ${loyaltyProgramEntitlements.expiresAt} > now())`,
        input.branchId
          ? sql`(${loyaltyRewards.branchId} IS NULL OR ${loyaltyRewards.branchId} = ${input.branchId})`
          : sql`true`,
      ),
    )
    .orderBy(asc(loyaltyProgramEntitlements.earnedAt), asc(loyaltyProgramEntitlements.id));
  const availability = input.enforceSchedule && rows.length
    ? await prepareRedemptionAvailability(db, input.businessId, [...new Set(rows.map((row) => row.programId))])
    : undefined;
  return rows.map(({ programId, ...row }) => ({
    ...row,
    ...(availability ? { redemptionAvailability: availability({ rewardId: row.rewardId, branchId: input.branchId }, programId) } : {}),
  }));
}

/**
 * A cashier hands over one earned reward. Single use (atomic conditional update), scoped to this business AND this
 * account, refused for a suspended account or a reward limited to another branch. Never changes the programme.
 */
export async function redeemAccountEntitlement(
  db: Database,
  input: { businessId: string; accountId: string; entitlementId: string; redeemedBy: string; branchId?: string | undefined; enforceSchedule?: boolean | undefined },
) {
  return db.transaction(async (tx) => {
    const reference = await requireServableAccount(tx, input.businessId, input.accountId);
    const repos = createRepositories(tx);
    // Existing membership gate and membership-first lock order: a concurrent leave
    // or restriction must be ordered against the actual reward handover.
    const membership = await repos.customerMemberships.findByCustomerAndBusinessForShare(reference.customerId, input.businessId);
    const account = await repos.loyaltyAccounts.lockForUpdate(input.accountId, input.businessId);
    if (!account || account.customerId !== reference.customerId) throw new AppError('Loyalty account not found.', 404, 'LOYALTY_ACCOUNT_NOT_FOUND');
    if (account.status === 'suspended') throw new AppError('This loyalty account is suspended.', 409, 'LOYALTY_ACCOUNT_SUSPENDED');
    const decision = evaluateMembershipGate(membership, account, 'redeem');
    if (!decision.ok) throw new AppError(decision.refusal.message, decision.refusal.status, decision.refusal.code);
    const [row] = await tx
      .select({ rewardId: loyaltyRewards.id, branchId: loyaltyRewards.branchId, programId: loyaltyProgramEntitlements.programId })
      .from(loyaltyProgramEntitlements)
      .innerJoin(loyaltyRewards, and(eq(loyaltyRewards.id, loyaltyProgramEntitlements.rewardId), eq(loyaltyRewards.businessId, input.businessId)))
      .where(and(eq(loyaltyProgramEntitlements.id, input.entitlementId), eq(loyaltyProgramEntitlements.businessId, input.businessId),
        eq(loyaltyProgramEntitlements.loyaltyAccountId, input.accountId), eq(loyaltyProgramEntitlements.status, 'available')))
      .for('update', { of: loyaltyProgramEntitlements }).limit(1);
    if (!row || (input.branchId && row.branchId && row.branchId !== input.branchId)) {
      throw new AppError('This reward is not available.', 409, 'ENTITLEMENT_NOT_AVAILABLE');
    }
    if (input.enforceSchedule) await assertRedemptionWindow(tx, { businessId: input.businessId, programId: row.programId, rewardId: row.rewardId, branchId: input.branchId ?? row.branchId ?? undefined });
    return consumeEntitlement(tx, {
      businessId: input.businessId,
      entitlementId: input.entitlementId,
      redeemedBy: input.redeemedBy,
      loyaltyAccountId: input.accountId,
    });
  });
}
