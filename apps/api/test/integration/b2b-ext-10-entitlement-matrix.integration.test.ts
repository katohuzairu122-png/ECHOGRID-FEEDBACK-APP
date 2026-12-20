import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createB2bFixture, type B2bFixture } from '../helpers/b2b-commercial-fixture';
import { B2bCatalogueService } from '../../src/b2b/b2b-catalogue.service';
import { B2bInquiriesService } from '../../src/b2b/b2b-inquiries.service';

/**
 * B2B-EXT-10 block 2: plan, trial and role boundaries against REAL Postgres. The approved matrix grants paid commercial
 * features to Growth and Business only (an active trial of an approved plan counts; Free, Starter, an expired trial and
 * Enterprise do not, because Enterprise has no per-contract mapping). Downgrade never strands a business: history is
 * private to entitled pairs, but exits, close, block, report and opt-out stay reachable. Synthetic data only.
 */
const PLANS = ['free', 'starter', 'growth', 'business', 'enterprise'] as const;
type Key = 'supplier' | 'buyer' | 'trialing' | 'expiredTrial' | typeof PLANS[number];

describe.skipIf(!process.env.DATABASE_URL)('B2B-EXT-10 entitlement and role matrix (integration)', () => {
  let fx: B2bFixture<Key>;
  const keys: readonly Key[] = ['supplier', 'buyer', 'trialing', 'expiredTrial', ...PLANS];
  const inquiries = () => new B2bInquiriesService(fx.db as never);
  const catalogue = () => new B2bCatalogueService(fx.db as never);

  beforeAll(async () => {
    fx = await createB2bFixture('extmatrix', keys);
    await fx.makeBusiness('supplier', 'growth', { enrolled: true });
    await fx.makeBusiness('buyer', 'growth', { enrolled: true });
    for (const plan of PLANS) await fx.makeBusiness(plan, plan, { enrolled: true });
    await fx.makeBusiness('trialing', 'growth', { enrolled: true });
    await fx.setPlan(fx.biz.trialing, 'growth', 'trialing', new Date(Date.now() + 7 * 86_400_000));
    await fx.makeBusiness('expiredTrial', 'growth', { enrolled: true });
    await fx.setPlan(fx.biz.expiredTrial, 'growth', 'trialing', new Date(Date.now() - 86_400_000));
    await catalogue().updateProfile(fx.actor(fx.biz.supplier), { discoverable: true, classifications: ['supplier'], version: 0 });
    await inquiries().setPreference(fx.actor(fx.biz.supplier), true);
  });
  afterAll(async () => { await fx.close(); });

  const expectedEntitled: Record<string, boolean> = {
    free: false, starter: false, growth: true, business: true, enterprise: false, trialing: true, expiredTrial: false,
  };

  it('grants paid commercial features exactly to Growth, Business and an active trial of an approved plan', async () => {
    for (const [key, entitled] of Object.entries(expectedEntitled)) {
      const business = fx.biz[key as Key];
      const result = await fx.errorCode(inquiries().inbox(fx.actor(business), 20, 0, 'all'));
      expect({ key, result }).toEqual({ key, result: entitled ? 'NO_ERROR' : 'ENTITLEMENT_REQUIRED' });
      const opened = await fx.errorCode(inquiries().open(fx.actor(business), fx.handle.supplier, null, `m-${key}-${fx.run}`, 'Synthetic inquiry'));
      expect({ key, opened }).toEqual({ key, opened: entitled ? 'NO_ERROR' : 'ENTITLEMENT_REQUIRED' });
    }
  });

  it('keeps discovery itself available to every enrolled business, with the paid projection only when entitled', async () => {
    const listing = await catalogue().create(fx.actor(fx.biz.supplier), {
      kind: 'product_sold', name: `Extten ${fx.run} matrix goods`, description: 'Paid-only description text.', unit: null, availability: 'available', coverage: 'Everywhere', imageAssetId: null,
    });
    const submitted = await catalogue().change(fx.actor(fx.biz.supplier), listing.id, listing.version, 'submit');
    await catalogue().moderate(fx.moderator, listing.id, submitted.version, 'approve', 'Synthetic review passed');
    for (const [key, entitled] of Object.entries(expectedEntitled)) {
      const found = await catalogue().search(fx.biz[key as Key], { q: `Extten ${fx.run} matrix`, limit: 20, offset: 0 } as never);
      expect({ key, full: found.full }).toEqual({ key, full: entitled });
      expect(found.data).toHaveLength(1);
      expect(Object.keys(found.data[0]!).includes('description')).toBe(entitled);
    }
  });

  it('gives the default roles the B2B permissions they are meant to hold: Owner, Admin and Manager yes; Staff and Cashier no', async () => {
    const granted = async (roleKey: string) => (await fx.q<{ key: string }>(
      `SELECT p.key FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = $1 AND p.key LIKE 'b2b:%' ORDER BY p.key`,
      [fx.roles.supplier[roleKey]])).map((row) => row.key);
    for (const role of ['Owner', 'Admin', 'Manager']) expect(await granted(role)).toEqual(['b2b:manage', 'b2b:message', 'b2b:view']);
    for (const role of ['Staff', 'Cashier']) expect(await granted(role)).toEqual([]);
  });

  describe('downgrade, loss of eligibility and recovery', () => {
    let inquiryId: string;
    beforeAll(async () => {
      const opened = await inquiries().open(fx.actor(fx.biz.buyer), fx.handle.supplier, null, `d-${fx.run}`, 'Synthetic downgrade inquiry');
      inquiryId = opened.id;
    });

    it('makes the thread private to entitled pairs but never strands the downgraded business', async () => {
      await fx.setPlan(fx.biz.supplier, 'starter');
      expect(await fx.errorCode(inquiries().read(fx.actor(fx.biz.supplier), inquiryId, 50, 0))).toBe('ENTITLEMENT_REQUIRED');
      // The counterparty is told only that private engagement is unavailable, never which plan the peer holds.
      expect(await fx.errorCode(inquiries().read(fx.actor(fx.biz.buyer), inquiryId, 50, 0))).toBe('B2B_COUNTERPARTY_NOT_ENTITLED');
      expect(await fx.errorCode(inquiries().setPreference(fx.actor(fx.biz.supplier), true))).toBe('ENTITLEMENT_REQUIRED');
      // Exits: the minimal record, report, close, block and opt-out all remain reachable.
      expect((await inquiries().exits(fx.actor(fx.biz.supplier), 20, 0)).data.map((row) => row.id)).toContain(inquiryId);
      expect((await inquiries().report(fx.actor(fx.biz.supplier), inquiryId, 'other', 'Synthetic')).status).toBe('open');
      expect(await inquiries().setPreference(fx.actor(fx.biz.supplier), false)).toEqual({ accepting: false });
      expect(await inquiries().closeOrBlock(fx.actor(fx.biz.supplier), inquiryId, false)).toEqual({ id: inquiryId, status: 'closed' });
    });

    it('restores access after an upgrade, and refuses a peer whose verification has lapsed without deleting history', async () => {
      await fx.setPlan(fx.biz.supplier, 'growth');
      expect((await inquiries().read(fx.actor(fx.biz.buyer), inquiryId, 50, 0)).status).toBe('closed');
      await fx.q("UPDATE business_verifications SET expires_at = now() - interval '1 day' WHERE business_id = $1", [fx.biz.supplier]);
      expect(await fx.errorCode(inquiries().read(fx.actor(fx.biz.buyer), inquiryId, 50, 0))).not.toBe('NO_ERROR');
      expect((await inquiries().exits(fx.actor(fx.biz.buyer), 20, 0)).data.map((row) => row.id)).toContain(inquiryId);
      expect(Number((await fx.q<{ n: number }>('SELECT count(*)::int AS n FROM b2b_messages WHERE inquiry_id = $1', [inquiryId]))[0]!.n)).toBeGreaterThan(0);
    });
  });
});
