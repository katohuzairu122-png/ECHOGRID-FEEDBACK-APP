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

/** PCC-10/11/12: governance, communications and access overviews are aggregate-only, role-scoped, real, and report controls exactly as configured. */
const databaseUrl = process.env.DATABASE_URL;
const SECRET = 'pcc-10-secret';
const app = new Hono<{ Bindings: Bindings }>();
app.route('/api/v1/platform/command-centre', platformDepartmentOverviewRoutes);
app.onError(errorHandler);

interface Overview {
  cases: { open: number }; overrides: { requested: number }; customerSanctionsLast30Days: Record<string, number>;
  supportCases: { open: number }; messagingPolicy: { version: number } | null;
  staff: { admin: number; support: number; billing: number; suspended: number }; ownerDesignated: boolean; activity: { auditEventsLast24Hours: number };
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

describe.skipIf(!databaseUrl)('PCC-10/11/12 department overviews (real HTTP, real PostgreSQL)', () => {
  let client: Client; const run = randomUUID().slice(0, 8);
  const tokens: Record<string, string> = {};
  beforeAll(async () => {
    client = new Client({ connectionString: databaseUrl }); await client.connect();
    const repos = createRepositories(buildDb(client));
    for (const role of ['admin', 'support', 'billing'] as const) {
      const u = await repos.users.create({ email: `pcc10-${role}-${run}@example.test`, fullName: role, passwordHash: 'x', status: 'active' });
      await client.query('update users set platform_role=$2 where id=$1', [u.id, role]);
      tokens[role] = await signAccessToken(u.id, SECRET);
    }
    const plain = await repos.users.create({ email: `pcc10-plain-${run}@example.test`, fullName: 'plain', passwordHash: 'x', status: 'active' });
    tokens.plain = await signAccessToken(plain.id, SECRET);
  });
  afterAll(async () => { await client?.end(); });

  it('is admin-only for every overview and refuses everyone else', async () => {
    for (const path of ['governance', 'communications', 'access']) {
      expect((await get(path, tokens.admin!)).status).toBe(200);
      expect((await get(path, tokens.support!)).status).toBe(403);
      expect((await get(path, tokens.billing!)).status).toBe(403);
      expect((await get(path, tokens.plain!)).status).toBe(403);
      expect((await get(path, '')).status).toBe(401);
    }
    expect((await get('access', tokens.admin!)).cache).toBe('no-store');
  });

  it('staff figures move exactly with the staff records and no identity or confidential complaint figure is exposed', async () => {
    const before = (await get('access', tokens.admin!)).data;
    const repos = createRepositories(buildDb(client));
    const u = await repos.users.create({ email: `pcc10-extra-${run}@example.test`, fullName: 'extra', passwordHash: 'x', status: 'active' });
    await client.query("update users set platform_role='support' where id=$1", [u.id]);
    const after = (await get('access', tokens.admin!)).data;
    expect(after.staff.support).toBe(before.staff.support + 1);
    expect(after.staff.admin).toBe(before.staff.admin);
    await client.query("update users set status='suspended' where id=$1", [u.id]);
    const suspended = (await get('access', tokens.admin!)).data;
    expect(suspended.staff.support).toBe(before.staff.support);
    expect(suspended.staff.suspended).toBe(before.staff.suspended + 1);
    const text = JSON.stringify([suspended, (await get('governance', tokens.admin!)).data, (await get('communications', tokens.admin!)).data]);
    expect(text).not.toMatch(/@|email|complaint|\+\d{6,}/i);
    expect(typeof suspended.ownerDesignated).toBe('boolean');
  });
});
