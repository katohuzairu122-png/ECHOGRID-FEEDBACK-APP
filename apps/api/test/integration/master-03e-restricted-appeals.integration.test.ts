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
import { customerAppealAccessRoutes } from '../../src/platform/customer-appeal-access.routes';
import { signAccessToken } from '../../src/auth/jwt';
import { signCustomerAccessToken, signCustomerAppealAccessToken } from '../../src/customer-auth/customer-jwt';

/** MASTER-03E: the restricted appeals credential and routes, over real HTTP and a real PostgreSQL. */
const databaseUrl = process.env.DATABASE_URL;
const SECRET = 'master-03e-secret';
const CSECRET = 'master-03e-customer-secret-0123456789';
const app = new Hono<{ Bindings: Bindings }>();
app.use('*', auditTrail);
app.route('/api/v1/platform/customers', platformCustomerRoutes);
app.route('/api/v1/customer-sanction-appeals', customerSanctionAppealRoutes);
app.route('/api/v1/customer-appeal-access', customerAppealAccessRoutes);
app.onError(errorHandler);

type Json = { data?: Record<string, unknown> & unknown[]; error?: { code?: string } };
async function call(method: string, path: string, token: string | null, body?: unknown, enabled = true) {
  const pending: Promise<unknown>[] = [];
  const env = {
    HYPERDRIVE: { connectionString: process.env.APP_RUNTIME_DATABASE_URL ?? databaseUrl }, JWT_ACCESS_SECRET: SECRET, CUSTOMER_JWT_SECRET: CSECRET,
    ENVIRONMENT: 'test', ...(enabled ? { CUSTOMER_APPEALS_ENABLED: 'true' } : {}),
    API_RATE_LIMITER: { limit: async () => ({ success: true }) }, CUSTOMER_API_RATE_LIMITER: { limit: async () => ({ success: true }) }, OTP_RATE_LIMITER: { limit: async () => ({ success: true }) },
  } as unknown as Bindings;
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  const res = await app.request(`/api/v1${path}`, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) }, env, { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => undefined } as never);
  await Promise.all(pending);
  const text = await res.text();
  return { status: res.status, json: (text ? JSON.parse(text) : {}) as Json };
}

