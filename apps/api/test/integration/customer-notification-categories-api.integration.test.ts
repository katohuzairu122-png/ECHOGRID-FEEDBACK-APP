import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';
import worker from '../../src/index';
import type { Bindings } from '../../src/config/env';
import { signCustomerAccessToken } from '../../src/customer-auth/customer-jwt';

/**
 * GCLAP-01E E2/E5: the customer notification category API through the real Worker entry with the production [vars]. Synthetic customers, disposable database.
 * Covers authentication, default OFF, persistence, individual selection, bulk enable/disable, rejection of required and unknown keys, isolation between
 * customers, no effect on business consent, and the audit trail.
 */
const SECRET = 'customer-notification-categories-fixture-secret-not-real';
function productionVars(): Record<string, string> {
  const vars: Record<string, string> = {};
  let inVars = false;
  for (const line of readFileSync(join(process.cwd(), 'wrangler.toml'), 'utf8').split('\n')) {
    if (/^\[.+\]\s*$/.test(line)) { inVars = line.trim() === '[vars]'; continue; }
    const m = inVars ? line.match(/^([A-Z0-9_]+)\s*=\s*"([^"]*)"/) : null;
    if (m) vars[m[1]!] = m[2]!;
  }
  return vars;
}
const allow = { limit: async () => ({ success: true }) };
const kv = { get: async () => null, put: async () => {}, delete: async () => {}, list: async () => ({ keys: [] }) };
type Dto = { required: string[]; optional: Array<{ category: string; enabled: boolean }> };

describe.skipIf(!process.env.DATABASE_URL)('customer notification categories API (integration)', () => {
  let admin: Client;
  let a: string;
  let b: string;
  const BASE = '/loyalty/me/notification-categories';

  async function call(customerId: string | null, method: string, path: string, body?: unknown) {
    const env = {
      ...productionVars(), HYPERDRIVE: { connectionString: process.env.DATABASE_URL }, CUSTOMER_JWT_SECRET: SECRET,
      QR_TOKEN_SECRET: 'x'.repeat(40), FRAUD_DETECTION_SALT: 'y'.repeat(40), CACHE: kv, CUSTOMER_API_RATE_LIMITER: allow, PUBLIC_RATE_LIMITER: allow,
      AUTH_RATE_LIMITER: allow, API_RATE_LIMITER: allow, JOBS: { send: async () => {}, sendBatch: async () => {} },
    } as unknown as Bindings;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (customerId) headers.Authorization = `Bearer ${await signCustomerAccessToken(customerId, SECRET)}`;
    const pending: Promise<unknown>[] = [];
    const res = await worker.fetch(new Request(`https://api.test/api/v1${path}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }),
      env, { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => {}, props: {} } as never);
    await Promise.allSettled(pending);
    const json = (await res.json().catch(() => ({}))) as { data?: Dto; error?: { code?: string } };
    return { status: res.status, data: json.data, code: json.error?.code };
  }
  const on = (d?: Dto) => (d?.optional ?? []).filter((c) => c.enabled).map((c) => c.category).sort();

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    const mk = async (n: number) => (await admin.query(`INSERT INTO customers (status, phone, phone_verified_at) VALUES ('active', '+1555030' || floor(random()*9000+1000)::int || '${n}', now()) RETURNING id`)).rows[0].id as string;
    a = await mk(1); b = await mk(2);
  });
  afterAll(async () => { await admin.query('DELETE FROM customers WHERE id = ANY($1::uuid[])', [[a, b]]); await admin.end(); });

  it('requires a customer session', async () => {
    for (const [m, p] of [['GET', BASE], ['PUT', BASE], ['POST', `${BASE}/enable-all`], ['POST', `${BASE}/disable-all`]] as const) {
      expect((await call(null, m, p, m === 'PUT' ? { categories: { surveys: true } } : undefined)).status).toBe(401);
    }
  });

  it('defaults every optional category to off and lists the four required ones', async () => {
    const r = await call(a, 'GET', BASE);
    expect(r.status).toBe(200);
    expect(r.data?.optional).toHaveLength(10);
    expect(on(r.data)).toEqual([]);
    expect(r.data?.required).toEqual(['security_alerts', 'account_access_requests', 'transaction_confirmations', 'essential_service_notices']);
  });

  it('persists individual selection and keeps customers isolated', async () => {
    const put = await call(a, 'PUT', BASE, { categories: { surveys: true, reward_reminders: true } });
    expect(put.status).toBe(200);
    expect(on(put.data)).toEqual(['reward_reminders', 'surveys']);
    expect(on((await call(a, 'GET', BASE)).data)).toEqual(['reward_reminders', 'surveys']);
    expect(on((await call(b, 'GET', BASE)).data)).toEqual([]);
    await call(a, 'PUT', BASE, { categories: { surveys: false } });
    expect(on((await call(a, 'GET', BASE)).data)).toEqual(['reward_reminders']);
  });

  it('enable-all and disable-all change only the signed-in customer', async () => {
    expect(on((await call(a, 'POST', `${BASE}/enable-all`)).data)).toHaveLength(10);
    expect(on((await call(b, 'GET', BASE)).data)).toEqual([]);
    expect(on((await call(a, 'POST', `${BASE}/disable-all`)).data)).toEqual([]);
  });

  it('rejects required, unknown and malformed input and writes nothing', async () => {
    for (const body of [{ categories: { security_alerts: false } }, { categories: { nonsense: true } }, { categories: {} }, { categories: { surveys: 'yes' } }, { categories: { surveys: true }, customerId: b }, {}]) {
      const r = await call(a, 'PUT', BASE, body);
      expect(r.status).toBe(400);
    }
    expect(on((await call(a, 'GET', BASE)).data)).toEqual([]);
    expect((await call(b, 'GET', BASE)).data?.optional.every((c) => !c.enabled)).toBe(true);
  });

  it('never grants or changes business consent, and audits each real change once', async () => {
    const consent = async () => (await admin.query('SELECT count(*)::int AS n FROM consent_grants WHERE customer_id = ANY($1::uuid[])', [[a, b]])).rows[0].n as number;
    const audits = async () => (await admin.query("SELECT count(*)::int AS n FROM audit_log WHERE action = 'customer.notification_category_changed' AND entity_id = $1", [a])).rows[0].n as number;
    const consentBefore = await consent();
    const auditBefore = await audits();
    await call(a, 'POST', `${BASE}/enable-all`); // 10 real changes
    await call(a, 'POST', `${BASE}/enable-all`); // repeat: 0 changes, so no audit rows
    await call(a, 'POST', `${BASE}/disable-all`); // 10 real changes
    expect(await consent()).toBe(consentBefore);
    expect((await audits()) - auditBefore).toBe(20);
  });
});
