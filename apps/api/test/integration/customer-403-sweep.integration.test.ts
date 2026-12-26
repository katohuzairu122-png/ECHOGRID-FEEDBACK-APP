import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';
import worker from '../../src/index';
import type { Bindings } from '../../src/config/env';
import { signCustomerAccessToken } from '../../src/customer-auth/customer-jwt';

/**
 * OPS-COR-01E. Runtime authorization sweep: every customer-facing GET route is called through the real Worker entry with the
 * PRODUCTION [vars] from wrangler.toml, once for a signed-in customer WITHOUT a verified phone and once WITH one. Every 403 is
 * listed and must be one of the documented, intentional gates; an unexplained 403 fails the test. Synthetic customers only.
 */
const SECRET = 'customer-403-sweep-fixture-secret-do-not-use';
const ROUTES = [
  '/customer-profile', '/customer-language', '/customer-memberships', '/customer-identity-links', '/consents', '/consents/legal-acceptance',
  '/loyalty/me/accounts', '/loyalty/me/notification-categories', '/loyalty/me/sessions', '/loyalty/me/customer-qr', '/loyalty/me/notifications', '/loyalty/me/notifications/unread-count', '/loyalty/me/profile',
  '/loyalty/me/recent-activity', '/loyalty/me/reward-wallet', '/messaging/me/conversations', '/messaging/me/unread-count',
  '/community/me', '/community/me/terms', '/community-points/me', '/community-points/me/transactions',
  '/community/social/profile', '/community/social/suggestions', '/community/social/following', '/community/social/blocks', '/community/notifications',
  '/community/notifications/unread-count', '/community/notifications/preferences', '/community/posts/mine', '/community/journeys',
  '/network/feed', '/network/follows', '/tentaship-badges/me', '/customer-support/cases', '/business-support/cases', '/privacy-center',
  '/orphan-claims/me', '/orphan-settlements', '/surveys/me/participations'
];
/**
 * The intentional gates, found by running the sweep against the production configuration:
 *  - a customer WITHOUT a verified phone is refused (403 PHONE_VERIFICATION_REQUIRED) on exactly the Community feed and follows;
 *  - a customer with a PENDING deletion is refused everywhere except restore/sign-out (403 ACCOUNT_DELETION_PENDING);
 *  - a customer with a verified phone and no restriction is never refused on a customer route.
 * Any other 403 is a defect. (The staff-only /communications routes are not customer routes.)
 */
const PHONE_GATED = ['/network/feed', '/network/follows'];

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

describe.skipIf(!process.env.DATABASE_URL)('Customer 403 sweep (integration)', () => {
  let admin: Client; const ids = {} as Record<'noPhone' | 'phone' | 'deleting', string>;
  const results: Record<string, Array<{ route: string; status: number; code?: string | undefined }>> = { noPhone: [], phone: [], deleting: [] };

  async function call(customerId: string, path: string) {
    const token = await signCustomerAccessToken(customerId, SECRET);
    const env = {
      ...productionVars(), HYPERDRIVE: { connectionString: process.env.DATABASE_URL }, CUSTOMER_JWT_SECRET: SECRET,
      QR_TOKEN_SECRET: 'x'.repeat(40), FRAUD_DETECTION_SALT: 'y'.repeat(40), CACHE: kv, CUSTOMER_API_RATE_LIMITER: allow, PUBLIC_RATE_LIMITER: allow,
      AUTH_RATE_LIMITER: allow, API_RATE_LIMITER: allow, JOBS: { send: async () => {}, sendBatch: async () => {} },
    } as unknown as Bindings;
    const pending: Promise<unknown>[] = [];
    const res = await worker.fetch(new Request(`https://api.test/api/v1${path}`, { headers: { Authorization: `Bearer ${token}` } }),
      env, { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => {}, props: {} } as never);
    await Promise.allSettled(pending);
    const body = (await res.json().catch(() => ({}))) as { error?: { code?: string } };
    return { status: res.status, code: body.error?.code };
  }

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    ids.noPhone = (await admin.query("INSERT INTO customers (status) VALUES ('active') RETURNING id")).rows[0].id;
    ids.deleting = (await admin.query("INSERT INTO customers (status, phone, phone_verified_at) VALUES ('active', '+15550200' || floor(random()*900+100)::int, now()) RETURNING id")).rows[0].id;
    await admin.query("INSERT INTO customer_deletion_requests (customer_id, status, requested_at, scheduled_for) VALUES ($1, 'pending', now(), now() + interval '30 days')", [ids.deleting]);
    ids.phone = (await admin.query("INSERT INTO customers (status, phone, phone_verified_at) VALUES ('active', '+15550100' || floor(random()*900+100)::int, now()) RETURNING id")).rows[0].id;
  });
  afterAll(async () => { await admin.end(); });

  const run = async (who: 'noPhone' | 'phone' | 'deleting') => {
    for (const route of ROUTES) results[who]!.push({ route, ...(await call(ids[who], route)) });
    const denied = results[who]!.filter((r) => r.status === 403);
    console.log(`SWEEP ${who}: ${results[who]!.length} routes, 403s=${JSON.stringify(denied)}, 5xx=${JSON.stringify(results[who]!.filter((r) => r.status >= 500))}`);
    expect(results[who]!.filter((r) => r.status === 401 || r.status >= 500)).toEqual([]);
    return denied;
  };

  it('a customer with a verified phone is never refused on a customer route', async () => {
    expect(await run('phone')).toEqual([]);
  });

  it('without a verified phone, exactly the Community feed and follows ask for verification', async () => {
    const denied = await run('noPhone');
    expect(denied.map((r) => r.route).sort()).toEqual([...PHONE_GATED].sort());
    expect(denied.every((r) => r.code === 'PHONE_VERIFICATION_REQUIRED')).toBe(true);
  });

  it('a pending deletion is refused everywhere with ACCOUNT_DELETION_PENDING', async () => {
    const denied = await run('deleting');
    // Routes whose feature control is off in production answer 404 before any customer check (not a 403, and the same for every customer).
    const off = results.deleting!.filter((r) => r.status === 404).map((r) => r.route).sort();
    expect(off).toEqual(['/business-support/cases', '/customer-support/cases', '/privacy-center', '/tentaship-badges/me']);
    expect(denied).toHaveLength(ROUTES.length - off.length);
    expect(denied.every((r) => r.code === 'ACCOUNT_DELETION_PENDING')).toBe(true);
  });
});
