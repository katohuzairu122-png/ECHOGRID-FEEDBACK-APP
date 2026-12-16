import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import type { Bindings } from '../../src/config/env';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { errorHandler } from '../../src/lib/error-handler';
import { platformCommandCentreRoutes } from '../../src/platform/command-centre.routes';
import { platformDepartmentOverviewRoutes } from '../../src/platform/department-overviews.routes';
import { signAccessToken } from '../../src/auth/jwt';

/**
 * PCC-13/14/16: operations and configuration overviews, plus the authorization matrix over EVERY Command Centre route (PCC-04 summary and all department
 * overviews) so a new route cannot ship without an explicit role decision.
 */
const databaseUrl = process.env.DATABASE_URL;
const SECRET = 'pcc-13-secret';
const app = new Hono<{ Bindings: Bindings }>();
app.route('/api/v1/platform/command-centre', platformCommandCentreRoutes);
app.route('/api/v1/platform/command-centre', platformDepartmentOverviewRoutes);
app.onError(errorHandler);

interface Body { environment?: string; release?: string | null; alertDeliveryConfigured?: boolean; controls?: Array<{ key: string; enabled: boolean }>; jobs?: { mediaFailedLast7Days: number } }
async function get(path: string, token: string, extra: Record<string, string> = {}) {
  const pending: Promise<unknown>[] = [];
  const env = { HYPERDRIVE: { connectionString: process.env.APP_RUNTIME_DATABASE_URL ?? databaseUrl }, JWT_ACCESS_SECRET: SECRET, API_RATE_LIMITER: { limit: async () => ({ success: true }) }, ...extra } as unknown as Bindings;
  const res = await app.request(`/api/v1/platform/command-centre/${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} }, env,
    { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => {}, props: {} });
  await Promise.all(pending);
  const json = (await res.json().catch(() => ({}))) as { data?: Body };
  return { status: res.status, cache: res.headers.get('cache-control'), data: json.data as Body };
}

/** Every route and the roles the server must admit. Anything not listed for a role must answer 403. */
const MATRIX: Record<string, Array<'admin' | 'support' | 'billing'>> = {
  summary: ['admin', 'support', 'billing'],
  loyalty: ['admin', 'support', 'billing'],
  commercial: ['admin', 'billing'],
  publishing: ['admin'], governance: ['admin'], communications: ['admin'], access: ['admin'], operations: ['admin'], configuration: ['admin'],
};

describe.skipIf(!databaseUrl)('PCC-13/14/16 operations, configuration and authorization matrix (real HTTP, real PostgreSQL)', () => {
  let client: Client; const run = randomUUID().slice(0, 8);
  const tokens: Record<string, string> = {};
  beforeAll(async () => {
    client = new Client({ connectionString: databaseUrl }); await client.connect();
    const repos = createRepositories(buildDb(client));
    for (const role of ['admin', 'support', 'billing'] as const) {
      const u = await repos.users.create({ email: `pcc13-${role}-${run}@example.test`, fullName: role, passwordHash: 'x', status: 'active' });
      await client.query('update users set platform_role=$2 where id=$1', [u.id, role]);
      tokens[role] = await signAccessToken(u.id, SECRET);
    }
    const plain = await repos.users.create({ email: `pcc13-plain-${run}@example.test`, fullName: 'plain', passwordHash: 'x', status: 'active' });
    tokens.plain = await signAccessToken(plain.id, SECRET);
  });
  afterAll(async () => { await client?.end(); });

  it('admits exactly the declared roles on every Command Centre route, refuses everyone else and never caches', async () => {
    for (const [path, allowed] of Object.entries(MATRIX)) {
      for (const role of ['admin', 'support', 'billing'] as const) {
        const res = await get(path, tokens[role]!);
        expect([path, role, res.status]).toEqual([path, role, allowed.includes(role) ? 200 : 403]);
        if (res.status === 200) expect(res.cache).toBe('no-store');
      }
      expect([path, (await get(path, tokens.plain!)).status]).toEqual([path, 403]);
      expect([path, (await get(path, '')).status]).toEqual([path, 401]);
    }
  });

  it('has an explicit role decision for every route registered on the overview router', () => {
    const paths = new Set(platformDepartmentOverviewRoutes.routes.filter((r) => r.method === 'GET').map((r) => r.path.replace(/^\//, '')));
    expect([...paths].sort()).toEqual(Object.keys(MATRIX).filter((k) => k !== 'summary').sort());
  });

  it('reports operations signals without secrets and shortens the release identifier', async () => {
    const off = (await get('operations', tokens.admin!, { ENVIRONMENT: 'staging', GOV_ENG_RELEASE_SHA: 'a'.repeat(40) })).data;
    expect(off).toMatchObject({ environment: 'staging', release: 'a'.repeat(12), alertDeliveryConfigured: false, database: 'reachable' });
    const on = (await get('operations', tokens.admin!, { OPS_ALERT_WEBHOOK_URL: 'https://hooks.example.test/secret-token' })).data;
    expect(on.alertDeliveryConfigured).toBe(true);
    expect(JSON.stringify(on)).not.toContain('secret-token');
    expect(on.release).toBeNull();
  });

  it('lists only literal true/false *_ENABLED controls, sorted, with no other setting or secret', async () => {
    const env = { ENVIRONMENT: 'production', ZED_FEATURE_ENABLED: 'true', ALPHA_FEATURE_ENABLED: 'false', ODD_ENABLED: 'yes', STRIPE_SECRET_KEY: 'sk_live_x', OPS_ALERT_WEBHOOK_URL: 'https://hooks.example.test/x', NOT_ENABLED_FLAG: 'true' };
    const res = (await get('configuration', tokens.admin!, env)).data;
    expect(res.controls).toEqual([{ key: 'ALPHA_FEATURE_ENABLED', enabled: false }, { key: 'ZED_FEATURE_ENABLED', enabled: true }]);
    const text = JSON.stringify(res);
    expect(text).not.toMatch(/sk_live|hooks\.example|NOT_ENABLED_FLAG|ODD_ENABLED/);
  });
});
