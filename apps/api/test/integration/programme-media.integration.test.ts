import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { BusinessService } from '../../src/businesses/business.service';
import { LoyaltyProgramService } from '../../src/loyalty/programs/program.service';
import { customerProgrammeCard, programmeMediaAsset, publishedCashierCardAsset, publishedFace } from '../../src/loyalty/programs/programme-card.service';
import { appDbOf } from '../helpers/runtime-db';

/** OD-37: customer delivery of the published design's images resolves from the business's own ready assets only (disposable PostgreSQL). Synthetic data. */
describe.skipIf(!process.env.DATABASE_URL)('programme media resolution (integration)', () => {
  const run = crypto.randomUUID().slice(0, 8);
  let admin: Client;
  let db: ReturnType<typeof appDbOf>;
  let businessId: string; let otherBusinessId: string; let customerId: string; let strangerId: string; let programId: string;
  const own = crypto.randomUUID(); const foreign = crypto.randomUUID(); const pending = crypto.randomUUID();

  const asset = (id: string, biz: string, kind: string, status: string) => admin.query(
    `insert into business_assets (id, business_id, kind, storage_key, content_type, byte_size, sha256, width, height, status, ready_at) values ($1,$2,$3,$4,'image/png',10,$5,10,10,$6, case when $6 = 'ready' then now() end)`,
    [id, biz, kind, `business-assets/${biz}/${id}`, 'a'.repeat(64), status]);

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    const raw = buildDb(admin); const repos = createRepositories(raw); db = appDbOf(raw);
    const ownerId = (await repos.users.create({ email: `media-${run}@example.test`, fullName: 'o', passwordHash: 'x', status: 'active' })).id;
    businessId = (await new BusinessService(db).createBusiness({ name: `Media ${run}` } as never, ownerId)).businessId;
    otherBusinessId = (await new BusinessService(db).createBusiness({ name: `Media other ${run}` } as never, ownerId)).businessId;
    const rewardId = (await repos.loyaltyRewards.create({ businessId, name: 'Free coffee', type: 'free_item', status: 'active', createdBy: ownerId } as never)).id;
    const programmes = new LoyaltyProgramService(db);
    const draft = await programmes.createDraft(businessId, ownerId, { type: 'LP-01', config: { stampThreshold: 3, rewardId, stampExpiryDays: null, resetPolicy: 'on_completion' } });
    programId = draft.id; await programmes.validate(businessId, ownerId, draft.id); await programmes.activate(businessId, ownerId, draft.id);
    const mk = async (biz: string) => { const c = await repos.customers.create({ phone: `+1555${Math.floor(Math.random() * 1e9)}${Date.now() % 1000}` }); const m = await repos.customerMemberships.create({ customerId: c.id, businessId: biz, status: 'active', onboardingSource: 'integration_test', onboardingReference: 'media' }); await repos.loyaltyAccounts.create({ customerId: c.id, businessId: biz, membershipId: m.id }); return c.id; };
    customerId = await mk(businessId); strangerId = await mk(otherBusinessId);
    await asset(own, businessId, 'card_logo', 'ready'); await asset(foreign, otherBusinessId, 'card_background', 'ready'); await asset(pending, businessId, 'reward_image', 'pending');
    await admin.query(`insert into loyalty_card_designs (business_id, program_id, version, status, design, published_at) values ($1,$2,1,'published',$3, now())`,
      [businessId, programId, JSON.stringify({ programmeName: 'x', logoAssetId: own, backgroundAssetId: foreign, productAssetId: pending })]);
  });
  afterAll(async () => { await admin.end(); });

  it('serves only ready assets of the same business, by slot', async () => {
    expect((await programmeMediaAsset(db, { customerId, businessId, slot: 'logo' }))?.id).toBe(own);
    expect(await programmeMediaAsset(db, { customerId, businessId, slot: 'background' })).toBeNull(); // another business's asset
    expect(await programmeMediaAsset(db, { customerId, businessId, slot: 'product' })).toBeNull(); // not ready
    expect((await publishedCashierCardAsset(db, businessId, 'logo'))?.id).toBe(own);
    expect(await publishedCashierCardAsset(db, businessId, 'background')).toBeNull();
    expect(await publishedCashierCardAsset(db, businessId, 'product')).toBeNull();
    expect(await publishedCashierCardAsset(db, otherBusinessId, 'logo')).toBeNull();
  });
  it('refuses a customer who is not a member of this business', async () => {
    await expect(programmeMediaAsset(db, { customerId: strangerId, businessId, slot: 'logo' })).rejects.toMatchObject({ code: 'LOYALTY_ACCOUNT_NOT_FOUND' });
  });
  it('lists only the slots that can actually be shown, never an asset id', async () => {
    const card = await customerProgrammeCard(db, { customerId, businessId });
    expect(card.imageSlots).toEqual(['logo']);
    expect(JSON.stringify(card)).not.toContain(own);
  });
  it('projects only the published appearance for the authorized business and never the asset identifiers', async () => {
    await admin.query(`insert into loyalty_card_designs (business_id, program_id, version, status, design) values ($1,$2,2,'draft',$3)`,
      [businessId, programId, JSON.stringify({ programmeName: 'Unpublished look' })]);
    const face = await publishedFace(db, businessId, programId);
    expect(face).toEqual({ programmeName: 'x', layout: 'classic', typography: 'sans' });
    expect(await publishedFace(db, otherBusinessId, programId)).toBeNull();
  });
  it('a removed asset disappears from the card and the route', async () => {
    await admin.query(`update business_assets set status='removed', removed_at=now() where id=$1`, [own]);
    expect(await programmeMediaAsset(db, { customerId, businessId, slot: 'logo' })).toBeNull();
    expect((await customerProgrammeCard(db, { customerId, businessId })).imageSlots).toEqual([]);
  });
});
