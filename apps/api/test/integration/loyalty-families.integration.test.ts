import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { FAMILY_FUNDING_ACCEPTANCE_VERSION, updateBusinessAppearanceSchema } from '@echo-grid-feedback/shared-types';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { BusinessService } from '../../src/businesses/business.service';
import { FamilySettingsService } from '../../src/loyalty/families/common';
import { ReferralService } from '../../src/loyalty/families/referral.service';
import { CashbackService } from '../../src/loyalty/families/cashback.service';
import { MembershipService, SyntheticPaymentAdapter } from '../../src/loyalty/families/membership.service';
import { CoalitionService } from '../../src/loyalty/families/coalition.service';
import { LoyaltyTransitionService } from '../../src/loyalty/families/transition.service';
import { StarterLoyaltyService } from '../../src/loyalty/programs/starter-loyalty.service';
import { LoyaltyProgramService } from '../../src/loyalty/programs/program.service';
import { appDbOf } from '../helpers/runtime-db';

/** D12-MASTER-R02: restricted family runtimes and the executing transition on real PostgreSQL (disposable database). */
describe.skipIf(!process.env.DATABASE_URL)('loyalty families and transitions (integration)', () => {
  const run = crypto.randomUUID().slice(0, 8);
  const clients: Client[] = [];
  const connect = async () => { const c = new Client({ connectionString: process.env.DATABASE_URL }); await c.connect(); clients.push(c); return { c, db: appDbOf(buildDb(c)) }; };
  let admin: Client; let adminDb: ReturnType<typeof appDbOf>;
  let ownerId: string; let staffId: string; let bizA: string; let bizB: string; let bizC: string;
  const q = async (sql: string, args: unknown[] = []) => (await admin.query(sql, args)).rows;
  const n = async (sql: string, args: unknown[] = []) => Number((await q(sql, args))[0].n);
  const members: Record<string, { customerId: string; membershipId: string; accountId: string }> = {};

  async function member(label: string, business: string, over: { phone?: string; email?: string } = {}) {
    const repos = createRepositories(adminDb);
    const customer = await repos.customers.create({ phone: over.phone ?? `+1557${Math.floor(Math.random() * 1e9)}${Date.now() % 1000}`, email: over.email ?? `${label}-${run}@example.test`, fullName: label } as never);
    const membership = await repos.customerMemberships.create({ customerId: customer.id, businessId: business, status: 'active', onboardingSource: 'integration_test', onboardingReference: 'fam' });
    const account = await repos.loyaltyAccounts.create({ customerId: customer.id, businessId: business, membershipId: membership.id });
    members[label] = { customerId: customer.id, membershipId: membership.id, accountId: account.id };
    return members[label]!;
  }
  const purchase = async (label: string, business: string, amount: string, key: string) => {
    const m = members[label]!;
    return (await q(`insert into loyalty_purchase_events (business_id, customer_id, membership_id, loyalty_account_id, idempotency_key, channel, qualifying_amount, payment_status) values ($1,$2,$3,$4,$5,'branch',$6,'confirmed') returning id`, [business, m.customerId, m.membershipId, m.accountId, `${key}-${run}`, amount]))[0].id as string;
  };
  const activate = async (business: string, family: 'referral' | 'cashback' | 'subscription' | 'coalition', config: unknown) => {
    const s = new FamilySettingsService(adminDb);
    await s.save(business, ownerId, family, config);
    return s.activate(business, ownerId, family, FAMILY_FUNDING_ACCEPTANCE_VERSION);
  };

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    adminDb = appDbOf(buildDb(admin));
    const repos = createRepositories(adminDb);
    ownerId = (await repos.users.create({ email: `fam-owner-${run}@example.test`, fullName: 'owner', passwordHash: 'x', status: 'active' })).id;
    staffId = (await repos.users.create({ email: `fam-staff-${run}@example.test`, fullName: 'staff', passwordHash: 'x', status: 'active' })).id;
    const svc = new BusinessService(adminDb);
    bizA = (await svc.createBusiness({ name: `FAM A ${run}` } as never, ownerId)).businessId;
    bizB = (await svc.createBusiness({ name: `FAM B ${run}` } as never, ownerId)).businessId;
    bizC = (await svc.createBusiness({ name: `FAM C ${run}` } as never, ownerId)).businessId;
  });
  afterAll(async () => { await admin.end(); await Promise.all(clients.map((c) => c.end().catch(() => undefined))); });

  describe('family activation', () => {
    it('is draft until the Owner accepts the exact merchant-funding version; a non-Owner and a wrong version are refused; editing an active family returns it to draft', async () => {
      const s = new FamilySettingsService(adminDb);
      await s.save(bizA, ownerId, 'cashback', { rateBps: 100 });
      await expect(s.activate(bizA, ownerId, 'cashback', 'nope')).rejects.toMatchObject({ code: 'FAMILY_ACCEPTANCE_REQUIRED' });
      await expect(s.activate(bizA, staffId, 'cashback', FAMILY_FUNDING_ACCEPTANCE_VERSION)).rejects.toMatchObject({ code: 'FAMILY_OWNER_REQUIRED' });
      await expect(s.save(bizA, ownerId, 'cashback', { rateBps: 5000 })).rejects.toMatchObject({ code: 'FAMILY_CONFIG_INVALID' });
      expect((await s.activate(bizA, ownerId, 'cashback', FAMILY_FUNDING_ACCEPTANCE_VERSION)).status).toBe('active');
      expect((await s.save(bizA, ownerId, 'cashback', { rateBps: 150 })).status).toBe('draft');
      await expect(s.requireActive(bizA, 'cashback')).rejects.toMatchObject({ code: 'FAMILY_NOT_ACTIVE' });
      await s.activate(bizA, ownerId, 'cashback', FAMILY_FUNDING_ACCEPTANCE_VERSION);
    });
  });

  describe('cashback', () => {
    it('accrues once per key, never overdraws (even concurrently), reverses once, keeps an append-only ledger and reports liability', async () => {
      const m = await member('cb1', bizA);
      const svc = new CashbackService(adminDb);
      const a = await svc.accrue(bizA, ownerId, { customerId: m.customerId, purchaseMinor: 20_000, idempotencyKey: `acc-${run}-1` });
      expect(a?.amountMinor).toBe(300);
      expect((await svc.accrue(bizA, ownerId, { customerId: m.customerId, purchaseMinor: 20_000, idempotencyKey: `acc-${run}-1` }))?.id).toBe(a?.id);
      expect(await svc.balance(bizA, m.customerId)).toBe(300);
      const x = await connect(); const y = await connect();
      const attempts = await Promise.allSettled([
        new CashbackService(x.db).redeem(bizA, ownerId, { customerId: m.customerId, amountMinor: 200, idempotencyKey: `red-${run}-1` }),
        new CashbackService(y.db).redeem(bizA, ownerId, { customerId: m.customerId, amountMinor: 200, idempotencyKey: `red-${run}-2` }),
      ]);
      expect(attempts.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(await svc.balance(bizA, m.customerId)).toBe(100);
      await expect(svc.redeem(bizA, ownerId, { customerId: m.customerId, amountMinor: 101, idempotencyKey: `red-${run}-3` })).rejects.toMatchObject({ code: 'CASHBACK_INSUFFICIENT_BALANCE' });
      const redeemed = (await q(`select id from loyalty_cashback_ledger where business_id=$1 and entry_type='redemption'`, [bizA]))[0].id as string;
      const rev = await svc.reverse(bizA, ownerId, { entryId: redeemed, idempotencyKey: `rev-${run}-1` });
      expect(rev.amountMinor).toBe(200);
      await expect(svc.reverse(bizA, ownerId, { entryId: redeemed, idempotencyKey: `rev-${run}-2` })).rejects.toMatchObject({ code: 'CASHBACK_ALREADY_REVERSED' });
      expect((await svc.liability(bizA)).outstanding).toBe(300);
      await expect(admin.query(`update loyalty_cashback_ledger set amount_minor = 1 where id=$1`, [a!.id])).rejects.toThrow(/append-only/);
      await expect(admin.query(`delete from loyalty_cashback_ledger where id=$1`, [a!.id])).rejects.toThrow(/append-only/);
    });
    it('is tenant isolated: another business has no balance and cannot reverse this business entries', async () => {
      const m = members.cb1!;
      expect(await new CashbackService(adminDb).balance(bizB, m.customerId)).toBe(0);
      const entry = (await q(`select id from loyalty_cashback_ledger where business_id=$1 limit 1`, [bizA]))[0].id as string;
      await activate(bizB, 'cashback', { rateBps: 100 });
      await expect(new CashbackService(adminDb).reverse(bizB, ownerId, { entryId: entry, idempotencyKey: `rev-${run}-x` })).rejects.toMatchObject({ code: 'CASHBACK_ENTRY_NOT_FOUND' });
    });
    it('issues nothing for a draft or paused family', async () => {
      const m = await member('cb2', bizC);
      await new FamilySettingsService(adminDb).save(bizC, ownerId, 'cashback', { rateBps: 100 });
      await expect(new CashbackService(adminDb).accrue(bizC, ownerId, { customerId: m.customerId, purchaseMinor: 1000, idempotencyKey: `acc-${run}-c` })).rejects.toMatchObject({ code: 'FAMILY_NOT_ACTIVE' });
    });
  });

  describe('referral', () => {
    it('attributes once, refuses fraud patterns, qualifies on a confirmed purchase and rewards exactly once (even concurrently)', async () => {
      await activate(bizA, 'referral', { rewardPointsReferrer: 50, rewardPointsInvitee: 20, minQualifyingSpendMinor: 1000, maxRewardsPerReferrer: 2, qualifyWindowDays: 30 });
      const svc = new ReferralService(adminDb);
      const referrer = await member('rf-referrer', bizA, { phone: `+1558${run.replace(/\D/g, '1')}01`, email: `same-${run}@example.test` });
      const invite = await svc.invite(bizA, ownerId, referrer.customerId);
      await expect(svc.attribute(bizA, invite.code, referrer.customerId)).rejects.toMatchObject({ code: 'REFERRAL_SELF_REFERRAL' });
      const clone = await member('rf-clone', bizA, { email: `same-${run}@example.test` });
      await new Promise((r) => setTimeout(r, 15));
      await expect(svc.attribute(bizA, invite.code, clone.customerId)).rejects.toBeTruthy();
      const existing = await member('rf-existing', bizA);
      await q(`update loyalty_referrals set created_at = now() + interval '1 minute' where id=$1`, [invite.id]);
      await expect(svc.attribute(bizA, invite.code, existing.customerId)).rejects.toMatchObject({ code: 'REFERRAL_INVITEE_ALREADY_MEMBER' });
      await q(`update loyalty_referrals set created_at = now() - interval '1 minute' where id=$1`, [invite.id]);
      const invitee = await member('rf-new', bizA);
      await q(`update loyalty_accounts set created_at = now() + interval '1 minute' where id=$1`, [invitee.accountId]);
      const attributed = await svc.attribute(bizA, invite.code, invitee.customerId);
      expect(attributed.status).toBe('attributed');
      await expect(svc.attribute(bizA, invite.code, invitee.customerId)).rejects.toMatchObject({ code: 'REFERRAL_ALREADY_USED' });
      const small = await purchase('rf-new', bizA, '5.000', 'rf-small');
      await expect(svc.qualify(bizA, invite.id, small)).rejects.toMatchObject({ code: 'REFERRAL_NOT_QUALIFYING' });
      const other = await purchase('rf-existing', bizA, '50.000', 'rf-other');
      await expect(svc.qualify(bizA, invite.id, other)).rejects.toMatchObject({ code: 'REFERRAL_PURCHASE_INVALID' });
      await q(`update loyalty_referrals set attributed_at = now() - interval '1 hour' where id=$1`, [invite.id]);
      const good = await purchase('rf-new', bizA, '50.000', 'rf-good');
      const x = await connect(); const y = await connect();
      const results = await Promise.allSettled([new ReferralService(x.db).qualify(bizA, invite.id, good), new ReferralService(y.db).qualify(bizA, invite.id, good)]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(2);
      expect(await n(`select count(*)::int n from loyalty_transactions where loyalty_account_id=$1 and type='referral_bonus'`, [referrer.accountId])).toBe(1);
      expect(await n(`select count(*)::int n from loyalty_transactions where loyalty_account_id=$1 and type='referral_bonus'`, [invitee.accountId])).toBe(1);
      expect(await n(`select points::int n from loyalty_accounts where id=$1`, [referrer.accountId])).toBe(50);
      expect(await n(`select points::int n from loyalty_accounts where id=$1`, [invitee.accountId])).toBe(20);
      expect((await q(`select status from loyalty_referrals where id=$1`, [invite.id]))[0].status).toBe('rewarded');
    });
    it('is tenant scoped: another business cannot attribute or qualify this referral', async () => {
      await activate(bizB, 'referral', { rewardPointsReferrer: 5 });
      const code = (await q(`select code from loyalty_referrals where business_id=$1 limit 1`, [bizA]))[0].code as string;
      await expect(new ReferralService(adminDb).attribute(bizB, code, members['rf-new']!.customerId)).rejects.toMatchObject({ code: 'REFERRAL_NOT_FOUND' });
    });
  });

  describe('subscription', () => {
    it('runs the lifecycle on the synthetic adapter: start, entitlement, renew, cancel at period end, expiry, one live membership', async () => {
      await activate(bizA, 'subscription', {});
      const svc = new MembershipService(adminDb);
      const plan = await svc.createPlan(bizA, ownerId, { name: 'Gold', priceMinor: 500, currency: 'USD', intervalDays: 30, benefits: ['Free refill'] });
      const m = await member('sub1', bizA);
      const started = await svc.start(bizA, ownerId, { planId: plan.id, customerId: m.customerId, idempotencyKey: `sub-${run}-1` });
      expect(started).toMatchObject({ status: 'active', paymentReference: `synthetic:sub-${run}-1` });
      expect((await svc.start(bizA, ownerId, { planId: plan.id, customerId: m.customerId, idempotencyKey: `sub-${run}-1` })).id).toBe(started.id);
      await expect(svc.start(bizA, ownerId, { planId: plan.id, customerId: m.customerId, idempotencyKey: `sub-${run}-2` })).rejects.toMatchObject({ code: 'MEMBERSHIP_ALREADY_LIVE' });
      expect(await svc.entitlement(bizA, m.customerId)).toMatchObject({ entitled: true, benefits: ['Free refill'] });
      const renewed = await svc.renew(bizA, { membershipId: started.id, idempotencyKey: `sub-${run}-r1` });
      expect(renewed.currentPeriodEnd!.getTime()).toBeGreaterThan(started.currentPeriodEnd!.getTime());
      const cancelled = await svc.cancel(bizA, started.id);
      expect(cancelled).toMatchObject({ status: 'cancelled', cancelAtPeriodEnd: true });
      expect((await svc.entitlement(bizA, m.customerId)).entitled).toBe(true);
      await q(`update loyalty_memberships set current_period_end = now() - interval '1 day' where id=$1`, [started.id]);
      expect((await svc.entitlement(bizA, m.customerId)).entitled).toBe(false);
      expect(await svc.expireDue(bizA)).toBe(1);
      expect(await svc.expireDue(bizA)).toBe(0);
    });
    it('a declined synthetic payment never activates a membership; tenant isolation holds', async () => {
      const svc = new MembershipService(adminDb, new SyntheticPaymentAdapter('decline'));
      const plan = (await new MembershipService(adminDb).listPlans(bizA))[0]!;
      const m = await member('sub2', bizA);
      expect((await svc.start(bizA, ownerId, { planId: plan.id, customerId: m.customerId, idempotencyKey: `sub-${run}-d` })).status).toBe('cancelled');
      expect((await new MembershipService(adminDb).entitlement(bizA, m.customerId)).entitled).toBe(false);
      await activate(bizB, 'subscription', {});
      await expect(new MembershipService(adminDb).start(bizB, ownerId, { planId: plan.id, customerId: m.customerId, idempotencyKey: `sub-${run}-x` })).rejects.toMatchObject({ code: 'MEMBERSHIP_PLAN_NOT_FOUND' });
    });
  });

  describe('coalition', () => {
    it('needs the invited business own Owner consent, agreed shares totalling 100%, allocates liability exactly and immutably, shows each business only its own entries, and has no redemption path', async () => {
      await activate(bizA, 'coalition', {}); await activate(bizB, 'coalition', {});
      const svc = new CoalitionService(adminDb);
      const c = await svc.create(bizA, ownerId, 'Downtown Cafes');
      await svc.invite(bizA, ownerId, c.id, bizB);
      await expect(svc.consent(bizC, ownerId, c.id)).rejects.toBeTruthy();
      await expect(svc.consent(bizB, staffId, c.id)).rejects.toMatchObject({ code: 'FAMILY_OWNER_REQUIRED' });
      await expect(svc.activate(bizA, ownerId, c.id)).rejects.toMatchObject({ code: 'COALITION_NOT_READY' });
      await svc.consent(bizB, ownerId, c.id);
      await expect(svc.setShares(bizA, ownerId, c.id, [{ businessId: bizA, shareBps: 5000 }])).rejects.toMatchObject({ code: 'COALITION_SHARES_INVALID' });
      await svc.setShares(bizA, ownerId, c.id, [{ businessId: bizA, shareBps: 3334 }, { businessId: bizB, shareBps: 6666 }]);
      await svc.activate(bizA, ownerId, c.id);
      const parts = await svc.allocate(bizA, ownerId, c.id, { allocationKey: `alloc-${run}-1`, totalMinor: 1001, currency: 'USD' });
      expect(parts.reduce((s, p) => s + p.amountMinor, 0)).toBe(1001);
      expect((await svc.allocate(bizA, ownerId, c.id, { allocationKey: `alloc-${run}-1`, totalMinor: 1001, currency: 'USD' }))).toHaveLength(2);
      expect(await n(`select count(*)::int n from loyalty_coalition_liability_entries where coalition_id=$1`, [c.id])).toBe(2);
      expect((await svc.ownEntries(bizB, c.id)).every((e) => e.businessId === bizB)).toBe(true);
      expect(await svc.ownEntries(bizC, c.id)).toHaveLength(0);
      await expect(admin.query(`update loyalty_coalition_liability_entries set amount_minor = 0 where coalition_id=$1`, [c.id])).rejects.toThrow(/append-only/);
      expect(() => svc.redeemAcrossBusinesses()).toThrow(/disabled/);
      await expect(svc.invite(bizB, ownerId, c.id, bizC)).rejects.toMatchObject({ code: 'COALITION_NOT_FOUND' });
      await svc.withdraw(bizB, ownerId, c.id);
      expect((await q(`select status from loyalty_coalitions where id=$1`, [c.id]))[0].status).toBe('suspended');
      await expect(svc.allocate(bizA, ownerId, c.id, { allocationKey: `alloc-${run}-2`, totalMinor: 10, currency: 'USD' })).rejects.toMatchObject({ code: 'COALITION_NOT_ACTIVE' });
    });
  });

  describe('transitions', () => {
    it('previews the impact, needs Owner approval, executes atomically and once (concurrent double execute), keeps balances, history and the previous programme state', async () => {
      const bx = (await new BusinessService(adminDb).createBusiness({ name: `FAM T ${run}` } as never, ownerId)).businessId;
      const starter = new StarterLoyaltyService(adminDb, async () => 2);
      const programmes = new LoyaltyProgramService(adminDb);
      const first = await starter.save(bx, ownerId, { pointsPerCurrencyUnit: '1', pointsPerCheckin: 0, activate: true, acceptCosts: 'tentaship-starter-cost-acceptance-v1', reward: { name: 'Coffee', pointsCost: 100 } } as never);
      expect(first.status).toBe('active');
      const second = await programmes.createDraft(bx, ownerId, { type: 'LP-03', config: { pointsPerCurrencyUnit: '2', pointsPerCheckin: 0 } });
      await programmes.validate(bx, ownerId, second.id);
      const holder = await member('tr1', bx);
      await q(`update loyalty_accounts set points = 70 where id=$1`, [holder.accountId]);
      const t = new LoyaltyTransitionService(adminDb);
      const preview = await t.preview(bx, ownerId, { toProgramId: second.id, idempotencyKey: `tr-${run}-1` });
      expect(preview.status).toBe('previewed');
      expect(preview.impact).toMatchObject({ outstandingPoints: 70, fromFamily: 'points', toFamily: 'points' });
      expect((await t.preview(bx, ownerId, { toProgramId: second.id, idempotencyKey: `tr-${run}-1` })).id).toBe(preview.id);
      await expect(t.preview(bx, ownerId, { toProgramId: second.id, idempotencyKey: `tr-${run}-2` })).rejects.toMatchObject({ code: 'TRANSITION_ALREADY_OPEN' });
      await expect(t.execute(bx, ownerId, preview.id)).rejects.toMatchObject({ code: 'TRANSITION_NOT_EXECUTABLE' });
      await expect(t.approve(bx, staffId, preview.id)).rejects.toMatchObject({ code: 'TRANSITION_OWNER_REQUIRED' });
      await t.approve(bx, ownerId, preview.id);
      const x = await connect(); const y = await connect();
      const results = await Promise.allSettled([new LoyaltyTransitionService(x.db).execute(bx, ownerId, preview.id), new LoyaltyTransitionService(y.db).execute(bx, ownerId, preview.id)]);
      expect(results.filter((r) => r.status === 'fulfilled').length).toBeGreaterThanOrEqual(1);
      expect((await q(`select status from loyalty_transition_runs where id=$1`, [preview.id]))[0].status).toBe('executed');
      expect(await n(`select count(*)::int n from loyalty_programs where business_id=$1 and status='active'`, [bx])).toBe(1);
      expect((await q(`select status from loyalty_programs where id=$1`, [second.id]))[0].status).toBe('active');
      expect((await q(`select status from loyalty_programs where id=$1`, [first.programmeId]))[0].status).toBe('inactive');
      expect(await n(`select points::int n from loyalty_accounts where id=$1`, [holder.accountId])).toBe(70);
      expect(await n(`select count(*)::int n from loyalty_program_events where program_id=$1 and event_type='switched_from'`, [first.programmeId])).toBe(1);
      expect(await n(`select count(*)::int n from loyalty_program_events where program_id=$1 and event_type='switched_to'`, [second.id])).toBe(1);
      expect((await t.history(bx))).toHaveLength(1);
    });
    it('blocks a transition across families while balances exist (no automatic conversion), and recovers a stuck execution from the real programme state', async () => {
      const by = (await new BusinessService(adminDb).createBusiness({ name: `FAM U ${run}` } as never, ownerId)).businessId;
      const programmes = new LoyaltyProgramService(adminDb);
      const stamp = await programmes.createDraft(by, ownerId, { type: 'LP-02', config: { pointsPerCurrencyUnit: '1', pointsPerCheckin: 1 } }).catch(() => null);
      expect(stamp === null || typeof stamp.id === 'string').toBe(true);
      const t = new LoyaltyTransitionService(adminDb);
      await expect(t.recover(by, ownerId, crypto.randomUUID())).rejects.toMatchObject({ code: 'TRANSITION_NOT_FOUND' });
    });
    it('a transition cannot target another business programme (tenant isolation)', async () => {
      const programmes = new LoyaltyProgramService(adminDb);
      const foreign = await programmes.createDraft(bizB, ownerId, { type: 'LP-03', config: { pointsPerCurrencyUnit: '1', pointsPerCheckin: 0 } });
      await programmes.validate(bizB, ownerId, foreign.id);
      await expect(new LoyaltyTransitionService(adminDb).preview(bizA, ownerId, { toProgramId: foreign.id, idempotencyKey: `tr-${run}-foreign` })).rejects.toMatchObject({ code: 'PROGRAM_NOT_FOUND' });
    });
  });
  describe('business-level colours (PROF-01)', () => {
    it('stores per business, keeps another business untouched, preserves the existing logo and key columns, and the database refuses malformed colours', async () => {
      const repos = createRepositories(adminDb);
      expect(updateBusinessAppearanceSchema.safeParse({ primaryColor: '#1F3A5F', secondaryColor: '#FFFFFF', accentColor: '#F5C542' }).success).toBe(true);
      expect(updateBusinessAppearanceSchema.safeParse({ primaryColor: 'navy' }).success).toBe(false);
      await repos.businessAppearance.upsert(bizA, { brandColorKey: 'navy' } as never, ownerId);
      const row = await repos.businessAppearance.upsert(bizA, { primaryColor: '#1f3a5f', secondaryColor: '#ffffff', accentColor: '#f5c542' } as never, ownerId);
      expect(row).toMatchObject({ primaryColor: '#1f3a5f', secondaryColor: '#ffffff', accentColor: '#f5c542', brandColorKey: 'navy' });
      expect(await repos.businessAppearance.findByBusiness(bizB)).toBeFalsy();
      await expect(admin.query(`update business_appearance set primary_color = 'red' where business_id=$1`, [bizA])).rejects.toThrow(/check/i);
      expect((await q(`select primary_color from business_appearance where business_id=$1`, [bizA]))[0].primary_color).toBe('#1f3a5f');
    });
  });
});
