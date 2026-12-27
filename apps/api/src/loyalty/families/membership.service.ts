import { and, eq, lte, sql } from 'drizzle-orm';
import { entitlementActive, membershipPlanSchema, nextMembershipSubscriptionStatus, type MembershipSubscriptionEvent } from '@echo-grid-feedback/shared-types';
import type { Database } from '../../db/client';
import { loyaltyAccounts, loyaltyMembershipPlans, loyaltyMemberships } from '../../db/schema';
import { AppError } from '../../lib/errors';
import { FamilySettingsService, lockKey } from './common';

/**
 * Isolated payment-adapter interface. ONLY the synthetic adapter exists: it never calls a provider, collects no money and returns a deterministic synthetic
 * reference. A real provider needs Owner approval, a verified payment infrastructure and its own adapter implementing this interface; nothing here selects one.
 */
export interface PaymentAdapter {
  readonly kind: 'synthetic';
  charge(input: { businessId: string; customerId: string; amountMinor: number; currency: string; idempotencyKey: string }): Promise<{ ok: boolean; reference: string }>;
}
export class SyntheticPaymentAdapter implements PaymentAdapter {
  readonly kind = 'synthetic' as const;
  constructor(private readonly outcome: 'approve' | 'decline' = 'approve') {}
  async charge(input: { idempotencyKey: string }) { return { ok: this.outcome === 'approve', reference: `synthetic:${input.idempotencyKey}` }; }
}

const DAY = 86_400_000;

/** D12-MASTER-R02E: membership plans, the subscription lifecycle (pure state machine) and entitlement. Real billing is not implemented: charges go through the adapter. */
export class MembershipService {
  private readonly settings: FamilySettingsService;
  constructor(private readonly db: Database, private readonly payments: PaymentAdapter = new SyntheticPaymentAdapter()) { this.settings = new FamilySettingsService(db); }

  async createPlan(businessId: string, userId: string, input: unknown) {
    await this.settings.requireActive(businessId, 'subscription');
    const parsed = membershipPlanSchema.safeParse(input);
    if (!parsed.success) throw new AppError('The plan is not valid.', 422, 'MEMBERSHIP_PLAN_INVALID');
    const [row] = await this.db.insert(loyaltyMembershipPlans).values({ businessId, ...parsed.data, status: 'active', createdBy: userId }).returning();
    return row!;
  }
  listPlans(businessId: string) { return this.db.select().from(loyaltyMembershipPlans).where(eq(loyaltyMembershipPlans.businessId, businessId)); }

  async start(businessId: string, userId: string, input: { planId: string; customerId: string; idempotencyKey: string }) {
    await this.settings.requireActive(businessId, 'subscription');
    return this.db.transaction(async (tx) => {
      await lockKey(tx, `membership:${businessId}`, input.customerId);
      const [plan] = await tx.select().from(loyaltyMembershipPlans).where(and(eq(loyaltyMembershipPlans.id, input.planId), eq(loyaltyMembershipPlans.businessId, businessId), eq(loyaltyMembershipPlans.status, 'active'))).limit(1);
      if (!plan) throw new AppError('Plan not found.', 404, 'MEMBERSHIP_PLAN_NOT_FOUND');
      const [account] = await tx.select({ id: loyaltyAccounts.id }).from(loyaltyAccounts).where(and(eq(loyaltyAccounts.businessId, businessId), eq(loyaltyAccounts.customerId, input.customerId), eq(loyaltyAccounts.status, 'active'))).limit(1);
      if (!account) throw new AppError('The customer is not a member of this business.', 422, 'MEMBERSHIP_NOT_MEMBER');
      const [live] = await tx.select().from(loyaltyMemberships).where(and(eq(loyaltyMemberships.businessId, businessId), eq(loyaltyMemberships.customerId, input.customerId), sql`${loyaltyMemberships.status} IN ('pending','active','past_due')`)).limit(1);
      if (live) {
        if (live.paymentReference === `synthetic:${input.idempotencyKey}`) return live;
        throw new AppError('The customer already has a live membership.', 409, 'MEMBERSHIP_ALREADY_LIVE');
      }
      const [row] = await tx.insert(loyaltyMemberships).values({ businessId, planId: plan.id, customerId: input.customerId, status: 'pending', createdBy: userId }).returning();
      const charge = await this.payments.charge({ businessId, customerId: input.customerId, amountMinor: plan.priceMinor, currency: plan.currency, idempotencyKey: input.idempotencyKey });
      return this.apply(tx, row!.id, businessId, charge.ok ? 'payment_confirmed' : 'payment_failed', charge.reference, plan.intervalDays);
    });
  }

