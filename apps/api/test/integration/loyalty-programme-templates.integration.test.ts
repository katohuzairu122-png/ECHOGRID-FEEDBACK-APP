import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { BusinessService } from '../../src/businesses/business.service';
import { LoyaltyProgramService } from '../../src/loyalty/programs/program.service';
import { appDbOf } from '../helpers/runtime-db';

/** CONT-02: a template creates a draft through the ordinary programme path; nothing a template does can bypass validation or tenancy. */
describe.skipIf(!process.env.DATABASE_URL)('programme templates (integration)', () => {
  const run = crypto.randomUUID().slice(0, 8);
  let admin: Client;
  let programmes: LoyaltyProgramService;
  let ownerId: string;
  let businessId: string;
  let otherBusinessId: string;
  let rewardId: string;
  let otherRewardId: string;

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL });
    await admin.connect();
    const db = buildDb(admin);
    const repos = createRepositories(db);
    programmes = new LoyaltyProgramService(appDbOf(db));
    ownerId = (await repos.users.create({ email: `tpl-owner-${run}@example.test`, fullName: 'owner', passwordHash: 'x', status: 'active' })).id;
    businessId = (await new BusinessService(appDbOf(db)).createBusiness({ name: `TPL ${run}` } as never, ownerId)).businessId;
    otherBusinessId = (await new BusinessService(appDbOf(db)).createBusiness({ name: `TPL other ${run}` } as never, ownerId)).businessId;
    rewardId = (await repos.loyaltyRewards.create({ businessId, name: 'Free coffee', type: 'free_item', status: 'active', createdBy: ownerId } as never)).id;
    otherRewardId = (await repos.loyaltyRewards.create({ businessId: otherBusinessId, name: 'Other', type: 'free_item', status: 'active', createdBy: ownerId } as never)).id;
  });
  afterAll(async () => { await admin.end(); });

  const count = async (business: string) => Number((await admin.query(`select count(*)::int n from loyalty_programs where business_id=$1`, [business])).rows[0].n);

  it('creates a validated draft (version 1) from a points template', async () => {
    const view = await programmes.createDraftFromTemplate(businessId, ownerId, 'fixed_points_per_purchase', { pointsPerPurchase: 12 });
    expect(view.status).toBe('draft');
    expect(view.type).toBe('LP-02');
    expect(view.currentVersion).toBe(1);
    expect(view.config).toMatchObject({ pointsPerPurchase: 12 });
    const events = await admin.query(`select event_type from loyalty_program_events where program_id=$1`, [view.id]);
    expect(events.rows.map((r) => r.event_type)).toContain('created');
  });

  it('creates a stamp card only when the required inputs are stated and the reward belongs to the business', async () => {
    const ok = await programmes.createDraftFromTemplate(businessId, ownerId, 'stamp_card', { rewardId, stampExpiryDays: 90 });
    expect(ok.type).toBe('LP-01');
    const before = await count(businessId);
    await expect(programmes.createDraftFromTemplate(businessId, ownerId, 'stamp_card', { stampExpiryDays: 90 })).rejects.toMatchObject({ code: 'PROGRAM_CONFIG_INVALID' });
    await expect(programmes.createDraftFromTemplate(businessId, ownerId, 'stamp_card', { rewardId: otherRewardId, stampExpiryDays: 90 })).rejects.toBeTruthy();
    expect(await count(businessId)).toBe(before);
  });

  it('refuses unknown templates, non-overridable fields and out-of-range values without creating anything', async () => {
    const before = await count(businessId);
    await expect(programmes.createDraftFromTemplate(businessId, ownerId, 'nope', {})).rejects.toMatchObject({ code: 'PROGRAM_CONFIG_INVALID' });
    await expect(programmes.createDraftFromTemplate(businessId, ownerId, 'fixed_points_per_purchase', { status: 'active' })).rejects.toMatchObject({ code: 'PROGRAM_CONFIG_INVALID' });
    await expect(programmes.createDraftFromTemplate(businessId, ownerId, 'fixed_points_per_purchase', { pointsPerPurchase: -5 })).rejects.toMatchObject({ code: 'PROGRAM_CONFIG_INVALID' });
    expect(await count(businessId)).toBe(before);
  });

  it('never activates a programme: a template draft stays draft', async () => {
    const view = await programmes.createDraftFromTemplate(businessId, ownerId, 'spend_and_earn', {});
    expect(view.status).toBe('draft');
    expect(Number((await admin.query(`select count(*)::int n from loyalty_programs where business_id=$1 and status='active'`, [businessId])).rows[0].n)).toBe(0);
  });

  it('is tenant scoped: the draft belongs to the calling business only', async () => {
    const before = await count(otherBusinessId);
    const view = await programmes.createDraftFromTemplate(businessId, ownerId, 'spend_and_earn', {});
    expect((await admin.query(`select business_id from loyalty_programs where id=$1`, [view.id])).rows[0].business_id).toBe(businessId);
    expect(await count(otherBusinessId)).toBe(before);
  });
});
