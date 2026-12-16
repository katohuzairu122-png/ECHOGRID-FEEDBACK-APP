import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { createMiddleware } from 'hono/factory';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import type { Bindings } from '../../src/config/env';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { errorHandler } from '../../src/lib/error-handler';
import { RoleProvisioningService } from '../../src/rbac/role-provisioning.service';
import { BusinessProfileService } from '../../src/business-profile/business-profile.service';
import { signAccessToken } from '../../src/auth/jwt';
import { createBusinessDiscoveryRoutes, createCustomerDiscoveryRoutes } from '../../src/shuffle-discovery/discovery.routes';
import type { CustomerAuthVariables } from '../../src/middleware/customer-authenticate';
import { auditTrail } from '../../src/middleware/audit';

/**
 * TSH-OD-02 R02-R04 against real PostgreSQL through the real routes: gate, eligibility, consent, the four customer modes and the B2B mode,
 * voluntary location and interests, privacy of responses, retention and the guarantee that nothing touches the prize-era allocation table.
 * Synthetic data only; loopback database only.
 */
const databaseUrl = process.env.DATABASE_URL;
if (databaseUrl && !['localhost', '127.0.0.1'].includes(new URL(databaseUrl).hostname)) throw new Error('Needs a loopback PostgreSQL database.');
const SECRET = 'shuffle-discovery-secret';
const fakeCustomerAuth = createMiddleware<{ Bindings: Bindings; Variables: CustomerAuthVariables }>(async (c, next) => {
  const id = c.req.header('x-test-customer');
  if (!id) return c.body(null, 401);
  c.set('customerId', id);
  await next();
});
const app = new Hono<{ Bindings: Bindings }>();
app.route('/api/v1/customer-discovery', createCustomerDiscoveryRoutes(fakeCustomerAuth as never));
app.use('/api/v1/business-discovery/*', auditTrail as never);
app.route('/api/v1/business-discovery', createBusinessDiscoveryRoutes());
app.onError(errorHandler);
const tag = randomUUID().replace(/-/g, '').slice(0, 8).replace(/[0-9]/g, (d) => 'ghijklmnop'[Number(d)]!);

type Item = { displayName: string; reasons: string[]; exposureId: string; profileHandle: string };
type Fig = { state: string; value?: number };
type Analytics = { reach?: Fig; impressions?: Fig; opened?: Fig; followed?: Fig; followRatePercent?: Fig; byMode?: Record<string, Fig>; minimumGroupSize?: number };
type Data = { items: Item[]; recorded: boolean; removed: boolean; withdrawn: boolean; status: string; countryCode: string | null; city: string | null; region: string | null; interestCategoryIds: string[] };
type Call = { env?: Record<string, string>; customer?: string; token?: string; businessId?: string; method?: string; body?: unknown; on?: boolean };
async function call(path: string, o: Call = {}) {
  const pending: Promise<unknown>[] = [];
  const headers = new Headers();
  if (o.customer) headers.set('x-test-customer', o.customer);
  if (o.token) headers.set('Authorization', `Bearer ${o.token}`);
  if (o.businessId) headers.set('X-Business-Id', o.businessId);
  if (o.body !== undefined) headers.set('Content-Type', 'application/json');
  const env = {
    HYPERDRIVE: { connectionString: databaseUrl }, JWT_ACCESS_SECRET: SECRET,
    ...(o.on === false ? {} : { TENTASHIP_SHUFFLE_DISCOVERY_ENABLED: 'true' }),
    ...(o.env ?? {}),
    API_RATE_LIMITER: { limit: async () => ({ success: true }) }, CUSTOMER_API_RATE_LIMITER: { limit: async () => ({ success: true }) },
  } as unknown as Bindings;
  const res = await app.request(`/api/v1${path}`, { method: o.method ?? 'GET', headers, ...(o.body === undefined ? {} : { body: JSON.stringify(o.body) }) }, env,
    { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => undefined, props: {} } as never);
  await Promise.all(pending);
  const text = await res.text();
  let body: { data: Data & Analytics; error?: { code: string } } = { data: {} as Data };
  try { body = text ? JSON.parse(text) : {}; } catch { /* empty */ }
  return { status: res.status, body, text };
}