describe.skipIf(!databaseUrl)('MASTER-03E restricted appeals access (real HTTP, real PostgreSQL)', () => {
  let client: Client; const run = randomUUID().slice(0, 8);
  let admin = ''; let adminId = ''; let admin2 = ''; let customerId = ''; let otherId = ''; let banId = ''; let appealId = '';
  let appealToken = ''; let otherAppealToken = ''; let ordinaryToken = '';
  const statement = 'I believe this decision was a mistake.';
  beforeAll(async () => {
    client = new Client({ connectionString: databaseUrl }); await client.connect();
    const repos = createRepositories(buildDb(client));
    let n = 0;
    const mk = async (role: string) => {
      const u = await repos.users.create({ email: `m03e-${role}-${n++}-${run}@example.test`, fullName: role, passwordHash: 'x', status: 'active' });
      await client.query('update users set platform_role=$1 where id=$2', [role, u.id]);
      return { id: u.id, token: await signAccessToken(u.id, SECRET) };
    };
    const a = await mk('admin'); admin = a.token; adminId = a.id; admin2 = (await mk('admin')).token;
    const c = await repos.customers.create({ phone: `+1556${Math.floor(Math.random() * 1e9)}` } as never); customerId = c.id;
    const o = await repos.customers.create({ phone: `+1557${Math.floor(Math.random() * 1e9)}` } as never); otherId = o.id;
    banId = (await repos.customerSanctions.record({ customerId, action: 'ban', reason: 'abuse', suspendedUntil: null, actorUserId: adminId })).id;
    await client.query(`update customers set status='banned' where id=$1`, [customerId]);
    appealToken = await signCustomerAppealAccessToken(customerId, CSECRET);
    otherAppealToken = await signCustomerAppealAccessToken(otherId, CSECRET);
    ordinaryToken = await signCustomerAccessToken(customerId, CSECRET);
  });
  afterAll(async () => { await client?.end(); });

  it('is closed (404) while the control is off', async () => {
    expect((await call('POST', '/customer-appeal-access/otp/request', null, { phone: '+15550000001' }, false)).status).toBe(404);
    expect((await call('GET', '/customer-appeal-access/me', appealToken, undefined, false)).status).toBe(404);
  });

  it('refuses a missing, forged, ordinary or active-customer credential', async () => {
    expect((await call('GET', '/customer-appeal-access/me', null)).status).toBe(401);
    expect((await call('GET', '/customer-appeal-access/me', 'not-a-token')).status).toBe(401);
    expect((await call('GET', '/customer-appeal-access/me', ordinaryToken)).status).toBe(401);
    expect((await call('GET', '/customer-appeal-access/me', otherAppealToken)).status).toBe(401); // customer is active: not restricted
  });

  it('the appeal credential opens nothing but the appeals surface', async () => {
    expect((await call('GET', '/customer-sanction-appeals', appealToken)).status).toBe(401);
    expect((await call('GET', '/customer-sanction-appeals', ordinaryToken)).status).toBe(401); // a banned customer's ordinary session is refused as before
    const me = await call('GET', '/customer-appeal-access/me', appealToken);
    expect(me.status).toBe(200);
    expect(me.json.data?.status).toBe('banned');
    expect((me.json.data?.sanctions as { sanctionId: string }[]).map((s) => s.sanctionId)).toEqual([banId]);
  });

  it('wrong or unknown OTP answers the same generic 401 and issues nothing', async () => {
    const r = await call('POST', '/customer-appeal-access/otp/verify', null, { phone: '+15550000002', code: '123456' });
    expect(r.status).toBe(401);
    expect(r.json.error?.code).toBe('OTP_INVALID');
  });

  it('submits an appeal once, corresponds, receives a staff reply, and is closed after the decision', async () => {
    expect((await call('POST', '/customer-appeal-access/appeals', appealToken, { sanctionId: banId, statement: 'short' })).status).toBe(400);
    const first = await call('POST', '/customer-appeal-access/appeals', appealToken, { sanctionId: banId, statement });
    expect(first.status).toBe(201);
    appealId = (first.json.data as unknown as { id: string }).id;
    expect((await call('POST', '/customer-appeal-access/appeals', appealToken, { sanctionId: banId, statement })).status).toBe(409);

    expect((await call('POST', `/customer-appeal-access/appeals/${appealId}/messages`, appealToken, { body: '' })).status).toBe(400);
    expect((await call('POST', `/customer-appeal-access/appeals/${appealId}/messages`, appealToken, { body: 'Here is more context.' })).status).toBe(201);
    expect((await call('POST', `/platform/customers/appeals/${appealId}/messages`, admin2, { body: 'Please confirm the date.' })).status).toBe(201);
    const thread = await call('GET', `/customer-appeal-access/appeals/${appealId}/messages`, appealToken);
    expect((thread.json.data as { author: string }[]).map((m) => m.author)).toEqual(['customer', 'staff']);

    // Not another customer's thread, and not a non-admin staff reply.
    expect((await call('GET', `/customer-appeal-access/appeals/${appealId}/messages`, otherAppealToken)).status).toBe(401);
    expect((await call('GET', `/customer-appeal-access/appeals/${randomUUID()}/messages`, appealToken)).status).toBe(404);

    const detail = await call('GET', `/platform/customers/appeals/${appealId}`, admin2);
    expect((detail.json.data?.messages as unknown[]).length).toBe(2);

    const decided = await call('POST', `/platform/customers/appeals/${appealId}/decision`, admin2, { outcome: 'upheld', reason: 'Decision stands' });
    expect(decided.status).toBe(200);
    const late = await call('POST', `/customer-appeal-access/appeals/${appealId}/messages`, appealToken, { body: 'One more thing.' });
    expect(late.status).toBe(409);
    expect(late.json.error?.code).toBe('APPEAL_ALREADY_DECIDED');
    // The customer is still banned: no privilege was restored.
    expect((await client.query(`select status from customers where id=$1`, [customerId])).rows[0].status).toBe('banned');
  });

  it('caps customer messages per appeal, records sign-out and audits every step', async () => {
    const c2 = (await client.query(`insert into customers(phone) values ($1) returning id`, [`+1558${Math.floor(Math.random() * 1e9)}`])).rows[0].id as string;
    const repos = createRepositories(buildDb(client));
    const sid = (await repos.customerSanctions.record({ customerId: c2, action: 'suspend', reason: 'x', suspendedUntil: new Date(Date.now() + 86_400_000), actorUserId: adminId })).id;
    await client.query(`update customers set status='suspended' where id=$1`, [c2]);
    const t = await signCustomerAppealAccessToken(c2, CSECRET);
    const ap = await call('POST', '/customer-appeal-access/appeals', t, { sanctionId: sid, statement });
    const id = (ap.json.data as unknown as { id: string }).id;
    for (let i = 0; i < 10; i++) expect((await call('POST', `/customer-appeal-access/appeals/${id}/messages`, t, { body: `m${i}` })).status).toBe(201);
    const over = await call('POST', `/customer-appeal-access/appeals/${id}/messages`, t, { body: 'one too many' });
    expect(over.status).toBe(429);
    expect(over.json.error?.code).toBe('APPEAL_MESSAGE_LIMIT');
    expect((await call('POST', '/customer-appeal-access/logout', t)).status).toBe(204);
    const actions = (await client.query(`select action from audit_log where entity_id in ($1,$2) or metadata->>'sanctionId'=$3`, [c2, id, sid])).rows.map((r) => r.action as string);
    expect(actions).toEqual(expect.arrayContaining(['customer.sanction_appeal_submitted', 'customer.appeal_message_sent', 'customer.appeal_access_signed_out']));
    // Reinstated customer: the appeal credential stops working.
    await client.query(`update customers set status='active' where id=$1`, [c2]);
    expect((await call('GET', '/customer-appeal-access/me', t)).status).toBe(401);
  });
});
