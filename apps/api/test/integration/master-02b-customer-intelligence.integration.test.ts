import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import type { Bindings } from '../../src/config/env';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { errorHandler } from '../../src/lib/error-handler';
import { auditTrail } from '../../src/middleware/audit';
import { platformCustomerRoutes } from '../../src/platform/customer-directory.routes';
import { signAccessToken } from '../../src/auth/jwt';

/** MASTER-02b: account intelligence on the customer workspace over the real routes: aggregates only, role-scoped, no business-controlled values. */
const databaseUrl = process.env.DATABASE_URL;
const SECRET = 'master-02b-secret';
const app = new Hono<{ Bindings: Bindings }>();
app.use('*', auditTrail);
app.route('/api/v1/platform/customers', platformCustomerRoutes);
app.onError(errorHandler);

async function call(path: string, token: string) {
  const pending: Promise<unknown>[] = [];
  const env = { HYPERDRIVE: { connectionString: process.env.APP_RUNTIME_DATABASE_URL ?? databaseUrl }, JWT_ACCESS_SECRET: SECRET, API_RATE_LIMITER: { limit: async () => ({ success: true }) } } as unknown as Bindings;
  const res = await app.request(`/api/v1/platform${path}`, { headers: { Authorization: `Bearer ${token}` } }, env, { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => undefined } as never);
  await Promise.all(pending);
  const text = await res.text();
  return { status: res.status, text, json: (text ? JSON.parse(text) : {}) as { data?: Record<string, unknown> } };
}

describe.skipIf(!databaseUrl)('MASTER-02b customer account intelligence (real HTTP, real PostgreSQL)', () => {
  let client: Client; const run = randomUUID().slice(0, 8);
  let admin = ''; let support = ''; let billing = ''; let customerId = ''; let referredId = '';
  beforeAll(async () => {
    client = new Client({ connectionString: databaseUrl }); await client.connect();
    const repos = createRepositories(buildDb(client));
    const mk = async (role: string) => { const u = await repos.users.create({ email: `m02b-${role}-${run}@example.test`, fullName: role, passwordHash: 'x', status: 'active' }); await client.query('update users set platform_role=$2 where id=$1', [u.id, role]); return signAccessToken(u.id, SECRET); };
    admin = await mk('admin'); support = await mk('support'); billing = await mk('billing');
    const c = await repos.customers.create({ phone: `+1558${Math.floor(Math.random() * 1e9)}`, fullName: 'Hidden Person', email: `hidden-${run}@example.test` } as never);
    customerId = c.id;
    const other = await repos.customers.create({ phone: `+1557${Math.floor(Math.random() * 1e9)}` } as never);
    referredId = other.id;
    await client.query(`update customers set phone_verified_at = now() where id = $1`, [customerId]);
    const businessId = (await repos.businesses.create({ name: `M02B ${run}`, slug: `m02b-${run}` })).id;
    await repos.branches.create({ businessId, name: 'Main', slug: `m-${run}` });
    const membership = await repos.customerMemberships.create({ customerId, businessId, status: 'active', onboardingSource: 'integration_test', onboardingReference: 'm02b' });
    const otherMembership = await repos.customerMemberships.create({ customerId: referredId, businessId, status: 'active', onboardingSource: 'integration_test', onboardingReference: 'm02b' });
    await client.query(`insert into loyalty_accounts (customer_id, business_id, membership_id, points, last_visit_at) values ($1,$2,$3,777,'2026-02-03T10:00:00Z')`, [customerId, businessId, membership.id]);
    await client.query(`insert into loyalty_accounts (customer_id, business_id, membership_id, referred_by_customer_id) values ($1,$2,$3,$4)`, [referredId, businessId, otherMembership.id, customerId]);
    await client.query(`insert into community_memberships (customer_id, status, policy_version) values ($1,'active','v1')`, [customerId]);
    await client.query(`insert into community_pilot_eligibility_events (customer_id, action, reason) values ($1,'grant','test')`, [customerId]);
  });
  afterAll(async () => { await client?.end(); });

  it('admin sees verification, membership, community, referral and activity facts, with no private or business-controlled values', async () => {
    const r = await call(`/customers/${customerId}`, admin);
    expect(r.status).toBe(200);
    const i = r.json.data!.intelligence as { memberships: unknown; community: unknown; referrals: Record<string, unknown>; phoneVerifiedAt: unknown; lastVisitAt?: unknown };
    expect(i.phoneVerifiedAt).toEqual(expect.any(String));
    expect(i.memberships).toEqual({ total: 1, byStatus: { active: 1 } });
    expect(i.community).toMatchObject({ status: 'active', pilotEligible: true });
    expect(i.referrals).toEqual({ referredAccounts: 1, byStatus: { active: 1 }, referredByAnotherCustomer: false });
    expect(i.lastVisitAt).toBe('2026-02-03T10:00:00.000Z');
    expect(r.text).not.toMatch(/Hidden Person|hidden-|@example\.test|\b777\b|businessId/);
  });

  it('support sees the same facts without the activity date; a referred customer is flagged', async () => {
    const s = await call(`/customers/${customerId}`, support);
    expect(s.status).toBe(200);
    expect('lastVisitAt' in (s.json.data!.intelligence as object)).toBe(false);
    const referred = await call(`/customers/${referredId}`, admin);
    expect((referred.json.data!.intelligence as { memberships: unknown; community: unknown; referrals: Record<string, unknown>; phoneVerifiedAt: unknown; lastVisitAt?: unknown }).referrals.referredByAnotherCustomer).toBe(true);
    expect(((referred.json.data!.intelligence as { community: { status: string } }).community.status)).toBe('none');
  });

  it('billing is refused', async () => {
    expect((await call(`/customers/${customerId}`, billing)).status).toBe(403);
  });
});