describe.skipIf(!databaseUrl)('Tentaship Shuffle discovery (real PostgreSQL)', () => {
  let client: Client; let reviewer: string;
  const biz: Record<string, { id: string; owner: string; token: string }> = {};
  let cats: { id: string }[]; let c1: string; let c2: string; let outsider: string;
  const q = async (text: string, values: unknown[] = []) => (await client.query(text, values)).rows;
  const names = (items: { displayName: string }[]) => items.map((i) => i.displayName).filter((n) => n.includes(tag)).sort();

  beforeAll(async () => {
    client = new Client({ connectionString: databaseUrl }); await client.connect();
    const db = buildDb(client); const repos = createRepositories(db); const profiles = new BusinessProfileService(db);
    const provisioning = new RoleProvisioningService(repos);
    const user = async (label: string, role: string | null) => {
      const u = await repos.users.create({ email: `shuf-${label}-${tag}@example.test`, fullName: label, passwordHash: 'x', status: 'active' });
      await q('update users set email_verified_at=now(), platform_role=$2 where id=$1', [u.id, role]); return u.id;
    };
    reviewer = await user('reviewer', 'admin');
    cats = await q('select id from business_categories where is_active = true order by key limit 2');
    const make = async (key: string, name: string, city: string, country: string, category: string, publish: boolean, status = 'active') => {
      const owner = await user(`owner-${key}`, null);
      const b = await repos.businesses.create({ name, slug: `shuf-${key}-${tag}` });
      const roles = await provisioning.seedDefaultRoles(b.id, owner);
      await repos.userBusinessRoles.grant({ userId: owner, businessId: b.id, branchId: null, roleId: roles.Owner, createdBy: owner });
      await q('update businesses set category_id=$2 where id=$1', [b.id, category]);
      const actor = { userId: owner, role: 'business' as const };
      const draft = await profiles.saveDraft(b.id, actor, {
        websiteUrl: null,
        translations: [{ locale: 'en', displayName: name, summary: 'Coffee and pastries', description: 'Fresh daily.' }],
        locations: [{ kind: 'place', label: 'Shop', countryCode: country, city }],
        presentation: { contact: { email: 'private-owner@example.test', phone: '+441234567890' } },
      });
      if (publish) { const sub = await profiles.submit(b.id, actor, draft.revisionId!); await profiles.approve(draft.revisionId!, { userId: reviewer, role: 'platform_admin' }, sub.digest); }
      if (status !== 'active') await q('update businesses set status=$2 where id=$1', [b.id, status]);
      biz[key] = { id: b.id, owner, token: await signAccessToken(owner, SECRET) };
    };
    await make('london', `Alpha London ${tag}`, 'London', 'GB', cats[0]!.id, true);
    await make('kuwait', `Alpha Kuwait ${tag}`, 'Kuwait City', 'KW', cats[1]!.id, true);
    await make('leeds', `Alpha Leeds ${tag}`, 'Leeds', 'GB', cats[0]!.id, true);
    await make('silent', `Alpha Silent ${tag}`, 'London', 'GB', cats[0]!.id, true); // published but never opts in
    await make('draft', `Alpha Draft ${tag}`, 'London', 'GB', cats[0]!.id, false);
    await make('suspended', `Alpha Suspended ${tag}`, 'London', 'GB', cats[0]!.id, true, 'suspended');
    c1 = (await q(`insert into customers(status) values ('active') returning id`))[0].id;
    c2 = (await q(`insert into customers(status) values ('active') returning id`))[0].id;
    outsider = await user('outsider', null);
    // Opt in through the real route for london (also proves consent + audit); the rest by the service-equivalent SQL.
    const optIn = await call('/business-discovery/participation', { method: 'PUT', token: biz.london!.token, businessId: biz.london!.id, body: { acknowledgeDisclosure: true } });
    expect(optIn.status).toBe(200);
    for (const k of ['kuwait', 'leeds', 'suspended']) await q(`insert into discovery_business_participation (business_id,status,disclosure_version,consented_by) values ($1,'participating','tsh-discovery-draft-1',$2)`, [biz[k]!.id, biz[k]!.owner]);
    await q(`update discovery_business_participation set consented_at = now() - interval '200 days' where business_id = $1`, [biz.kuwait!.id]);
  });
  afterAll(async () => { await client?.end(); });

  it('answers a generic 404 on every route while the control is off', async () => {
    expect((await call('/customer-discovery/feed', { customer: c1, on: false })).status).toBe(404);
    expect((await call('/business-discovery/participation', { token: biz.london!.token, businessId: biz.london!.id, on: false })).status).toBe(404);
  });

  it('requires authentication and rejects other callers', async () => {
    expect((await call('/customer-discovery/feed')).status).toBe(401);
    expect((await call('/business-discovery/participation')).status).toBe(401);
    expect((await call('/business-discovery/participation', { token: await signAccessToken(outsider, SECRET), businessId: biz.london!.id })).status).toBeGreaterThanOrEqual(403);
  });

  it('lists only active, published, consenting businesses and never leaks internal ids or private contact data', async () => {
    const r = await call('/customer-discovery/feed?mode=business&limit=24', { customer: c1 });
    expect(r.status).toBe(200);
    expect(names(r.body.data.items)).toEqual([`Alpha Kuwait ${tag}`, `Alpha Leeds ${tag}`, `Alpha London ${tag}`]);
    for (const b of Object.values(biz)) expect(r.text).not.toContain(b.id);
    expect(r.text).not.toContain('private-owner@example.test');
    expect(r.text).not.toContain('+441234567890');
    expect(r.body.data.items[0]).toEqual(expect.objectContaining({ profileHandle: expect.any(String), reasons: expect.any(Array) }));
  });

  it('rejects unknown modes, coordinates, a city without a country and unknown categories', async () => {
    expect((await call('/customer-discovery/feed?mode=prize', { customer: c1 })).status).toBe(400);
    expect((await call('/customer-discovery/feed?mode=b2b', { customer: c1 })).status).toBe(400);
    expect((await call('/customer-discovery/preferences', { customer: c1, method: 'PUT', body: { countryCode: 'GB', latitude: 51.5, longitude: -0.1 } })).status).toBe(400);
    expect((await call('/customer-discovery/preferences', { customer: c1, method: 'PUT', body: { city: 'London' } })).status).toBe(400);
    expect((await call('/customer-discovery/preferences', { customer: c1, method: 'PUT', body: { countryCode: 'GB', interestCategoryIds: [randomUUID()] } })).status).toBe(400);
  });

  it('applies voluntary location and interests: Local and Interest modes, with no preferences meaning unrestricted exploration', async () => {
    const put = await call('/customer-discovery/preferences', { customer: c1, method: 'PUT', body: { countryCode: 'gb', city: 'London', interestCategoryIds: [cats[0]!.id] } });
    expect(put.status).toBe(200);
    expect(put.body.data).toEqual({ countryCode: 'GB', city: 'London', region: null, interestCategoryIds: [cats[0]!.id] });
    expect(names((await call('/customer-discovery/feed?mode=local&limit=24', { customer: c1 })).body.data.items)).toEqual([`Alpha Leeds ${tag}`, `Alpha London ${tag}`]);
    expect(names((await call('/customer-discovery/feed?mode=interest&limit=24', { customer: c1 })).body.data.items)).toEqual([`Alpha Leeds ${tag}`, `Alpha London ${tag}`]);
    const biz1 = (await call('/customer-discovery/feed?mode=business&limit=24', { customer: c1 })).body.data.items as { displayName: string; reasons: string[] }[];
    expect(biz1.find((i) => i.displayName.includes('London'))!.reasons).toEqual(expect.arrayContaining(['CATEGORY_MATCH', 'LOCAL_CITY']));
    // Another customer with nothing selected explores everything, and Local mode needs a chosen country.
    expect(names((await call('/customer-discovery/feed?mode=interest&limit=24', { customer: c2 })).body.data.items)).toHaveLength(3);
    expect((await call('/customer-discovery/feed?mode=local&limit=24', { customer: c2 })).body.data.items.filter((i: { displayName: string }) => i.displayName.includes(tag))).toHaveLength(0);
  });

  it('records exposures for this customer only, lets the customer mark an open, and rotates what was just shown', async () => {
    const first = (await call('/customer-discovery/feed?mode=business&limit=1', { customer: c2 })).body.data.items[0] as { exposureId: string; displayName: string };
    expect((await q('select count(*)::int n from discovery_exposures where customer_id=$1', [c2]))[0].n).toBeGreaterThan(0);
    expect((await call(`/customer-discovery/exposures/${first.exposureId}/open`, { customer: c1, method: 'POST' })).body.data.recorded).toBe(false);
    expect((await call(`/customer-discovery/exposures/${first.exposureId}/open`, { customer: c2, method: 'POST' })).body.data.recorded).toBe(true);
    expect((await call('/customer-discovery/exposures/not-a-uuid/open', { customer: c2, method: 'POST' })).status).toBe(404);
    const second = (await call('/customer-discovery/feed?mode=business&limit=1', { customer: c2 })).body.data.items[0] as { displayName: string };
    expect(second.displayName).not.toBe(first.displayName);
  });

  it('network mode shows partners of businesses the customer already follows, never the followed business itself', async () => {
    // c2 follows London; London has an active B2B partnership with Kuwait.
    await q(`update business_public_profiles set publication_state = publication_state where business_id = $1`, [biz.london!.id]);
    await q(`insert into network_follows (customer_id, business_id) values ($1,$2)`, [c2, biz.london!.id]);
    const [lo, hi] = biz.london!.id < biz.kuwait!.id ? [biz.london!.id, biz.kuwait!.id] : [biz.kuwait!.id, biz.london!.id];
    const reqId = (await q(`insert into b2b_partnership_requests (requester_business_id, target_business_id, created_by_user_id, status, reason, idempotency_key, expires_at, responded_at, responded_by_user_id)
      values ($1,$2,$3,'accepted','synthetic fixture request',$4, now() + interval '1 day', now(), $5) returning id`, [biz.london!.id, biz.kuwait!.id, biz.london!.owner, `k-${tag}`, biz.kuwait!.owner]))[0].id;
    await q(`insert into b2b_partnerships (source_request_id, business_a_id, business_b_id, status) values ($1,$2,$3,'active')`, [reqId, lo, hi]);
    const r = await call('/customer-discovery/feed?mode=network&limit=24', { customer: c2 });
    expect(r.status).toBe(200);
    expect(names(r.body.data.items)).toEqual([`Alpha Kuwait ${tag}`]);
  });

  it('business consent: ineligible businesses are refused, opt-in is audited, withdrawal removes the business, an ordinary member without permission cannot change it', async () => {
    const refused = await call('/business-discovery/participation', { method: 'PUT', token: biz.draft!.token, businessId: biz.draft!.id, body: { acknowledgeDisclosure: true } });
    expect(refused.status).toBe(409);
    expect(refused.body.error?.code).toBe('DISCOVERY_NOT_ELIGIBLE');
    expect((await call('/business-discovery/participation', { method: 'PUT', token: biz.london!.token, businessId: biz.london!.id, body: {} })).status).toBe(400);
    expect((await q(`select 1 from audit_log where action = 'discovery.participation_opted_in' and entity_id = $1`, [biz.london!.id])).length).toBeGreaterThan(0);
    // The Owner of another business cannot touch this one.
    expect((await call('/business-discovery/participation', { method: 'DELETE', token: biz.leeds!.token, businessId: biz.london!.id })).status).toBeGreaterThanOrEqual(403);
    const w = await call('/business-discovery/participation', { method: 'DELETE', token: biz.leeds!.token, businessId: biz.leeds!.id });
    expect(w.body.data.withdrawn).toBe(true);
    expect(names((await call('/customer-discovery/feed?mode=business&limit=24', { customer: c1 })).body.data.items)).not.toContain(`Alpha Leeds ${tag}`);
    const state = await call('/business-discovery/participation', { token: biz.leeds!.token, businessId: biz.leeds!.id });
    expect(state.body.data.status).toBe('withdrawn');
  });

  it('B2B mode lists participating B2B businesses for a business, never itself', async () => {
    const r = await call('/business-discovery/b2b', { token: biz.london!.token, businessId: biz.london!.id });
    expect(r.status).toBe(200);
    expect(names(r.body.data.items)).not.toContain(`Alpha London ${tag}`);
  });

  it('customer can remove everything; deleting the customer erases it; the prize allocation table is never written', async () => {
    const allocBefore = (await q('select count(*)::int n from shuffle_drop_allocations'))[0].n;
    expect((await call('/customer-discovery/preferences', { customer: c1, method: 'DELETE' })).body.data.removed).toBe(true);
    expect((await call('/customer-discovery/preferences', { customer: c1 })).body.data).toEqual({ countryCode: null, city: null, region: null, interestCategoryIds: [] });
    expect((await q('select count(*)::int n from discovery_exposures where customer_id=$1', [c1]))[0].n).toBe(0);
    await call('/customer-discovery/preferences', { customer: c2, method: 'PUT', body: { countryCode: 'KW', interestCategoryIds: [cats[1]!.id] } });
    await q('delete from customers where id=$1', [c2]);
    for (const t of ['discovery_customer_preferences', 'discovery_customer_interests', 'discovery_exposures']) expect((await q(`select count(*)::int n from ${t} where customer_id=$1`, [c2]))[0].n).toBe(0);
    expect((await q('select count(*)::int n from shuffle_drop_allocations'))[0].n).toBe(allocBefore);
  });

  it('R08/R07: analytics are aggregates only, suppressed below the minimum group, and the advanced view reuses the existing entitlement', async () => {
    const lo = biz.london!;
    const small = await call('/business-discovery/analytics?range=30', { token: lo.token, businessId: lo.id });
    expect(small.status).toBe(200);
    expect(small.body.data.reach).toEqual({ state: 'suppressed' });
    // 12 distinct customers are shown London; 10 of them open it and 10 follow it afterwards (a follow BEFORE the exposure must not count).
    const ids: string[] = [];
    for (let i = 0; i < 12; i++) ids.push((await q(`insert into customers(status) values ('active') returning id`))[0].id);
    for (const id of ids) await q(`insert into discovery_exposures (customer_id, business_id, mode, position, shown_at, opened_at) values ($1,$2,'business',0, now() - interval '1 day', $3)`, [id, lo.id, ids.indexOf(id) < 10 ? new Date() : null]);
    for (const id of ids.slice(0, 10)) await q(`insert into network_follows (customer_id, business_id, created_at) values ($1,$2, now())`, [id, lo.id]);
    await q(`insert into network_follows (customer_id, business_id, created_at) values ($1,$2, now() - interval '30 days')`, [ids[11], lo.id]);
    const basic = await call('/business-discovery/analytics?range=30', { token: lo.token, businessId: lo.id });
    expect(basic.body.data.reach).toEqual({ state: 'shown', value: 12 });
    expect(basic.body.data.minimumGroupSize).toBeGreaterThanOrEqual(10);
    expect(basic.text).not.toContain(ids[0]!);
    // Enforcement ON and no subscription: basic stays free, advanced is refused without naming a plan or price.
    const env = { ENTITLEMENT_ENFORCEMENT_ENABLED: 'true' };
    expect((await call('/business-discovery/analytics', { token: lo.token, businessId: lo.id, env })).status).toBe(200);
    const refused = await call('/business-discovery/analytics/advanced', { token: lo.token, businessId: lo.id, env });
    expect(refused.status).toBe(403);
    expect(refused.body.error?.code).toBe('ENTITLEMENT_REQUIRED');
    expect(refused.text).not.toMatch(/price|\$|plan name/i);
    // Approved plans: Starter does not include the advanced view; Growth does (existing analytics_advanced mapping, no new plan or price).
    await q(`insert into business_subscriptions (business_id, plan_id, status) values ($1, (select id from subscription_plans where key = 'starter'), 'active')`, [lo.id]);
    expect((await call('/business-discovery/analytics/advanced', { token: lo.token, businessId: lo.id, env })).status).toBe(403);
    await q(`update business_subscriptions set plan_id = (select id from subscription_plans where key = 'growth') where business_id = $1`, [lo.id]);
    expect((await call('/business-discovery/analytics/advanced', { token: lo.token, businessId: lo.id, env })).status).toBe(200);
    await q(`delete from business_subscriptions where business_id = $1`, [lo.id]);
    // Enforcement off (the committed default): the advanced aggregates compute, with per-figure suppression.
    const adv = await call('/business-discovery/analytics/advanced?range=30', { token: lo.token, businessId: lo.id });
    expect(adv.status).toBe(200);
    expect(adv.body.data.opened).toEqual({ state: 'shown', value: 10 });
    expect(adv.body.data.followed).toEqual({ state: 'shown', value: 10 });
    expect(adv.body.data.followRatePercent).toEqual({ state: 'shown', value: 83 });
    expect(adv.body.data.byMode?.business).toEqual({ state: 'shown', value: 12 });
    expect(adv.body.data.byMode?.local).toEqual({ state: 'suppressed' });
    // Another business cannot read London's analytics, and a customer token cannot reach the business route.
    expect((await call('/business-discovery/analytics', { token: biz.kuwait!.token, businessId: lo.id })).status).toBeGreaterThanOrEqual(403);
    expect((await call('/business-discovery/analytics', { customer: c1 })).status).toBe(401);
  });
});
