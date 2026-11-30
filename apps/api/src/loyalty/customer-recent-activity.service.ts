import { and, desc, eq, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { businesses, loyaltyAccounts, loyaltyPurchaseEvents, loyaltyTransactions, loyaltyProgramProgressEvents, loyaltyProgramEntitlements, loyaltyRewards } from '../db/schema';

/** Customer-owned historical evidence, not an assertion that a particular QR scan caused a purchase.
 * Never returns staff IDs, QR credentials, receipt references or another customer's activity.
 */
export async function customerRecentActivity(db: Database, customerId: string) {
  const p = loyaltyPurchaseEvents;
  const a = loyaltyAccounts;
  const t = loyaltyTransactions;
  const e = loyaltyProgramEntitlements;
  const g = loyaltyProgramProgressEvents;
  const [purchases, rewards, handovers] = await Promise.all([
    db.select({
      businessId: p.businessId,
      businessName: businesses.name,
      occurredAt: p.occurredAt,
      status: p.paymentStatus,
      points: t.points,
      stampRecorded: sql<boolean>`exists (select 1 from ${g} where ${g.purchaseEventId} = ${p.id} and ${g.loyaltyAccountId} = ${a.id} and ${g.businessId} = ${a.businessId} and ${g.kind} = 'stamp')`,
      progressRecorded: sql<boolean>`exists (select 1 from ${g} where ${g.purchaseEventId} = ${p.id} and ${g.loyaltyAccountId} = ${a.id} and ${g.businessId} = ${a.businessId} and ${g.kind} = 'applied')`,
    }).from(p)
      .innerJoin(a, and(eq(a.id, p.loyaltyAccountId), eq(a.businessId, p.businessId), eq(a.customerId, p.customerId)))
      .innerJoin(businesses, eq(businesses.id, p.businessId))
      .leftJoin(t, and(eq(t.purchaseEventId, p.id), eq(t.loyaltyAccountId, a.id), eq(t.type, 'purchase')))
      .where(and(eq(p.customerId, customerId), eq(a.customerId, customerId), eq(a.isDeleted, false)))
      .orderBy(desc(p.occurredAt), desc(p.id)).limit(10),
    db.select({
      businessId: e.businessId,
      businessName: businesses.name,
      rewardName: loyaltyRewards.name,
      earnedAt: e.earnedAt,
      redeemedAt: e.redeemedAt,
      status: sql<string>`case when ${e.status} = 'available' and ${e.expiresAt} <= now() then 'expired' else ${e.status} end`,
    }).from(e)
      .innerJoin(a, and(eq(a.id, e.loyaltyAccountId), eq(a.businessId, e.businessId)))
      .innerJoin(businesses, eq(businesses.id, e.businessId))
      .innerJoin(loyaltyRewards, and(eq(loyaltyRewards.id, e.rewardId), eq(loyaltyRewards.businessId, e.businessId)))
      .where(and(eq(a.customerId, customerId), eq(a.isDeleted, false)))
      .orderBy(desc(sql`coalesce(${e.redeemedAt}, ${e.earnedAt})`), desc(e.id)).limit(10),
    db.select({
      businessId: a.businessId,
      businessName: businesses.name,
      rewardName: loyaltyRewards.name,
      confirmedAt: t.redemptionConfirmedAt,
    }).from(t)
      .innerJoin(a, eq(a.id, t.loyaltyAccountId))
      .innerJoin(businesses, eq(businesses.id, a.businessId))
      .innerJoin(loyaltyRewards, and(eq(loyaltyRewards.id, t.relatedRewardId), eq(loyaltyRewards.businessId, a.businessId)))
      .where(and(eq(a.customerId, customerId), eq(a.isDeleted, false), eq(t.type, 'redemption'), sql`${t.redemptionConfirmedAt} is not null and (${t.issuanceStatus} is null or ${t.issuanceStatus} = 'redeemed')`))
      .orderBy(desc(t.redemptionConfirmedAt), desc(t.id)).limit(10),
  ]);
  return { purchases, rewards, handovers };
}
