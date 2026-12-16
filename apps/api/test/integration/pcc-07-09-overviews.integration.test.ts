import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import type { Bindings } from '../../src/config/env';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { errorHandler } from '../../src/lib/error-handler';
import { platformDepartmentOverviewRoutes } from '../../src/platform/department-overviews.routes';
import { signAccessToken } from '../../src/auth/jwt';

/** PCC-07/08/09: department overviews are aggregate-only, role-scoped, real, and report controls exactly as configured. */
const databaseUrl = process.env.DATABASE_URL;
const SECRET = 'pcc-07-secret';
const app = new Hono<{ Bindings: Bindings }>();
app.route('/api/v1/platform/command-centre', platformDepartmentOverviewRoutes);
app.onError(errorHandler);

interface Overview {
  controls: { badges: boolean; shuffle: boolean; drops: boolean; discovery: boolean };
  communityPoints: { issuedLast30Days: number };
  plans: { active: number; inactive: number };
  subscriptions: { active: number };
  byPlan: Array<{ key: string; name: string; subscriptions: number }>;
}
async function get(path: string, token: string, extra: Record<string, string> = {}) {
  const pending: Promise<unknown>[] = [];
  const env = { HYPERDRIVE: { connectionString: process.env.APP_RUNTIME_DATABASE_URL ?? databaseUrl }, JWT_ACCESS_SECRET: SECRET, API_RATE_LIMITER: { limit: async () => ({ success: true }) }, ...extra } as unknown as Bindings;
  const res = await app.request(`/api/v1/platform/command-centre/${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} }, env,
    { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => {}, props: {} });
  await Promise.all(pending);
  const json = (await res.json().catch(() => ({}))) as { data?: Partial<Overview> };
  return { status: res.status, cache: res.headers.get('cache-control'), data: json.data as Overview };
}

describe.skipIf(!databaseUrl)('PCC-07/08/09 department overviews (real HTTP, real PostgreSQL)', () => {
  let client: Client; const run = randomUUID().slice(0, 8);
  const tokens: Record<string, string> = {};
  beforeAll(async () => {
    client = new Client({ connectionString: databaseUrl }); await client.connect();
    const repos = createRepositories(buildDb(client));
    for (const role of ['admin', 'support', 'billing'] as const) {
      const u = await repos.users.create({ email: `pcc7-${role}-${run}@example.test`, fullName: role, passwordHash: 'x', status: 'active' });
      await client.query('update users set platform_role=$2 where id=$1', [u.id, role]);
      tokens[role] = await signAccessToken(u.id, SECRET);
    }
    const plain = await repos.users.create({ email: `pcc7-plain-${run}@example.test`, fullName: 'plain', passwordHash: 'x', status: 'active' });
    tokens.plain = await signAccessToken(plain.id, SECRET);
  });
  afterAll(async () => { await client?.end(); });

  it('scopes each overview to the roles of the workspaces it summarises', async () => {
    for (const role of ['admin', 'support', 'billing']) expect((await get('loyalty', tokens[role]!)).status).toBe(200);
    expect([(await get('publishing', tokens.admin!)).status, (await get('publishing', tokens.support!)).status, (await get('publishing', tokens.billing!)).status]).toEqual([200, 403, 403]);
    expect([(await get('commercial', tokens.admin!)).status, (await get('commercial', tokens.billing!)).status, (await get('commercial', tokens.support!)).status]).toEqual([200, 200, 403]);
    for (const path of ['loyalty', 'publishing', 'commercial']) {
      expect((await get(path, tokens.plain!)).status).toBe(403);
      expect((await get(path, '')).status).toBe(401);
    }
    expect((await get('loyalty', tokens.admin!)).cache).toBe('no-store');
  });

  it('reports the independent controls exactly as configured and carries no personal data', async () => {
    const off = (await get('loyalty', tokens.admin!)).data;
    expect(off.controls).toEqual({ badges: false, shuffle: false, drops: false, discovery: false });
    const on = (await get('loyalty', tokens.admin!, { TENTASHIP_BADGES_ENABLED: 'true', TENTASHIP_DROPS_ENABLED: 'yes' })).data;
    expect(on.controls).toEqual({ badges: true, shuffle: false, drops: false, discovery: false });
    const disc = (await get('loyalty', tokens.admin!, { TENTASHIP_SHUFFLE_DISCOVERY_ENABLED: 'true' })).data;
    expect(disc.controls).toEqual({ badges: false, shuffle: false, drops: false, discovery: true });
    const text = JSON.stringify([off, (await get('publishing', tokens.admin!)).data, (await get('commercial', tokens.admin!)).data]);
    expect(text).not.toMatch(/@|email|phone|\+\d{6,}/i);
    expect(off.communityPoints.issuedLast30Days).toBeGreaterThanOrEqual(0);
  });

  it('commercial figures move exactly with the plan records', async () => {
    const before = (await get('commercial', tokens.billing!)).data;
    await client.query(`insert into subscription_plans (key, name, price_monthly_cents, price_yearly_cents, currency, max_branches, max_users, features, is_active, sort_order)
      values ($1, 'PCC7 plan', 100, 1000, 'USD', 1, 1, '{}'::jsonb, true, 999), ($2, 'PCC7 hidden', 100, 1000, 'USD', 1, 1, '{}'::jsonb, false, 999)`, [`pcc7-a-${run}`, `pcc7-b-${run}`]);
    const after = (await get('commercial', tokens.billing!)).data;
    expect(after.plans.active).toBe(before.plans.active + 1);
    expect(after.plans.inactive).toBe(before.plans.inactive + 1);
    expect(after.byPlan.find((p: { key: string }) => p.key === `pcc7-a-${run}`)).toEqual({ key: `pcc7-a-${run}`, name: 'PCC7 plan', subscriptions: 0 });
    expect(after.subscriptions.active).toBe(before.subscriptions.active);
  });
});
