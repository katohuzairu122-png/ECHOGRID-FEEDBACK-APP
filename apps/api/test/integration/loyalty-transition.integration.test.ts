import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { BusinessService } from '../../src/businesses/business.service';
import { LoyaltyAccountService } from '../../src/loyalty/loyalty-account.service';
import { LoyaltyProgramService } from '../../src/loyalty/programs/program.service';
import { listAvailableEntitlements, redeemAccountEntitlement } from '../../src/loyalty/programs/entitlement.service';
import { appDbOf } from '../helpers/runtime-db';
import { StaffMfaService, TRANSITION_MFA_ACTION } from '../../src/staff-mfa/staff-mfa.service';

/**
 * D12-MASTER-R02 (R03): the executable programme transition, proved against a disposable PostgreSQL database. It never converts balances: it replaces the one
 * active programme in a single transaction, refuses a cross-family switch while obligations exist, binds execution to the previewed state, is idempotent and rolls back whole.
 */
describe.skipIf(!process.env.DATABASE_URL)('loyalty transition runtime (synthetic, local)', () => {
  const run = crypto.randomUUID().slice(0, 8);
  let admin: Client;
  let admin2: Client;
  let repos: ReturnType<typeof createRepositories>;
  let programmes: LoyaltyProgramService;
  let programmes2: LoyaltyProgramService;
  let loyalty: LoyaltyAccountService;
  let ownerId: string;
  let managerId: string;
  let otherOwnerId: string;
  let businessId: string;
  let otherBusinessId: string;
  let branchId: string;
  let rewardId: string;
  let member: { customerId: string; accountId: string };

  const draftAndValidate = async (type: string, config: Record<string, unknown>) => {
    const draft = await programmes.createDraft(businessId, ownerId, { type, config });
    await programmes.validate(businessId, ownerId, draft.id);
    return draft.id;
  };
  const stamps = (threshold: number) => ({ stampThreshold: threshold, rewardId, stampExpiryDays: null, resetPolicy: 'on_completion' });
  const buy = (key: string, amount = 5) => loyalty.recordPurchase({ businessId, branchId, accountId: member.accountId, purchaseAmount: amount, idempotencyKey: `${run}-${key}`, channel: 'branch', staffUserId: ownerId });
  const activeId = async () => (await admin.query(`select id from loyalty_programs where business_id=$1 and status='active'`, [businessId])).rows[0]?.id as string | undefined;
  const points = async () => Number((await admin.query(`select coalesce(sum(points),0) as p from loyalty_accounts where business_id=$1`, [businessId])).rows[0].p);
  const eventsWithKey = async (key: string) => (await admin.query(`select event_type from loyalty_program_events where business_id=$1 and metadata->>'transitionKey'=$2`, [businessId, key])).rows.length;

  /** Every execution needs a one-time second-factor proof bound to (user, business, action, digest); the real issuing path is covered in loyalty-families-http. Here a proof row is inserted directly. */
  const exec = async (svc: LoyaltyProgramService, biz: string, user: string, input: { targetProgramId: string; idempotencyKey: string; ownerAcknowledged: boolean; impactDigest: string }) => {
    const digest = /^[a-f0-9]{64}$/.test(input.impactDigest) ? input.impactDigest : 'f'.repeat(64);
    const proof = (await admin.query(`insert into staff_mfa_action_proofs (user_id, business_id, action, digest, expires_at) values ($1,$2,$3,$4, now() + interval '2 minutes') returning id`, [user, biz, TRANSITION_MFA_ACTION, digest])).rows[0].id as string;
    return svc.executeTransition(biz, user, input, { service: new StaffMfaService(appDbOf(buildDb(admin)), 'transition-test-mfa-key-0001'), proofId: proof });
  };
  const transition = async (target: string, key: string, over: Partial<{ ownerAcknowledged: boolean; impactDigest: string }> = {}) => {
    const preview = await programmes.previewTransition(businessId, ownerId, target);
    return exec(programmes, businessId, ownerId, { targetProgramId: target, idempotencyKey: key, ownerAcknowledged: true, impactDigest: preview.impactDigest, ...over });
  };

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL });
    admin2 = new Client({ connectionString: process.env.DATABASE_URL });
    await Promise.all([admin.connect(), admin2.connect()]);
    const db = buildDb(admin);
    repos = createRepositories(db);
    programmes = new LoyaltyProgramService(appDbOf(db));
    programmes2 = new LoyaltyProgramService(appDbOf(buildDb(admin2)));
    loyalty = new LoyaltyAccountService(appDbOf(db));
    ownerId = (await repos.users.create({ email: `tr-owner-${run}@example.test`, fullName: 'owner', passwordHash: 'x', status: 'active' })).id;
    managerId = (await repos.users.create({ email: `tr-manager-${run}@example.test`, fullName: 'manager', passwordHash: 'x', status: 'active' })).id;
    otherOwnerId = (await repos.users.create({ email: `tr-other-${run}@example.test`, fullName: 'other', passwordHash: 'x', status: 'active' })).id;
    businessId = (await new BusinessService(appDbOf(db)).createBusiness({ name: `Transition ${run}` } as never, ownerId)).businessId;
    otherBusinessId = (await new BusinessService(appDbOf(db)).createBusiness({ name: `Other ${run}` } as never, otherOwnerId)).businessId;
    const managerRole = await repos.roles.findByName(businessId, 'Manager');
    await repos.userBusinessRoles.grant({ userId: managerId, businessId, roleId: managerRole!.id } as never);
    branchId = (await repos.branches.create({ businessId, name: 'Main', slug: `tr-${run}` })).id;
    rewardId = (await repos.loyaltyRewards.create({ businessId, name: 'Free coffee', type: 'free_item', status: 'active', createdBy: ownerId } as never)).id;
    const customer = await repos.customers.create({ phone: `+1555${Math.floor(Math.random() * 1e9)}${Date.now() % 1000}` });
    const membership = await repos.customerMemberships.create({ customerId: customer.id, businessId, status: 'active', onboardingSource: 'integration_test', onboardingReference: `tr-${run}` } as never);
    const account = await repos.loyaltyAccounts.create({ customerId: customer.id, businessId, membershipId: membership.id });
    member = { customerId: customer.id, accountId: account.id };
    // Start: an active stamp programme (frequency family) with one earned, unredeemed reward waiting.
    const first = await draftAndValidate('LP-01', stamps(3));
    await programmes.activate(businessId, ownerId, first);
    for (const i of [1, 2, 3]) await buy(`stamp-${i}`);
  });
  afterAll(async () => { await Promise.all([admin.end(), admin2.end()]); });

  it('authorization and tenant isolation: only the Owner previews or executes, and another business cannot see the programme', async () => {
    const target = await draftAndValidate('LP-01', stamps(4));
    await expect(programmes.previewTransition(businessId, managerId, target)).rejects.toMatchObject({ code: 'PROGRAM_OWNER_REQUIRED', status: 403 });
    await expect(exec(programmes, businessId, managerId, { targetProgramId: target, idempotencyKey: `${run}-mgr-0001`, ownerAcknowledged: true, impactDigest: 'a'.repeat(64) })).rejects.toMatchObject({ code: 'PROGRAM_OWNER_REQUIRED' });
    // The other business's Owner, using that business as their verified context, cannot reach a programme id that belongs to this one.
    await expect(programmes.previewTransition(otherBusinessId, otherOwnerId, target)).rejects.toMatchObject({ code: 'PROGRAM_NOT_FOUND', status: 404 });
    // And the other Owner is not an Owner of this business.
    await expect(programmes.previewTransition(businessId, otherOwnerId, target)).rejects.toMatchObject({ code: 'PROGRAM_OWNER_REQUIRED' });
    expect(await activeId()).toBeDefined();
  });

  it('refuses a cross-family switch while an earned reward is outstanding: no conversion policy is authorised', async () => {
    const before = await activeId();
    const points3 = await draftAndValidate('LP-03', { pointsPerCurrencyUnit: '1', pointsPerCheckin: 0 });
    const preview = await programmes.previewTransition(businessId, ownerId, points3);
    expect(preview.impact).toMatchObject({ availableEntitlements: 1, currentType: 'LP-01', targetType: 'LP-03' });
    expect(preview.executable).toBe(false);
    expect(preview.assessment.blockers).toContain('CONVERSION_POLICY_NOT_AUTHORISED');
    await expect(exec(programmes, businessId, ownerId, { targetProgramId: points3, idempotencyKey: `${run}-cross-001`, ownerAcknowledged: true, impactDigest: preview.impactDigest })).rejects.toMatchObject({ code: 'TRANSITION_BLOCKED', status: 422 });
    expect(await activeId()).toBe(before);
    expect(await eventsWithKey(`${run}-cross-001`)).toBe(0);
  });

  it('same-family transition preserves the pending reward, needs acknowledgement and the previewed digest, and is idempotent', async () => {
    const before = (await activeId())!;
    const next = await draftAndValidate('LP-01', stamps(5));
    const preview = await programmes.previewTransition(businessId, ownerId, next);
    expect(preview).toMatchObject({ executable: true, acknowledgementRequired: true });
    const key = `${run}-same-0001`;
    await expect(exec(programmes, businessId, ownerId, { targetProgramId: next, idempotencyKey: key, ownerAcknowledged: false, impactDigest: preview.impactDigest })).rejects.toMatchObject({ code: 'OWNER_ACKNOWLEDGEMENT_REQUIRED' });
    await expect(exec(programmes, businessId, ownerId, { targetProgramId: next, idempotencyKey: 'short', ownerAcknowledged: true, impactDigest: preview.impactDigest })).rejects.toMatchObject({ code: 'TRANSITION_KEY_INVALID' });
    await expect(exec(programmes, businessId, ownerId, { targetProgramId: next, idempotencyKey: key, ownerAcknowledged: true, impactDigest: 'f'.repeat(64) })).rejects.toMatchObject({ code: 'TRANSITION_IMPACT_CHANGED', status: 409 });
    expect(await activeId()).toBe(before);

    const done = await exec(programmes, businessId, ownerId, { targetProgramId: next, idempotencyKey: key, ownerAcknowledged: true, impactDigest: preview.impactDigest });
    expect(done).toMatchObject({ replayed: false });
    expect(await activeId()).toBe(next);
    expect((await admin.query(`select status from loyalty_programs where id=$1`, [before])).rows[0].status).toBe('inactive');
    // The earned reward is untouched and still redeemable under the terms it was earned under.
    const waiting = await listAvailableEntitlements(buildDb(admin), { businessId, accountId: member.accountId, branchId });
    expect(waiting).toHaveLength(1);
    const events = (await admin.query(`select event_type, metadata from loyalty_program_events where business_id=$1 and metadata->>'transitionKey'=$2`, [businessId, key])).rows;
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ event_type: 'switched_to', metadata: { transitionKey: key, impactDigest: preview.impactDigest, availableEntitlements: 1 } });

    // Replaying the same request changes nothing and writes no second event.
    const replay = await exec(programmes, businessId, ownerId, { targetProgramId: next, idempotencyKey: key, ownerAcknowledged: true, impactDigest: preview.impactDigest });
    expect(replay).toMatchObject({ replayed: true });
    expect(await eventsWithKey(key)).toBe(1);
    // The key cannot be reused for a different transition.
    const other = await draftAndValidate('LP-01', stamps(6));
    await expect(exec(programmes, businessId, ownerId, { targetProgramId: other, idempotencyKey: key, ownerAcknowledged: true, impactDigest: (await programmes.previewTransition(businessId, ownerId, other)).impactDigest })).rejects.toMatchObject({ code: 'TRANSITION_KEY_REUSED' });

    await redeemAccountEntitlement(buildDb(admin), { businessId, accountId: member.accountId, entitlementId: waiting[0]!.id, redeemedBy: ownerId });
  });

  it('cross-family transition runs once nothing is outstanding, then points survive a same-family switch unchanged', async () => {
    const points3 = await draftAndValidate('LP-03', { pointsPerCurrencyUnit: '1', pointsPerCheckin: 0 });
    const preview = await programmes.previewTransition(businessId, ownerId, points3);
    expect(preview.impact).toMatchObject({ availableEntitlements: 0, outstandingPoints: 0 });
    expect(preview.executable).toBe(true);
    await transition(points3, `${run}-cross-002`);
    expect(await activeId()).toBe(points3);

    await buy('points-1', 40);
    const held = await points();
    expect(held).toBeGreaterThan(0);
    const fixed = await draftAndValidate('LP-02', { pointsPerPurchase: 10, minimumPurchaseAmount: '1.00' });
    const p2 = await programmes.previewTransition(businessId, ownerId, fixed);
    expect(p2.impact.outstandingPoints).toBe(held);
    expect(p2.executable).toBe(true); // points -> points: no conversion involved
    await transition(fixed, `${run}-points-002`);
    expect(await activeId()).toBe(fixed);
    expect(await points()).toBe(held); // balance untouched
  });

  it('a preview is bound to the state it showed: changed balances make execution fail until it is previewed again', async () => {
    const target = await draftAndValidate('LP-03', { pointsPerCurrencyUnit: '2', pointsPerCheckin: 0 });
    const stale = await programmes.previewTransition(businessId, ownerId, target);
    await buy('points-2', 12);
    await expect(exec(programmes, businessId, ownerId, { targetProgramId: target, idempotencyKey: `${run}-stale-001`, ownerAcknowledged: true, impactDigest: stale.impactDigest })).rejects.toMatchObject({ code: 'TRANSITION_IMPACT_CHANGED' });
    expect(await eventsWithKey(`${run}-stale-001`)).toBe(0);
    await transition(target, `${run}-stale-002`); // a fresh preview works
    expect(await activeId()).toBe(target);
  });

  it('failure recovery: an activation that fails after the policy checks rolls everything back, keeps the previous programme active and does not consume the key', async () => {
    // A clean business, so the switch is allowed by policy (same family, nothing outstanding) and the failure is the activation itself.
    const biz = (await new BusinessService(appDbOf(buildDb(admin))).createBusiness({ name: `Recovery ${run}` } as never, ownerId)).businessId;
    const mkReward = async (name: string) => (await repos.loyaltyRewards.create({ businessId: biz, name, type: 'free_item', status: 'active', createdBy: ownerId } as never)).id;
    const [rewardA, rewardB] = [await mkReward('A'), await mkReward('B')];
    const mk = async (rewardRef: string, threshold: number) => {
      const draft = await programmes.createDraft(biz, ownerId, { type: 'LP-01', config: { stampThreshold: threshold, rewardId: rewardRef, stampExpiryDays: null, resetPolicy: 'on_completion' } });
      await programmes.validate(biz, ownerId, draft.id);
      return draft.id;
    };
    const current = await mk(rewardA, 3);
    await programmes.activate(biz, ownerId, current);
    const target = await mk(rewardB, 4);
    const preview = await programmes.previewTransition(biz, ownerId, target);
    expect(preview.executable).toBe(true);
    await admin.query(`update loyalty_rewards set status='inactive' where id=$1`, [rewardB]); // breaks the target's reference after validation
    const key = `${run}-fail-0001`;
    const req = { targetProgramId: target, idempotencyKey: key, ownerAcknowledged: true, impactDigest: preview.impactDigest };
    const failure = await exec(programmes, biz, ownerId, req).then(() => null, (e: { code?: string; status?: number }) => e);
    expect(failure).not.toBeNull();
    expect(failure).not.toMatchObject({ code: 'TRANSITION_BLOCKED' }); // it got as far as the activation
    const active = async () => (await admin.query(`select id from loyalty_programs where business_id=$1 and status='active'`, [biz])).rows.map((r) => r.id);
    expect(await active()).toEqual([current]);
    expect((await admin.query(`select count(*)::int as n from loyalty_program_events where business_id=$1 and metadata->>'transitionKey'=$2`, [biz, key])).rows[0].n).toBe(0);
    expect((await admin.query(`select status from loyalty_programs where id=$1`, [target])).rows[0].status).toBe('validated');
    // Repair and retry with the same key: it was never consumed, and it now succeeds.
    await admin.query(`update loyalty_rewards set status='active' where id=$1`, [rewardB]);
    const retry = await exec(programmes, biz, ownerId, { ...req, impactDigest: (await programmes.previewTransition(biz, ownerId, target)).impactDigest });
    expect(retry.replayed).toBe(false);
    expect(await active()).toEqual([target]);
  });

  it('two simultaneous transitions to the same programme leave exactly one active programme and one switch event', async () => {
    const cur = (await activeId())!;
    const tgt = await draftAndValidate('LP-02', { pointsPerPurchase: 7, minimumPurchaseAmount: '1.00' });
    const digest = (await programmes.previewTransition(businessId, ownerId, tgt)).impactDigest;
    const attempts = await Promise.allSettled([
      exec(programmes, businessId, ownerId, { targetProgramId: tgt, idempotencyKey: `${run}-race-0001`, ownerAcknowledged: true, impactDigest: digest }),
      exec(programmes2, businessId, ownerId, { targetProgramId: tgt, idempotencyKey: `${run}-race-0002`, ownerAcknowledged: true, impactDigest: digest }),
    ]);
    expect(attempts.filter((a) => a.status === 'fulfilled')).toHaveLength(1);
    expect((await admin.query(`select count(*)::int as n from loyalty_programs where business_id=$1 and status='active'`, [businessId])).rows[0].n).toBe(1);
    expect(await activeId()).toBe(tgt);
    expect((await admin.query(`select count(*)::int as n from loyalty_program_events where business_id=$1 and program_id=$2 and event_type='switched_to'`, [businessId, tgt])).rows[0].n).toBe(1);
    expect(cur).not.toBe(tgt);
  });
});