  private async apply(tx: Parameters<Parameters<Database['transaction']>[0]>[0], id: string, businessId: string, event: MembershipSubscriptionEvent, reference: string | null, intervalDays?: number) {
    const [m] = await tx.select().from(loyaltyMemberships).where(and(eq(loyaltyMemberships.id, id), eq(loyaltyMemberships.businessId, businessId))).for('update').limit(1);
    if (!m) throw new AppError('Membership not found.', 404, 'MEMBERSHIP_NOT_FOUND');
    const next = nextMembershipSubscriptionStatus(m.status as never, event);
    if (!next) throw new AppError('That change is not allowed for this membership.', 409, 'MEMBERSHIP_TRANSITION_REFUSED');
    const now = new Date();
    const grant = event === 'payment_confirmed' || event === 'renew_confirmed';
    let days = intervalDays;
    if (grant && days === undefined) {
      const [plan] = await tx.select({ d: loyaltyMembershipPlans.intervalDays }).from(loyaltyMembershipPlans).where(eq(loyaltyMembershipPlans.id, m.planId)).limit(1);
      days = plan?.d ?? 30;
    }
    const base = grant && m.currentPeriodEnd && m.currentPeriodEnd > now && m.status === 'active' ? m.currentPeriodEnd : now;
    const [row] = await tx.update(loyaltyMemberships).set({
      status: next, updatedAt: now, paymentReference: reference ?? m.paymentReference,
      ...(grant ? { currentPeriodStart: base, currentPeriodEnd: new Date(base.getTime() + (days ?? 30) * DAY), cancelAtPeriodEnd: false } : {}),
      ...(event === 'cancel' ? { cancelAtPeriodEnd: m.status === 'active' } : {}),
    }).where(eq(loyaltyMemberships.id, m.id)).returning();
    return row!;
  }

  async renew(businessId: string, input: { membershipId: string; idempotencyKey: string }) {
    await this.settings.requireActive(businessId, 'subscription');
    return this.db.transaction(async (tx) => {
      const [m] = await tx.select().from(loyaltyMemberships).where(and(eq(loyaltyMemberships.id, input.membershipId), eq(loyaltyMemberships.businessId, businessId))).for('update').limit(1);
      if (!m) throw new AppError('Membership not found.', 404, 'MEMBERSHIP_NOT_FOUND');
      if (m.paymentReference === `synthetic:${input.idempotencyKey}`) return m;
      const [plan] = await tx.select().from(loyaltyMembershipPlans).where(eq(loyaltyMembershipPlans.id, m.planId)).limit(1);
      const charge = await this.payments.charge({ businessId, customerId: m.customerId, amountMinor: plan!.priceMinor, currency: plan!.currency, idempotencyKey: input.idempotencyKey });
      return this.apply(tx, m.id, businessId, charge.ok ? 'renew_confirmed' : 'payment_failed', charge.reference);
    });
  }

  async cancel(businessId: string, membershipId: string) {
    return this.db.transaction((tx) => this.apply(tx, membershipId, businessId, 'cancel', null));
  }

  /** Marks every membership whose paid period has ended as expired (idempotent; safe to run repeatedly). */
  async expireDue(businessId: string, now = new Date()): Promise<number> {
    const rows = await this.db.update(loyaltyMemberships).set({ status: 'expired', updatedAt: now })
      .where(and(eq(loyaltyMemberships.businessId, businessId), sql`${loyaltyMemberships.status} IN ('active','past_due','cancelled')`, lte(loyaltyMemberships.currentPeriodEnd, now), sql`NOT (${loyaltyMemberships.status} = 'cancelled' AND ${loyaltyMemberships.currentPeriodEnd} IS NULL)`)).returning({ id: loyaltyMemberships.id });
    return rows.length;
  }

  async entitlement(businessId: string, customerId: string, now = new Date()): Promise<{ entitled: boolean; membershipId: string | null; benefits: string[] }> {
    const rows = await this.db.select({ m: loyaltyMemberships, benefits: loyaltyMembershipPlans.benefits }).from(loyaltyMemberships)
      .innerJoin(loyaltyMembershipPlans, eq(loyaltyMembershipPlans.id, loyaltyMemberships.planId))
      .where(and(eq(loyaltyMemberships.businessId, businessId), eq(loyaltyMemberships.customerId, customerId)));
    const hit = rows.find((r) => entitlementActive({ status: r.m.status as never, currentPeriodEnd: r.m.currentPeriodEnd, cancelAtPeriodEnd: r.m.cancelAtPeriodEnd }, now));
    return hit ? { entitled: true, membershipId: hit.m.id, benefits: hit.benefits as string[] } : { entitled: false, membershipId: null, benefits: [] };
  }
}
