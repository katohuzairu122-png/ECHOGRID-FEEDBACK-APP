import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';
import worker from '../../src/index';
import type { Bindings } from '../../src/config/env';
import { signCustomerAccessToken } from '../../src/customer-auth/customer-jwt';

/**
 * OPS-COR-01E (mutating routes, CL-04). Runtime authorization sweep: every customer-facing POST/PUT/PATCH/DELETE route is called through the real Worker entry with the
 * PRODUCTION [vars] from wrangler.toml, once for a signed-in customer WITHOUT a verified phone and once WITH one. Every 403 is
 * listed and must be one of the documented, intentional gates; an unexplained 403 fails the test. Synthetic customers only.
 */
const SECRET = 'customer-403-sweep-fixture-secret-do-not-use';
const U = '00000000-0000-4000-8000-000000000001';
const MUTATING: Array<[string, string, string]> = [
  ['PUT', '/customer-profile', '/'], ['PUT', '/customer-language', '/'],
  ['POST', '/customer-memberships', '/disclosure'], ['POST', '/customer-memberships', '/join'], ['POST', '/customer-memberships', `/${U}/leave`],
  ['PATCH', '/loyalty/me', '/profile'], ['POST', '/loyalty/me', '/notifications/read-all'], ['POST', '/loyalty/me', `/notifications/${U}/read`],
  ['POST', '/loyalty/me', '/customer-qr/revoke'], ['POST', '/loyalty/me', '/actions/resolve-business'], ['POST', '/loyalty/me', '/join'],
  ['POST', '/loyalty/me', '/checkin'], ['PATCH', '/loyalty/me', `/notification-preferences/${U}`],
  ['PUT', '/loyalty/me', '/notification-categories'], ['POST', '/loyalty/me', '/notification-categories/enable-all'], ['POST', '/loyalty/me', '/notification-categories/disable-all'],
  ['POST', '/messaging/me', `/conversations/${U}/read`], ['POST', '/messaging/me', `/conversations/${U}/messages`],
  ['POST', '/community/me', '/join'], ['POST', '/community/me', '/leave'],
  ['PUT', '/community/social', '/profile'], ['PUT', '/community/social', `/follows/${U}`], ['DELETE', '/community/social', `/follows/${U}`],
  ['PUT', '/community/social', `/blocks/${U}`], ['DELETE', '/community/social', `/blocks/${U}`],
  ['POST', '/community/notifications', '/read-all'], ['POST', '/community/notifications', `/${U}/read`],
  ['POST', '/community/posts', '/'], ['PATCH', '/community/posts', '/none'], ['DELETE', '/community/posts', '/none'],
  ['POST', '/community/interactions', '/posts/none/comments'], ['POST', '/community/interactions', '/reports'],
  ['PUT', '/community/interactions', '/posts/none/like'], ['DELETE', '/community/interactions', '/posts/none/like'],
];
const OWN_GATES = new Set(['PHONE_VERIFICATION_REQUIRED']);

function productionVars(): Record<string, string> {
  const lines = readFileSync(join(process.cwd(), 'wrangler.toml'), 'utf8').split('\n');
  const vars: Record<string, string> = {};
  let inVars = false;
  for (const line of lines) {
    if (/^\[.+\]\s*$/.test(line)) { inVars = line.trim() === '[vars]'; continue; }
    const m = inVars ? line.match(/^([A-Z0-9_]+)\s*=\s*"([^"]*)"/) : null;
    if (m) vars[m[1]!] = m[2]!;
  }
  return vars;
}
const allow = { limit: async () => ({ success: true }) };
const kv = { get: async () => null, put: async () => {}, delete: async () => {}, list: async () => ({ keys: [] }) };

describe.skipIf(!process.env.DATABASE_URL)('Customer mutating-route 403 sweep (integration)', () => {
  let admin: Client; const ids = {} as Record<'noPhone' | 'phone' | 'deleting', string>;

  async function call(customerId: string, [method, prefix, path]: [string, string, string]) {
    const token = await signCustomerAccessToken(customerId, SECRET);
    const env = {
      ...productionVars(), HYPERDRIVE: { connectionString: process.env.DATABASE_URL }, CUSTOMER_JWT_SECRET: SECRET,
      QR_TOKEN_SECRET: 'x'.repeat(40), FRAUD_DETECTION_SALT: 'y'.repeat(40), CACHE: kv, CUSTOMER_API_RATE_LIMITER: allow, PUBLIC_RATE_LIMITER: allow,
      AUTH_RATE_LIMITER: allow, API_RATE_LIMITER: allow, JOBS: { send: async () => {}, sendBatch: async () => {} },
    } as unknown as Bindings;
    const pending: Promise<unknown>[] = [];
    const url = `https://api.test/api/v1${prefix}${path === '/' ? '' : path}`;
    const res = await worker.fetch(new Request(url, { method, headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: '{}' }),
      env, { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => {}, props: {} } as never);
    await Promise.allSettled(pending);
    const body = (await res.json().catch(() => ({}))) as { error?: { code?: string } };
    return { route: `${method} ${prefix}${path}`, status: res.status, code: body.error?.code };
  }

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    ids.noPhone = (await admin.query("INSERT INTO customers (status) VALUES ('active') RETURNING id")).rows[0].id;
    ids.deleting = (await admin.query("INSERT INTO customers (status, phone, phone_verified_at) VALUES ('active', '+15550400' || floor(random()*900+100)::int, now()) RETURNING id")).rows[0].id;
    await admin.query("INSERT INTO customer_deletion_requests (customer_id, status, requested_at, scheduled_for) VALUES ($1, 'pending', now(), now() + interval '30 days')", [ids.deleting]);
    ids.phone = (await admin.query("INSERT INTO customers (status, phone, phone_verified_at) VALUES ('active', '+15550300' || floor(random()*900+100)::int, now()) RETURNING id")).rows[0].id;
  });
  afterAll(async () => { await admin.end(); });

  const run = async (who: 'noPhone' | 'phone' | 'deleting') => {
    const out = [];
    for (const r of MUTATING) out.push(await call(ids[who], r));
    console.log(`MSWEEP ${who}: ${JSON.stringify(out.filter((r) => r.status === 403 || r.status === 401 || r.status >= 500))}`);
    expect(out.filter((r) => r.status === 401 || r.status >= 500)).toEqual([]);
    return out.filter((r) => r.status === 403);
  };

  it('a customer with a verified phone is never refused with 403 on a mutating customer route', async () => {
    expect(await run('phone')).toEqual([]);
  });

  it('without a verified phone, only the documented phone gate refuses', async () => {
    const denied = await run('noPhone');
    expect(denied.filter((r) => !OWN_GATES.has(r.code ?? ''))).toEqual([]);
  });

  it('a pending deletion is refused with ACCOUNT_DELETION_PENDING only', async () => {
    const denied = await run('deleting');
    expect(denied.filter((r) => r.code !== 'ACCOUNT_DELETION_PENDING')).toEqual([]);
  });
});
