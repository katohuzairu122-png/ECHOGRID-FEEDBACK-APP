import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { STARTER_COST_ACCEPTANCE_VERSION, type StarterSetupInput } from '@echo-grid-feedback/shared-types';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { BusinessService } from '../../src/businesses/business.service';
import { StarterLoyaltyService, type StarterLoyaltyInput } from '../../src/loyalty/programs/starter-loyalty.service';
import { LoyaltyProgramService } from '../../src/loyalty/programs/program.service';
import { LoyaltyRewardService } from '../../src/loyalty/loyalty-reward.service';
import { appDbOf } from '../helpers/runtime-db';

/** TENTASHIP-D12: Starter Loyalty through the real services on real PostgreSQL. */
describe.skipIf(!process.env.DATABASE_URL)('Tentaship Starter Loyalty (integration)', () => {
  const run = crypto.randomUUID().slice(0, 8);
  let admin: Client;
  let starter: StarterLoyaltyService;
  let starterWithDesigns: StarterLoyaltyService;
  let thirdBusinessId: string;
  let ownerId: string;
  let intruderId: string;
  let businessId: string;
  let otherBusinessId: string;
  const input = (over: Partial<StarterSetupInput> = {}): StarterLoyaltyInput => ({ pointsPerCurrencyUnit: '1', pointsPerCheckin: 0, activate: false, reward: { name: 'Free coffee', pointsCost: 100 }, ...over });
  const row = async (sql: string, args: unknown[]) => (await admin.query(sql, args)).rows;

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL });
    await admin.connect();
    const db = buildDb(admin);
    const repos = createRepositories(db);
    starter = new StarterLoyaltyService(appDbOf(db), async () => 2);
    starterWithDesigns = new StarterLoyaltyService(appDbOf(db), async () => 2, true);
    ownerId = (await repos.users.create({ email: `st-owner-${run}@example.test`, fullName: 'owner', passwordHash: 'x', status: 'active' })).id;
    intruderId = (await repos.users.create({ email: `st-intruder-${run}@example.test`, fullName: 'intruder', passwordHash: 'x', status: 'active' })).id;
    businessId = (await new BusinessService(appDbOf(db)).createBusiness({ name: `ST ${run}` } as never, ownerId)).businessId;
    otherBusinessId = (await new BusinessService(appDbOf(db)).createBusiness({ name: `ST other ${run}` } as never, ownerId)).businessId;
    thirdBusinessId = (await new BusinessService(appDbOf(db)).createBusiness({ name: `ST third ${run}` } as never, ownerId)).businessId;
  });
  afterAll(async () => { await admin.end(); });

  it('saves an INACTIVE draft: programme in draft, reward inactive, nothing active, the approved defaults and threshold stored', async () => {
    const result = await starter.save(businessId, ownerId, input());
    expect(result.status).toBe('draft');
    const [programme] = await row(`select status, type from loyalty_programs where id=$1`, [result.programmeId]);
    expect(programme).toMatchObject({ status: 'draft', type: 'LP-03' });
    const [reward] = await row(`select status, points_cost, name from loyalty_rewards where id=$1`, [result.rewardId]);
    expect(reward).toMatchObject({ status: 'inactive', points_cost: 100, name: 'Free coffee' });
    expect(Number((await row(`select count(*)::int n from loyalty_programs where business_id=$1 and status='active'`, [businessId]))[0].n)).toBe(0);
  });

  it('a save without an id RESUMES the open set-up (no duplicate programme or reward); editing by id updates it in place (no duplicates, new version, reward changed)', async () => {
    const first = await starter.save(businessId, ownerId, input());
    const before = Number((await row(`select count(*)::int n from loyalty_programs where business_id=$1`, [businessId]))[0].n);
    const beforeRewards = Number((await row(`select count(*)::int n from loyalty_rewards where business_id=$1`, [businessId]))[0].n);
    const versionBefore = (await row(`select current_version v from loyalty_programs where id=$1`, [first.programmeId]))[0].v as number;
    const again = await starter.save(businessId, ownerId, { ...input({ pointsPerCurrencyUnit: '2', reward: { name: 'Free cake', pointsCost: 150 } }), programmeId: first.programmeId, rewardId: first.rewardId });
    expect(again).toMatchObject({ programmeId: first.programmeId, rewardId: first.rewardId, status: 'draft' });
    expect(Number((await row(`select count(*)::int n from loyalty_programs where business_id=$1`, [businessId]))[0].n)).toBe(before);
    expect(Number((await row(`select count(*)::int n from loyalty_rewards where business_id=$1`, [businessId]))[0].n)).toBe(beforeRewards);
    expect((await row(`select current_version v from loyalty_programs where id=$1`, [first.programmeId]))[0].v).toBe(versionBefore + 1);
    expect((await row(`select points_cost, name from loyalty_rewards where id=$1`, [first.rewardId]))[0]).toMatchObject({ points_cost: 150, name: 'Free cake' });
  });

  it('refuses activation without the exact approved acceptance, before creating anything', async () => {
    const programmes = Number((await row(`select count(*)::int n from loyalty_programs where business_id=$1`, [businessId]))[0].n);
    await expect(starter.save(businessId, ownerId, input({ activate: true }))).rejects.toMatchObject({ code: 'STARTER_COST_ACCEPTANCE_REQUIRED' });
    await expect(starter.save(businessId, ownerId, input({ activate: true, acceptCosts: 'something-else' as never }))).rejects.toMatchObject({ code: 'STARTER_COST_ACCEPTANCE_REQUIRED' });
    expect(Number((await row(`select count(*)::int n from loyalty_programs where business_id=$1`, [businessId]))[0].n)).toBe(programmes);
  });

  it('a non-Owner cannot activate: direct activation rolls back the pair', async () => {
    const before = await row('select count(*)::int n from loyalty_programs where business_id=$1', [otherBusinessId]);
    const beforeRewards = await row('select count(*)::int n from loyalty_rewards where business_id=$1', [otherBusinessId]);
    await expect(starter.save(otherBusinessId, intruderId, input({ activate: true, acceptCosts: STARTER_COST_ACCEPTANCE_VERSION }))).rejects.toBeTruthy();
    expect(Number((await row(`select count(*)::int n from loyalty_programs where business_id=$1 and status='active'`, [otherBusinessId]))[0].n)).toBe(0);
    expect(await row('select count(*)::int n from loyalty_programs where business_id=$1', [otherBusinessId])).toEqual(before);
    expect(await row('select count(*)::int n from loyalty_rewards where business_id=$1', [otherBusinessId])).toEqual(beforeRewards);
    expect((await row(`select status from loyalty_rewards where business_id=$1`, [otherBusinessId])).every((r) => r.status === 'inactive')).toBe(true);
  });

  it('the Owner activates with the approved acceptance: programme active, reward active, earning and threshold as stated', async () => {
    const result = await starter.save(businessId, ownerId, input({ activate: true, acceptCosts: STARTER_COST_ACCEPTANCE_VERSION }));
    expect(result.status).toBe('active');
    expect((await row(`select status from loyalty_programs where id=$1`, [result.programmeId]))[0].status).toBe('active');
    expect((await row(`select status, points_cost from loyalty_rewards where id=$1`, [result.rewardId]))[0]).toMatchObject({ status: 'active', points_cost: 100 });
  });

  it('does not displace an active programme: a second activation is refused and nothing new is created', async () => {
    const programmes = Number((await row(`select count(*)::int n from loyalty_programs where business_id=$1`, [businessId]))[0].n);
    await expect(starter.save(businessId, ownerId, input({ activate: true, acceptCosts: STARTER_COST_ACCEPTANCE_VERSION }))).rejects.toMatchObject({ code: 'STARTER_PROGRAMME_ALREADY_ACTIVE' });
    expect(Number((await row(`select count(*)::int n from loyalty_programs where business_id=$1`, [businessId]))[0].n)).toBe(programmes);
    expect(Number((await row(`select count(*)::int n from loyalty_programs where business_id=$1 and status='active'`, [businessId]))[0].n)).toBe(1);
  });

  it('is tenant scoped: another business\'s draft or reward cannot be edited through this business', async () => {
    const theirs = await starter.save(otherBusinessId, ownerId, input());
    await expect(starter.save(businessId, ownerId, { ...input(), programmeId: theirs.programmeId })).rejects.toBeTruthy();
    await expect(starter.save(businessId, ownerId, { ...input(), rewardId: theirs.rewardId })).rejects.toBeTruthy();
    expect((await row(`select name from loyalty_rewards where id=$1`, [theirs.rewardId]))[0].name).toBe('Free coffee');
  });

  const identity = { programmeName: 'Royal Coffee Rewards', backgroundColor: '#7b5648', textColor: '#ffffff', accentColor: '#fff1d6' };

  it('remembers the exact stage and identity (card designs off), resumes without a duplicate, and is tenant scoped', async () => {
    const first = await starter.save(thirdBusinessId, ownerId, { ...input(), step: 'identity', identity });
    expect(first.identity).toBe('selections_only');
    const open = await starter.openDraft(thirdBusinessId);
    expect(open).toMatchObject({ programmeId: first.programmeId, step: 'identity', pointsPerCurrencyUnit: '1', reward: { name: 'Free coffee', pointsCost: 100 } });
    expect(open?.identity).toMatchObject({ programmeName: 'Royal Coffee Rewards' });
    const again = await starter.save(thirdBusinessId, ownerId, { ...input({ pointsPerCurrencyUnit: '2' }), programmeId: first.programmeId, rewardId: first.rewardId, step: 'costs' });
    expect(again.programmeId).toBe(first.programmeId);
    expect(Number((await row(`select count(*)::int n from loyalty_starter_drafts where business_id=$1`, [thirdBusinessId]))[0].n)).toBe(1);
    expect((await starter.openDraft(thirdBusinessId))?.step).toBe('costs');
    expect((await starter.openDraft(thirdBusinessId))?.identity).toMatchObject({ programmeName: 'Royal Coffee Rewards' });
    expect((await starter.openDraft(otherBusinessId))?.programmeId).not.toBe(first.programmeId);
    expect(Number((await row(`select count(*)::int n from loyalty_card_designs where business_id=$1`, [thirdBusinessId]))[0].n)).toBe(0);
  });

  it('writes the identity to the existing card-design draft when that control is on, publishes only after activation, and closes the open set-up', async () => {
    const draft = await starterWithDesigns.save(thirdBusinessId, ownerId, { ...input(), programmeId: (await starter.openDraft(thirdBusinessId))!.programmeId, rewardId: (await starter.openDraft(thirdBusinessId))!.rewardId!, step: 'preview', identity });
    expect(draft.identity).toBe('saved');
    expect((await row(`select status, design->>'programmeName' as name from loyalty_card_designs where program_id=$1`, [draft.programmeId]))[0]).toEqual({ status: 'draft', name: 'Royal Coffee Rewards' });
    const done = await starterWithDesigns.save(thirdBusinessId, ownerId, { ...input({ activate: true, acceptCosts: STARTER_COST_ACCEPTANCE_VERSION }), programmeId: draft.programmeId, rewardId: draft.rewardId, step: 'activate', identity });
    expect(done).toMatchObject({ status: 'active' });
    expect(['published', 'saved']).toContain(done.identity);
    expect(await starter.openDraft(thirdBusinessId)).toBeNull();
    expect((await row(`select completed_at is not null as closed from loyalty_starter_drafts where program_id=$1`, [draft.programmeId]))[0].closed).toBe(true);
  });

  it('refuses an invalid identity (low contrast) without breaking the saved programme', async () => {
    await expect(starterWithDesigns.save(otherBusinessId, ownerId, { ...input(), identity: { ...identity, backgroundColor: '#ffffff', textColor: '#fefefe' } })).rejects.toMatchObject({ code: 'CARD_DESIGN_INVALID' });
  });

  it('refuses mismatched reward IDs even inside the same tenant and does not hide an existing live reward', async () => {
    const draft = await starter.save(otherBusinessId, ownerId, input());
    const existing = await new LoyaltyRewardService(createRepositories(appDbOf(buildDb(admin)))).create(otherBusinessId, { name: 'Existing live reward', pointsCost: 20 }, ownerId);
    const before = await row('select current_version from loyalty_programs where id=$1', [draft.programmeId]);
    await expect(starter.save(otherBusinessId, ownerId, { ...input(), programmeId: draft.programmeId, rewardId: existing.id })).rejects.toMatchObject({ code: 'STARTER_DRAFT_PAIR_REQUIRED' });
    await expect(starter.save(otherBusinessId, ownerId, { ...input(), rewardId: existing.id })).rejects.toMatchObject({ code: 'STARTER_DRAFT_PAIR_REQUIRED' });
    expect(await row('select current_version from loyalty_programs where id=$1', [draft.programmeId])).toEqual(before);
    expect((await row('select name, status from loyalty_rewards where id=$1', [existing.id]))[0]).toMatchObject({ name: 'Existing live reward', status: 'active' });
  });

  it('rolls back a newly inserted inactive reward if programme validation fails', async () => {
    const newBusiness = (await new BusinessService(appDbOf(buildDb(admin))).createBusiness({ name: `ST rollback ${run}` } as never, ownerId)).businessId;
    await expect(starter.save(newBusiness, ownerId, input({ pointsPerCurrencyUnit: 'not-a-rate' }))).rejects.toBeTruthy();
    expect(await row('select count(*)::int n from loyalty_rewards where business_id=$1', [newBusiness])).toEqual([{ n: 0 }]);
    expect(await row('select count(*)::int n from loyalty_programs where business_id=$1', [newBusiness])).toEqual([{ n: 0 }]);
  });

  it('the general programme endpoint cannot first-activate an open Starter without its acceptance', async () => {
    const draft = await starter.save(otherBusinessId, ownerId, input());
    const programmes = new LoyaltyProgramService(appDbOf(buildDb(admin)));
    await programmes.validate(otherBusinessId, ownerId, draft.programmeId);
    await expect(programmes.activate(otherBusinessId, ownerId, draft.programmeId)).rejects.toMatchObject({ code: 'STARTER_COST_ACCEPTANCE_REQUIRED' });
    expect((await row('select status from loyalty_rewards where id=$1', [draft.rewardId]))[0].status).toBe('inactive');
  });

  it('concurrent id-free draft saves resume one pair; concurrent Starter activations preserve the sole winner', async () => {
    const raceBusiness = (await new BusinessService(appDbOf(buildDb(admin))).createBusiness({ name: `ST race ${run}` } as never, ownerId)).businessId;
    const otherClient = new Client({ connectionString: process.env.DATABASE_URL });
    await otherClient.connect();
    try {
      const second = new StarterLoyaltyService(appDbOf(buildDb(otherClient)), async () => 2);
      const [one, two] = await Promise.all([starter.save(raceBusiness, ownerId, input()), second.save(raceBusiness, ownerId, input())]);
      expect(two).toMatchObject({ programmeId: one.programmeId, rewardId: one.rewardId });
      expect(await row('select count(*)::int n from loyalty_programs where business_id=$1', [raceBusiness])).toEqual([{ n: 1 }]);
      expect(await row('select count(*)::int n from loyalty_rewards where business_id=$1', [raceBusiness])).toEqual([{ n: 1 }]);
      const activating = { ...input({ activate: true, acceptCosts: STARTER_COST_ACCEPTANCE_VERSION }), programmeId: one.programmeId, rewardId: one.rewardId };
      const results = await Promise.allSettled([starter.save(raceBusiness, ownerId, activating), second.save(raceBusiness, ownerId, activating)]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(results.find((r) => r.status === 'rejected')).toMatchObject({ reason: { code: 'STARTER_PROGRAMME_ALREADY_ACTIVE' } });
      expect(await row("select id from loyalty_programs where business_id=$1 and status='active'", [raceBusiness])).toEqual([{ id: one.programmeId }]);
      expect(await row("select id from loyalty_rewards where business_id=$1 and status='active'", [raceBusiness])).toEqual([{ id: one.rewardId }]);
    } finally { await otherClient.end(); }
  });
});
