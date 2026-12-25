import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { BusinessService } from '../../src/businesses/business.service';
import { CommunicationService } from '../../src/communications/communication.service';
import { BusinessSegmentService } from '../../src/communications/segment.service';
import { SyntheticMessageProvider } from '../../src/communications/message-provider';
import type { PlanEntitlements } from '../../src/entitlements/entitlement-gate';
import { appDbOf } from '../helpers/runtime-db';

const NOW = new Date('2026-12-01T10:00:00Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);

describe.skipIf(!process.env.DATABASE_URL)('NGMP-04 business saved segments (integration)', () => {
  const run = crypto.randomUUID().slice(0, 8);
  const planKey = `plan-${run}`;
  const plans: PlanEntitlements[] = [{ planId: planKey, features: ['marketing_email'], limits: { messages_per_month: 1000 } }];
  let admin: Client;
  let seg: BusinessSegmentService;
  let comm: CommunicationService;
  let repos: ReturnType<typeof createRepositories>;
  let bizA: string;
  let bizB: string;
  let owner: string;
  const cust: Record<string, string> = {};

  /** A member with a loyalty account whose facts are set directly, so each rule has a known answer. */
  async function member(label: string, business: string, f: { points: number; visits: number; lastVisitDays: number | null; joinedDays: number; membership?: string; account?: string }) {
    const c = await repos.customers.create({ phone: `+1557${Math.floor(Math.random() * 1e9)}${Date.now() % 1000}`, fullName: label } as never);
    const m = await repos.customerMemberships.create({ customerId: c.id, businessId: business, status: (f.membership ?? 'active') as never, onboardingSource: 'integration_test', onboardingReference: 'auto' });
    const a = await repos.loyaltyAccounts.create({ customerId: c.id, businessId: business, membershipId: m.id });
    await admin.query('UPDATE loyalty_accounts SET points = $2, visit_count = $3, last_visit_at = $4, status = $5 WHERE id = $1', [a.id, f.points, f.visits, f.lastVisitDays === null ? null : daysAgo(f.lastVisitDays), f.account ?? 'active']);
    await admin.query('UPDATE business_customer_memberships SET joined_at = $2 WHERE id = $1', [m.id, daysAgo(f.joinedDays)]);
    cust[label] = c.id;
  }
  const ids = async (businessId: string, id: string) => (await seg.memberIds(businessId, id, NOW)).sort();
  const names = (list: string[]) => list.map((i) => Object.entries(cust).find(([, v]) => v === i)![0]).sort();

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL });
    await admin.connect();
    const db = buildDb(admin);
    repos = createRepositories(db);
    seg = new BusinessSegmentService(appDbOf(db));
    comm = new CommunicationService(appDbOf(db), plans);
    owner = (await repos.users.create({ email: `ngmp04-${run}@example.test`, fullName: 'owner', passwordHash: 'x', status: 'active' })).id;
    const bs = new BusinessService(appDbOf(db));
    bizA = (await bs.createBusiness({ name: `NGMP04 A ${run}` } as never, owner)).businessId;
    bizB = (await bs.createBusiness({ name: `NGMP04 B ${run}` } as never, owner)).businessId;
    await member('vip', bizA, { points: 500, visits: 20, lastVisitDays: 3, joinedDays: 400 });
    await member('regular', bizA, { points: 120, visits: 8, lastVisitDays: 10, joinedDays: 200 });
    await member('lapsed', bizA, { points: 90, visits: 6, lastVisitDays: 120, joinedDays: 300 });
    await member('newbie', bizA, { points: 10, visits: 1, lastVisitDays: 1, joinedDays: 5 });
    await member('neverVisited', bizA, { points: 0, visits: 0, lastVisitDays: null, joinedDays: 60 });
    await member('left', bizA, { points: 900, visits: 50, lastVisitDays: 2, joinedDays: 500, membership: 'left' });
    await member('suspended', bizA, { points: 900, visits: 50, lastVisitDays: 2, joinedDays: 500, account: 'suspended' });
    await member('otherTenant', bizB, { points: 900, visits: 50, lastVisitDays: 2, joinedDays: 500 });
    const plan = await admin.query('INSERT INTO subscription_plans (key, name, price_monthly_cents) VALUES ($1, $1, 0) RETURNING id', [planKey]);
    await admin.query("UPDATE business_subscriptions SET plan_id = $2, status = 'active' WHERE business_id = $1", [bizA, plan.rows[0].id]);
  });
  afterAll(async () => { await admin.end(); });

  it('rules select the right members with AND semantics; left, suspended, never-visited (for a recency rule) and other tenants are never included', async () => {
    const big = await seg.create(bizA, owner, BusinessSegmentService.parse({ name: 'Big spenders', rules: [{ field: 'pointsBalance', op: 'gte', value: 100 }] }));
    expect(names(await ids(bizA, big.id))).toEqual(['regular', 'vip']);
    const recent = await seg.create(bizA, owner, BusinessSegmentService.parse({ name: 'Recent', rules: [{ field: 'daysSinceLastVisit', op: 'lte', value: 30 }] }));
    expect(names(await ids(bizA, recent.id))).toEqual(['newbie', 'regular', 'vip']);
    const lapsed = await seg.create(bizA, owner, BusinessSegmentService.parse({ name: 'Win back', rules: [{ field: 'daysSinceLastVisit', op: 'gte', value: 90 }, { field: 'visitCount', op: 'gte', value: 5 }] }));
    expect(names(await ids(bizA, lapsed.id))).toEqual(['lapsed']);
    const older = await seg.create(bizA, owner, BusinessSegmentService.parse({ name: 'Veterans', rules: [{ field: 'memberForDays', op: 'gte', value: 250 }] }));
    expect(names(await ids(bizA, older.id))).toEqual(['lapsed', 'vip']);
    expect(await seg.count(bizA, [{ field: 'visitCount', op: 'gte', value: 0 }], NOW)).toBe(5);
  });

  it('is tenant-isolated: another business cannot resolve, edit or archive this segment and counts only its own members', async () => {
    const s = await seg.create(bizA, owner, BusinessSegmentService.parse({ name: 'Isolation', rules: [{ field: 'visitCount', op: 'gte', value: 1 }] }));
    expect(await ids(bizB, s.id)).toEqual([]);
    await expect(seg.update(bizB, s.id, BusinessSegmentService.parse({ name: 'stolen', rules: [{ field: 'visitCount', op: 'gte', value: 1 }] }))).rejects.toMatchObject({ status: 404 });
    await expect(seg.archive(bizB, s.id)).rejects.toMatchObject({ status: 404 });
    expect(await seg.count(bizB, [{ field: 'visitCount', op: 'gte', value: 1 }], NOW)).toBe(1);
    expect((await seg.list(bizB)).find((x) => x.id === s.id)).toBeUndefined();
  });

  it('versions on edit, refuses duplicate active names, and an archived segment resolves to nobody and cannot be edited', async () => {
    const s = await seg.create(bizA, owner, BusinessSegmentService.parse({ name: 'Versioned', rules: [{ field: 'visitCount', op: 'gte', value: 1 }] }));
    const v2 = await seg.update(bizA, s.id, BusinessSegmentService.parse({ name: 'Versioned', rules: [{ field: 'visitCount', op: 'gte', value: 10 }] }));
    expect(v2.version).toBe(2);
    expect(names(await ids(bizA, s.id))).toEqual(['vip']);
    await expect(seg.create(bizA, owner, BusinessSegmentService.parse({ name: 'VERSIONED', rules: [{ field: 'visitCount', op: 'gte', value: 1 }] }))).rejects.toMatchObject({ code: 'SEGMENT_NAME_EXISTS' });
    await seg.archive(bizA, s.id);
    expect(await ids(bizA, s.id)).toEqual([]);
    await expect(seg.update(bizA, s.id, BusinessSegmentService.parse({ name: 'again', rules: [{ field: 'visitCount', op: 'gte', value: 1 }] }))).rejects.toMatchObject({ status: 404 });
  });

  it('a campaign on a saved segment contacts only its consented members through the unchanged gate; a foreign segment cannot be used', async () => {
    const s = await seg.create(bizA, owner, BusinessSegmentService.parse({ name: 'Campaign audience', rules: [{ field: 'pointsBalance', op: 'gte', value: 100 }] }));
    await comm.setPolicy(bizA, owner, { frequencyMax: 5, frequencyWindowHours: 24, enabledChannels: ['email'] });
    await comm.grantConsent(cust.vip!, bizA, 'email');       // in the segment, consented
    await comm.grantConsent(cust.lapsed!, bizA, 'email');    // consented but NOT in the segment: must not be contacted
    for (const id of [cust.vip!, cust.lapsed!]) await admin.query("INSERT INTO customer_notification_categories (customer_id, category, enabled) VALUES ($1, 'business_campaigns', true)", [id]); // GCLAP-01E: the global category layer is off by default
    const c = await comm.createCampaign(bizA, owner, { name: 'Targeted', channel: 'email', subject: 'Hi', body: 'Hello', audience: { kind: 'saved_segment', segmentId: s.id } });
    await comm.schedule(bizA, c.id, NOW);
    const provider = new SyntheticMessageProvider();
    const summary = await comm.dispatch(bizA, c.id, NOW, provider);
    expect(summary).toMatchObject({ sent: 1, blocked: 1, completed: true });
    expect(provider.sent.map((m) => m.customerId)).toEqual([cust.vip]);
    const rows = (await admin.query('SELECT customer_id, status, block_reasons FROM communication_deliveries WHERE campaign_id = $1', [c.id])).rows;
    expect(names(rows.map((r) => r.customer_id as string))).toEqual(['regular', 'vip']);
    expect(rows.find((r) => r.customer_id === cust.regular)).toMatchObject({ status: 'blocked' });
    await expect(comm.createCampaign(bizB, owner, { name: 'Steal', channel: 'email', subject: 'Hi', body: 'Hello', audience: { kind: 'saved_segment', segmentId: s.id } })).rejects.toMatchObject({ code: 'CAMPAIGN_SEGMENT_INVALID' });
  });
});
