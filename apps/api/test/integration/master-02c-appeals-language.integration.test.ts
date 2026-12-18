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
import { customerSanctionAppealRoutes } from '../../src/platform/customer-appeal.routes';
import { signAccessToken } from '../../src/auth/jwt';
import { signCustomerAccessToken } from '../../src/customer-auth/customer-jwt';

/** MASTER-02c: customer sanction appeals and audited language correction over the real routes and a real PostgreSQL. */
const databaseUrl = process.env.DATABASE_URL;
const SECRET = 'master-02c-secret';
const CSECRET = 'master-02c-customer-secret-0123456789';
const app = new Hono<{ Bindings: Bindings }>();
app.use('*', auditTrail);
app.route('/api/v1/platform/customers', platformCustomerRoutes);
app.route('/api/v1/customer-sanction-appeals', customerSanctionAppealRoutes);
app.onError(errorHandler);

async function call(method: string, path: string, token: string, body?: unknown, enabled = true) {
  const pending: Promise<unknown>[] = [];
  const env = { HYPERDRIVE: { connectionString: process.env.APP_RUNTIME_DATABASE_URL ?? databaseUrl }, JWT_ACCESS_SECRET: SECRET, CUSTOMER_JWT_SECRET: CSECRET, ...(enabled ? { CUSTOMER_APPEALS_ENABLED: 'true' } : {}), API_RATE_LIMITER: { limit: async () => ({ success: true }) }, CUSTOMER_API_RATE_LIMITER: { limit: async () => ({ success: true }) } } as unknown as Bindings;
  const res = await app.request(`/api/v1${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }, env, { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => undefined } as never);
  await Promise.all(pending);
  const text = await res.text();
  return { status: res.status, json: (text ? JSON.parse(text) : {}) as { data?: Record<string, unknown> & unknown[]; error?: { code?: string } } };
}

describe.skipIf(!databaseUrl)('MASTER-02c appeals and language correction (real HTTP, real PostgreSQL)', () => {
  let client: Client; const run = randomUUID().slice(0, 8);
  let admin = ''; let admin2 = ''; let support = ''; let adminId = ''; let customerId = ''; let cToken = ''; let otherToken = '';
  let banId = ''; let warnId = '';
  const statement = 'I believe this decision was a mistake.';
  beforeAll(async () => {
    client = new Client({ connectionString: databaseUrl }); await client.connect();
    const repos = createRepositories(buildDb(client));
    let n = 0;
    const mk = async (role: string) => { const u = await repos.users.create({ email: `m02c-${role}-${n++}-${run}@example.test`, fullName: role, passwordHash: 'x', status: 'active' }); await client.query('update users set platform_role=$2 where id=$1', [u.id, role]); return { id: u.id, token: await signAccessToken(u.id, SECRET) }; };
    const a = await mk('admin'); admin = a.token; adminId = a.id; admin2 = (await mk('admin')).token; support = (await mk('support')).token;
    const c = await repos.customers.create({ phone: `+1556${Math.floor(Math.random() * 1e9)}` } as never); customerId = c.id;
    const o = await repos.customers.create({ phone: `+1555${Math.floor(Math.random() * 1e9)}` } as never);
    cToken = await signCustomerAccessToken(customerId, CSECRET); otherToken = await signCustomerAccessToken(o.id, CSECRET);
    warnId = (await repos.customerSanctions.record({ customerId, action: 'warning', reason: 'first', suspendedUntil: null, actorUserId: adminId })).id;
    // A limit imposed by `admin` and currently in force.
    banId = (await repos.customerSanctions.record({ customerId, action: 'limit', reason: 'second', suspendedUntil: new Date(Date.now() + 5 * 86_400_000), actorUserId: adminId })).id;
    await client.query(`update customers set limited_until = now() + interval '5 days' where id = $1`, [customerId]);
  });
  afterAll(async () => { await client?.end(); });

  it('is closed (404) while the control is off', async () => {
    expect((await call('GET', '/customer-sanction-appeals', cToken, undefined, false)).status).toBe(404);
    expect((await call('GET', '/platform/customers/appeals/queue', admin, undefined, false)).status).toBe(404);
  });

  it('a customer appeals only their own sanction, once, and sees its status', async () => {
    expect((await call('POST', '/customer-sanction-appeals', otherToken, { sanctionId: banId, statement })).status).toBe(404);
    expect((await call('POST', '/customer-sanction-appeals', cToken, { sanctionId: banId, statement: 'short' })).status).toBe(400);
    const first = await call('POST', '/customer-sanction-appeals', cToken, { sanctionId: banId, statement });
    expect(first.status).toBe(201);
    expect((await call('POST', '/customer-sanction-appeals', cToken, { sanctionId: banId, statement })).status).toBe(409);
    const list = await call('GET', '/customer-sanction-appeals', cToken);
    expect(list.status).toBe(200);
    const row = (list.json.data as { sanctionId: string; appealStatus: string | null }[]).find((r) => r.sanctionId === banId);
    expect(row?.appealStatus).toBe('submitted');
    expect((await call('GET', '/customer-sanction-appeals', otherToken)).json.data).toEqual([]);
  });

  it('review is administrator-only and never by the administrator who imposed the sanction', async () => {
    const id = (await client.query(`select id from customer_sanction_appeals where sanction_id=$1`, [banId])).rows[0].id as string;
    expect((await call('GET', '/platform/customers/appeals/queue', support)).status).toBe(403);
    expect((await call('POST', `/platform/customers/appeals/${id}/decision`, support, { outcome: 'upheld', reason: 'x' })).status).toBe(403);
    expect(((await call('GET', '/platform/customers/appeals/queue', admin)).json.data as { id: string }[]).some((r) => r.id === id)).toBe(false);
    expect(((await call('GET', '/platform/customers/appeals/queue', admin2)).json.data as { id: string }[]).some((r) => r.id === id)).toBe(true);
    const own = await call('POST', `/platform/customers/appeals/${id}/decision`, admin, { outcome: 'overturned', reason: 'self review' });
    expect(own.status).toBe(409);
    expect(own.json.error?.code).toBe('APPEAL_REVIEW_CONFLICT');
  });

  it('overturning lifts the restriction through the hash-chained history and cannot be decided twice', async () => {
    const id = (await client.query(`select id from customer_sanction_appeals where sanction_id=$1`, [banId])).rows[0].id as string;
    const detail = await call('GET', `/platform/customers/appeals/${id}`, admin2);
    expect(detail.json.data?.statement).toBe(statement);
    const decided = await call('POST', `/platform/customers/appeals/${id}/decision`, admin2, { outcome: 'overturned', reason: 'Evidence shows an error' });
    expect(decided.status).toBe(200);
    expect(decided.json.data).toMatchObject({ status: 'overturned', liftApplied: true });
    const c = (await client.query(`select status, limited_until from customers where id=$1`, [customerId])).rows[0];
    expect(c).toEqual({ status: 'active', limited_until: null });
    expect((await client.query(`select action from customer_sanctions where customer_id=$1 order by chain_seq desc limit 1`, [customerId])).rows[0].action).toBe('lift');
    expect((await call('POST', `/platform/customers/appeals/${id}/decision`, admin2, { outcome: 'upheld', reason: 'again' })).status).toBe(409);
    const integrity = await call('GET', `/platform/customers/${customerId}/history-integrity`, admin2);
    expect(integrity.json.data).toMatchObject({ valid: true });
    expect((await client.query(`select count(*)::int n from audit_log where action in ('customer.sanction_appeal_submitted','customer.sanction_appeal_decided') and entity_type='customer_sanction_appeal'`)).rows[0].n).toBeGreaterThanOrEqual(2);
  });

  it('upholding a warning appeal changes nothing and does not lift an unrelated restriction', async () => {
    expect((await call('POST', '/customer-sanction-appeals', cToken, { sanctionId: warnId, statement })).status).toBe(201);
    const id = (await client.query(`select id from customer_sanction_appeals where sanction_id=$1`, [warnId])).rows[0].id as string;
    const before = (await client.query(`select count(*)::int n from customer_sanctions where customer_id=$1`, [customerId])).rows[0].n;
    const decided = await call('POST', `/platform/customers/appeals/${id}/decision`, admin2, { outcome: 'overturned', reason: 'Warning withdrawn' });
    expect(decided.json.data).toMatchObject({ status: 'overturned', liftApplied: false });
    expect((await client.query(`select count(*)::int n from customer_sanctions where customer_id=$1`, [customerId])).rows[0].n).toBe(before);
  });

  it('an administrator corrects the language with a reason and an audit entry; support cannot', async () => {
    expect((await call('PUT', `/platform/customers/${customerId}/language`, support, { locale: 'fr', reason: 'Customer asked by phone' })).status).toBe(403);
    expect((await call('PUT', `/platform/customers/${customerId}/language`, admin, { locale: 'fr', reason: 'x' })).status).toBe(400);
    expect((await call('PUT', `/platform/customers/${customerId}/language`, admin, { locale: 'xx', reason: 'Customer asked by phone' })).status).toBe(400);
    const r = await call('PUT', `/platform/customers/${customerId}/language`, admin, { locale: 'fr', reason: 'Customer asked by phone' });
    expect(r.status).toBe(200);
    expect((await client.query(`select preferred_locale from customers where id=$1`, [customerId])).rows[0].preferred_locale).toBe('fr');
    expect((await client.query(`select count(*)::int n from audit_log where action='customer.language_corrected_by_platform' and entity_id=$1`, [customerId])).rows[0].n).toBe(1);
  });
});
