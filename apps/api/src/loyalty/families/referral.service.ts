import { and, count, eq } from 'drizzle-orm';
import { evaluateAttribution, referralQualifies } from '@echo-grid-feedback/shared-types';
import type { Database } from '../../db/client';
import { customers, loyaltyAccounts, loyaltyPurchaseEvents, loyaltyReferrals, loyaltyTransactions } from '../../db/schema';
import { AppError } from '../../lib/errors';
import { moneyScaleFor } from '../money-storage';
import { FamilySettingsService, lockKey, type Tx } from './common';

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');

/**
 * D12-MASTER-R02C: referral runtime. Merchant-funded points through the existing ledger (`referral_bonus`), never Tentaship-funded. Independent of the existing
 * business referral-coupon settings. Fraud controls: no self-referral, one attribution per invitee, invitee must be new since the invitation, referrer must be a
 * member, same phone/e-mail identity refused, a per-referrer reward limit, the qualifying purchase must be a confirmed purchase of the invitee after attribution
 * inside the window, and the reward is issued exactly once (state transition under a row lock).
 */
export class ReferralService {
  private readonly settings: FamilySettingsService;
  constructor(private readonly db: Database) { this.settings = new FamilySettingsService(db); }

  async invite(businessId: string, userId: string, referrerCustomerId: string) {
    await this.settings.requireActive(businessId, 'referral');
    const [account] = await this.db.select({ id: loyaltyAccounts.id }).from(loyaltyAccounts)
      .where(and(eq(loyaltyAccounts.businessId, businessId), eq(loyaltyAccounts.customerId, referrerCustomerId), eq(loyaltyAccounts.status, 'active'))).limit(1);
    if (!account) throw new AppError('The referrer is not a member of this business.', 422, 'REFERRAL_REFERRER_NOT_MEMBER');
    const [row] = await this.db.insert(loyaltyReferrals).values({ businessId, referrerCustomerId, code: newCode(), createdBy: userId }).returning();
    return row!;
  }

  async attribute(businessId: string, code: string, inviteeCustomerId: string) {
    const config = await this.settings.requireActive(businessId, 'referral');
    return this.db.transaction(async (tx) => {
      const [ref] = await tx.select().from(loyaltyReferrals).where(and(eq(loyaltyReferrals.businessId, businessId), eq(loyaltyReferrals.code, code))).for('update').limit(1);
      if (!ref) throw new AppError('Referral not found.', 404, 'REFERRAL_NOT_FOUND');
      if (ref.status !== 'invited') throw new AppError('This invitation has already been used.', 409, 'REFERRAL_ALREADY_USED');
      await lockKey(tx, `referral-invitee:${businessId}`, inviteeCustomerId);
      const [referrerAccount] = await tx.select({ id: loyaltyAccounts.id }).from(loyaltyAccounts).where(and(eq(loyaltyAccounts.businessId, businessId), eq(loyaltyAccounts.customerId, ref.referrerCustomerId), eq(loyaltyAccounts.status, 'active'))).limit(1);
      const [existing] = await tx.select({ id: loyaltyReferrals.id }).from(loyaltyReferrals).where(and(eq(loyaltyReferrals.businessId, businessId), eq(loyaltyReferrals.inviteeCustomerId, inviteeCustomerId))).limit(1);
      const [inviteeAccount] = await tx.select({ createdAt: loyaltyAccounts.createdAt }).from(loyaltyAccounts).where(and(eq(loyaltyAccounts.businessId, businessId), eq(loyaltyAccounts.customerId, inviteeCustomerId))).limit(1);
      const [pair] = await tx.select({ id: customers.id, phone: customers.phone, email: customers.email }).from(customers).where(eq(customers.id, ref.referrerCustomerId)).limit(1);
      const [invitee] = await tx.select({ id: customers.id, phone: customers.phone, email: customers.email }).from(customers).where(eq(customers.id, inviteeCustomerId)).limit(1);
      if (!invitee) throw new AppError('Customer not found.', 404, 'CUSTOMER_NOT_FOUND');
      const sameIdentity = Boolean((pair?.phone && pair.phone === invitee.phone) || (pair?.email && pair.email.toLowerCase() === invitee.email?.toLowerCase()));
      const [rewarded] = await tx.select({ n: count() }).from(loyaltyReferrals).where(and(eq(loyaltyReferrals.businessId, businessId), eq(loyaltyReferrals.referrerCustomerId, ref.referrerCustomerId), eq(loyaltyReferrals.status, 'rewarded')));
      const verdict = evaluateAttribution({
        referrerCustomerId: ref.referrerCustomerId, inviteeCustomerId, referrerIsMember: Boolean(referrerAccount), inviteeHadActivityBeforeInvite: Boolean(inviteeAccount && inviteeAccount.createdAt < ref.createdAt),
        inviteeAlreadyAttributed: Boolean(existing), referrerRewardsSoFar: rewarded?.n ?? 0, maxRewardsPerReferrer: config.maxRewardsPerReferrer, sameVerifiedIdentity: sameIdentity,
      });
      if (!verdict.ok) throw new AppError('This referral cannot be attributed.', 422, `REFERRAL_${verdict.reason}`);
      const [done] = await tx.update(loyaltyReferrals).set({ inviteeCustomerId, status: 'attributed', attributedAt: new Date() }).where(eq(loyaltyReferrals.id, ref.id)).returning();
      return done!;
    });
  }

  async qualify(businessId: string, referralId: string, purchaseEventId: string) {
    const config = await this.settings.requireActive(businessId, 'referral');
    const scale = await moneyScaleFor(this.db, businessId);
    return this.db.transaction(async (tx) => {
      const [ref] = await tx.select().from(loyaltyReferrals).where(and(eq(loyaltyReferrals.id, referralId), eq(loyaltyReferrals.businessId, businessId))).for('update').limit(1);
      if (!ref) throw new AppError('Referral not found.', 404, 'REFERRAL_NOT_FOUND');
      // Idempotent: a reward already issued is returned as is, never issued twice.
      if (ref.status === 'rewarded') return ref;
      if (ref.status !== 'attributed' || !ref.inviteeCustomerId || !ref.attributedAt) throw new AppError('The referral is not awaiting qualification.', 409, 'REFERRAL_NOT_ATTRIBUTED');
      const [purchase] = await tx.select().from(loyaltyPurchaseEvents).where(and(eq(loyaltyPurchaseEvents.id, purchaseEventId), eq(loyaltyPurchaseEvents.businessId, businessId))).limit(1);
      if (!purchase || purchase.customerId !== ref.inviteeCustomerId || purchase.paymentStatus !== 'confirmed' || purchase.occurredAt < ref.attributedAt) {
        throw new AppError('This purchase cannot qualify the referral.', 422, 'REFERRAL_PURCHASE_INVALID');
      }
      const purchaseMinor = Math.round(Number(purchase.qualifyingAmount) * 10 ** scale);
      if (!referralQualifies(config, { purchaseMinor, attributedAt: ref.attributedAt, now: purchase.occurredAt })) throw new AppError('The purchase does not meet the referral rules.', 422, 'REFERRAL_NOT_QUALIFYING');
      const [rewardedCount] = await tx.select({ n: count() }).from(loyaltyReferrals).where(and(eq(loyaltyReferrals.businessId, businessId), eq(loyaltyReferrals.referrerCustomerId, ref.referrerCustomerId), eq(loyaltyReferrals.status, 'rewarded')));
      if ((rewardedCount?.n ?? 0) >= config.maxRewardsPerReferrer) throw new AppError('The referrer has reached the reward limit.', 422, 'REFERRAL_REFERRER_LIMIT_REACHED');
      await this.credit(tx, businessId, ref.referrerCustomerId, config.rewardPointsReferrer);
      if (config.rewardPointsInvitee > 0) await this.credit(tx, businessId, ref.inviteeCustomerId, config.rewardPointsInvitee);
      const now = new Date();
      const [done] = await tx.update(loyaltyReferrals).set({ status: 'rewarded', qualifiedAt: now, rewardedAt: now, rewardPointsReferrer: config.rewardPointsReferrer, rewardPointsInvitee: config.rewardPointsInvitee }).where(eq(loyaltyReferrals.id, ref.id)).returning();
      return done!;
    });
  }

  async list(businessId: string) {
    return this.db.select().from(loyaltyReferrals).where(eq(loyaltyReferrals.businessId, businessId));
  }

  private async credit(tx: Tx, businessId: string, customerId: string, points: number): Promise<void> {
    const [account] = await tx.select({ id: loyaltyAccounts.id }).from(loyaltyAccounts)
      .where(and(eq(loyaltyAccounts.businessId, businessId), eq(loyaltyAccounts.customerId, customerId), eq(loyaltyAccounts.status, 'active'))).for('update').limit(1);
    if (!account) throw new AppError('The member has no loyalty account.', 422, 'REFERRAL_ACCOUNT_MISSING');
    await tx.insert(loyaltyTransactions).values({ loyaltyAccountId: account.id, type: 'referral_bonus', points });
    await tx.update(loyaltyAccounts).set({ points: sqlAdd(points) }).where(eq(loyaltyAccounts.id, account.id));
  }
}
import { sql } from 'drizzle-orm';
const sqlAdd = (n: number) => sql`${loyaltyAccounts.points} + ${n}`;
