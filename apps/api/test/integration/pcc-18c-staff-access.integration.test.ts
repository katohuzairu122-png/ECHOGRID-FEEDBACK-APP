import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import type { Bindings } from '../../src/config/env';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { errorHandler } from '../../src/lib/error-handler';
import { platformStaffAccessRoutes } from '../../src/platform/staff-access.routes';
import { platformConfigGovernanceRoutes } from '../../src/platform/config-governance.routes';
import { resolvePlatformPermissions } from '../../src/platform/platform-permissions';
import { signAccessToken } from '../../src/auth/jwt';

/** PCC-18C/18D: staff access management and configuration governance. Real routes, real PostgreSQL, real owner designation. */
const databaseUrl = process.env.DATABASE_URL;
const SECRET = 'pcc-18c-secret';
const app = new Hono<{ Bindings: Bindings }>();
app.route('/api/v1/platform/staff', platformStaffAccessRoutes);
app.route('/api/v1/platform/configuration', platformConfigGovernanceRoutes);
app.onError(errorHandler);

async function call(base: 'staff' | 'configuration', path: string, token: string | null | undefined, init: { method?: string; body?: unknown } = {}) {
  const pending: Promise<unknown>[] = [];
  const env = { HYPERDRIVE: { connectionString: databaseUrl }, JWT_ACCESS_SECRET: SECRET, API_RATE_LIMITER: { limit: async () => ({ success: true }) }, TENTASHIP_BADGES_ENABLED: undefined } as unknown as Bindings;
  const headers: Record<string, string> = { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init.body ? { 'Content-Type': 'application/json' } : {}) };
  const res = await app.request(`/api/v1/platform/${base}${path}`, { method: init.method ?? 'GET', headers, ...(init.body ? { body: JSON.stringify(init.body) } : {}) }, env, { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughException: () => {} } as unknown as ExecutionContext);
  await Promise.all(pending);
  const text = await res.text();
  const json = (text ? JSON.parse(text) : {}) as { data?: Record<string, unknown>; error?: { code?: string } };
  return { status: res.status, json, code: json.error?.code };
}

describe.skipIf(!databaseUrl)('PCC-18C staff access and PCC-18D configuration governance', () => {
  let client: Client; const run = randomUUID().slice(0, 8);
  const id: Record<string, string> = {}; const tok: Record<string, string> = {};
  const why = 'Quarterly access review decision';
  const resetAdmin2 = () => client.query("update users set status='active', platform_role='admin' where id=$1", [id.admin2]);

  const mk = async (repos: ReturnType<typeof createRepositories>, key: string, role: string | null, status = 'active') => {
    const u = await repos.users.create({ email: `pcc18c-${key}-${run}@example.test`, fullName: key, passwordHash: 'x', status });
    if (role) await client.query('update users set platform_role=$2 where id=$1', [u.id, role]);
    id[key] = u.id; tok[key] = await signAccessToken(u.id, SECRET);
  };

  beforeAll(async () => {
    client = new Client({ connectionString: databaseUrl }); await client.connect();
    const repos = createRepositories(buildDb(client));
    await mk(repos, 'owner', 'admin'); await mk(repos, 'admin2', 'admin'); await mk(repos, 'support', 'support'); await mk(repos, 'billing', 'billing'); await mk(repos, 'plain', null);
    await client.query("UPDATE platform_owner_designations SET ended_at = now(), ended_reference = 'pcc18c-reset' WHERE ended_at IS NULL");
    await client.query("INSERT INTO platform_owner_designations(user_id, designation_reference) VALUES ($1, 'pcc-18c-test-designation')", [id.owner]);
  });
  afterAll(async () => {
    await client?.query("UPDATE platform_owner_designations SET ended_at = now(), ended_reference = 'pcc18c-done' WHERE ended_at IS NULL").catch(() => undefined);
    await client?.end();
  });

  it('only administrators read the directory; support, billing, no-role and anonymous are refused; the response carries no secrets', async () => {
    expect((await call('staff', '', tok.admin2)).status).toBe(200);
    for (const k of ['support', 'billing', 'plain']) expect((await call('staff', '', tok[k])).status).toBe(403);
    expect((await call('staff', '', null)).status).toBe(401);
    const r = await call('staff', '', tok.owner);
    expect(JSON.stringify(r.json)).not.toMatch(/password|hash|token/i);
    expect((r.json.data as { staff: { id: string; isOwner: boolean }[] }).staff.find((s) => s.id === id.owner)?.isOwner).toBe(true);
  });

  it('a non-owner administrator cannot change roles or grant permissions; self change and forged ids are refused', async () => {
    expect((await call('staff', `/${id.support}/role`, tok.admin2, { method: 'POST', body: { role: 'admin', reason: why } })).code).toBe('OWNER_AUTHORITY_REQUIRED');
    expect((await call('staff', `/${id.support}/grants`, tok.admin2, { method: 'POST', body: { permission: 'platform:moderation', reason: why } })).code).toBe('OWNER_AUTHORITY_REQUIRED');
    expect((await call('staff', `/${id.owner}/role`, tok.owner, { method: 'POST', body: { role: 'support', reason: why } })).code).toBe('SELF_CHANGE_FORBIDDEN');
    expect((await call('staff', `/${id.admin2}/status`, tok.admin2, { method: 'POST', body: { status: 'suspended', reason: why } })).code).toBe('SELF_CHANGE_FORBIDDEN');
    expect((await call('staff', `/${randomUUID()}/role`, tok.owner, { method: 'POST', body: { role: 'support', reason: why } })).code).toBe('STAFF_NOT_FOUND');
    expect((await call('staff', '/not-a-uuid/role', tok.owner, { method: 'POST', body: { role: 'support', reason: why } })).status).toBe(404);
    expect((await call('staff', `/${id.support}/role`, tok.owner, { method: 'POST', body: { role: 'owner', reason: why } })).status).toBe(400);
    expect((await call('staff', `/${id.support}/role`, tok.owner, { method: 'POST', body: { role: 'admin', reason: 'short' } })).status).toBe(400);
    expect((await client.query('select platform_role from users where id=$1', [id.support])).rows[0].platform_role).toBe('support');
  });

  it('the owner changes a role; sessions are revoked, the change is audited with previous and new value and the reason', async () => {
    await client.query(`insert into refresh_tokens(user_id, token_hash, session_id, expires_at) values ($1, $2, $3, now() + interval '1 day')`, [id.billing, `h-${run}`, randomUUID()]);
    const r = await call('staff', `/${id.billing}/role`, tok.owner, { method: 'POST', body: { role: 'support', reason: why } });
    expect(r.status).toBe(200); expect(r.json.data).toMatchObject({ role: 'support', sessionsRevoked: 1 });
    expect((await client.query('select count(*)::int n from refresh_tokens where user_id=$1 and revoked_at is null', [id.billing])).rows[0].n).toBe(0);
    const a = (await client.query(`select actor_user_id, metadata from audit_log where action='platform.staff_role_changed' and entity_id=$1`, [id.billing])).rows[0];
    expect(a.actor_user_id).toBe(id.owner); expect(a.metadata).toMatchObject({ previousRole: 'billing', newRole: 'support', reason: why });
    expect((await call('staff', `/${id.billing}/role`, tok.owner, { method: 'POST', body: { role: 'support', reason: why } })).code).toBe('ROLE_UNCHANGED');
  });

  it('suspension: an administrator may suspend non-admin staff (emergency), never an administrator or the owner; reactivation is the owner only; suspended staff are refused at once', async () => {
    expect((await call('staff', `/${id.owner}/status`, tok.admin2, { method: 'POST', body: { status: 'suspended', reason: why } })).code).toBe('OWNER_PROTECTED');
    expect((await call('staff', `/${id.support}/status`, tok.admin2, { method: 'POST', body: { status: 'suspended', reason: why } })).status).toBe(200);
    expect([401, 403]).toContain((await call('staff', '', tok.support)).status);
    expect((await call('staff', `/${id.support}/status`, tok.admin2, { method: 'POST', body: { status: 'active', reason: why } })).code).toBe('OWNER_AUTHORITY_REQUIRED');
    expect((await call('staff', `/${id.support}/status`, tok.owner, { method: 'POST', body: { status: 'active', reason: why } })).status).toBe(200);
    expect((await call('staff', `/${id.admin2}/status`, tok.support, { method: 'POST', body: { status: 'suspended', reason: why } })).status).toBe(403);
    expect((await call('staff', `/${id.admin2}/sessions/revoke`, tok.admin2, { method: 'POST', body: { reason: why } })).code).toBe('SELF_CHANGE_FORBIDDEN');
  });

  it('the owner is always an active administrator, so the last-administrator guard cannot be reached by demoting others; concurrent identical changes serialize (one wins)', async () => {
    await resetAdmin2();
    const results = await Promise.all([
      call('staff', `/${id.admin2}/role`, tok.owner, { method: 'POST', body: { role: 'support', reason: why } }),
      call('staff', `/${id.admin2}/role`, tok.owner, { method: 'POST', body: { role: 'support', reason: why } }),
    ]);
    expect(results.map((x) => x.status).sort()).toEqual([200, 409]);
    expect(results.find((x) => x.status === 409)?.code).toBe('ROLE_UNCHANGED');
    expect((await client.query("select count(*)::int n from audit_log where action='platform.staff_role_changed' and entity_id=$1", [id.admin2])).rows[0].n).toBe(1);
    // admin2 was just demoted to support: a former administrator holds no administrative authority on the very next request
    expect((await call('staff', `/${id.owner}/status`, tok.admin2, { method: 'POST', body: { status: 'suspended', reason: why } })).status).toBe(403);
  });

  it('grants: owner-only, deny by default, immediate effect, never deleted, one active per permission, revocation recorded once', async () => {
    await resetAdmin2();
    expect((await resolvePlatformPermissions(buildDb(client) as never, id.billing as string)).size).toBe(0);
    expect((await call('staff', `/${id.billing}/grants`, tok.owner, { method: 'POST', body: { permission: 'platform:everything', reason: why } })).status).toBe(400);
    expect((await call('staff', `/${id.plain}/grants`, tok.owner, { method: 'POST', body: { permission: 'platform:moderation', reason: why } })).code).toBe('STAFF_NOT_ACTIVE');
    const g = await call('staff', `/${id.billing}/grants`, tok.owner, { method: 'POST', body: { permission: 'platform:moderation', reason: why } });
    expect(g.status).toBe(200);
    expect((await call('staff', `/${id.billing}/grants`, tok.owner, { method: 'POST', body: { permission: 'platform:moderation', reason: why } })).code).toBe('GRANT_EXISTS');
    expect([...(await resolvePlatformPermissions(buildDb(client) as never, id.billing as string))]).toEqual(['platform:moderation']);
    await expect(client.query('delete from platform_staff_grants where user_id=$1', [id.billing])).rejects.toThrow(/PLATFORM_STAFF_GRANTS_IMMUTABLE/);
    await expect(client.query("update platform_staff_grants set permission='platform:security' where user_id=$1", [id.billing])).rejects.toThrow(/PLATFORM_STAFF_GRANTS_IMMUTABLE/);
    expect((await call('staff', `/grants/${g.json.data?.grantId}/revoke`, tok.admin2, { method: 'POST', body: { reason: why } })).code).toBe('OWNER_AUTHORITY_REQUIRED');
    expect((await call('staff', `/grants/${g.json.data?.grantId}/revoke`, tok.owner, { method: 'POST', body: { reason: why } })).status).toBe(200);
    expect((await resolvePlatformPermissions(buildDb(client) as never, id.billing as string)).size).toBe(0);
    expect((await call('staff', `/grants/${g.json.data?.grantId}/revoke`, tok.owner, { method: 'POST', body: { reason: why } })).code).toBe('GRANT_REVOKED');
  });

  it('role expiry: an expired grant confers nothing, is closed (never deleted) when the owner renews it, and past expiries are refused', async () => {
    await resetAdmin2();
    const past = new Date(Date.now() + 60_000).toISOString();
    expect((await call('staff', `/${id.support}/grants`, tok.owner, { method: 'POST', body: { permission: 'platform:audit_read', reason: why, expiresAt: new Date(Date.now() - 60_000).toISOString() } })).status).toBe(400);
    // A grant whose expiry has passed (inserted directly: the route never creates one) is not part of the effective permissions.
    const expired = (await client.query(
      "insert into platform_staff_grants(user_id, permission, reason, granted_by_user_id, expires_at, created_at) values ($1,'platform:audit_read',$2,$3, now() - interval '1 minute', now() - interval '2 days') returning id",
      [id.support, why, id.owner])).rows[0].id as string;
    expect((await resolvePlatformPermissions(buildDb(client) as never, id.support as string)).has('platform:audit_read')).toBe(false);
    // An expired-but-unrevoked grant must not block renewal; renewal closes it and records why.
    const renewed = await call('staff', `/${id.support}/grants`, tok.owner, { method: 'POST', body: { permission: 'platform:audit_read', reason: why, expiresAt: past } });
    expect(renewed.status).toBe(200);
    expect((await resolvePlatformPermissions(buildDb(client) as never, id.support as string)).has('platform:audit_read')).toBe(true);
    const rows = (await client.query('select id, revoked_at, revoke_reason, expires_at from platform_staff_grants where user_id=$1 and permission=$2 order by created_at', [id.support, 'platform:audit_read'])).rows;
    expect(rows).toHaveLength(2);
    expect(rows[0].id).toBe(expired);
    expect(rows[0].revoke_reason).toBe('Expired grant closed on renewal');
    expect(rows[1].revoked_at).toBeNull();
    expect(new Date(rows[1].expires_at).toISOString()).toBe(past);
    // The privilege lapses by itself: moving the expiry into the past is impossible (immutable), so prove the read path with a second expired row for another permission.
    await client.query("insert into platform_staff_grants(user_id, permission, reason, granted_by_user_id, expires_at, created_at) values ($1,'platform:security',$2,$3, now() - interval '1 second', now() - interval '1 day')", [id.support, why, id.owner]);
    expect([...(await resolvePlatformPermissions(buildDb(client) as never, id.support as string))]).toEqual(['platform:audit_read']);
    // A non-owner administrator cannot renew, and the attempt changes nothing.
    expect((await call('staff', `/${id.support}/grants`, tok.admin2, { method: 'POST', body: { permission: 'platform:security', reason: why, expiresAt: past } })).code).toBe('OWNER_AUTHORITY_REQUIRED');
    expect((await client.query("select count(*)::int n from platform_staff_grants where user_id=$1 and permission='platform:security'", [id.support])).rows[0].n).toBe(1);
    // Cleanup of the grants this test made so later tests start from none.
    await client.query("update platform_staff_grants set revoked_at=now(), revoked_by_user_id=$2, revoke_reason='test cleanup done' where user_id=$1 and revoked_at is null", [id.support, id.owner]);
  });

  it('history lists the account security events for admins only', async () => {
    await resetAdmin2();
    const r = await call('staff', `/${id.support}/history`, tok.admin2);
    expect(r.status).toBe(200);
    expect((r.json.data as { entries: { action: string }[] }).entries.some((e) => e.action === 'platform.staff_status_changed')).toBe(true);
    expect((await call('staff', `/${id.support}/history`, tok.support)).status).toBe(403);
  });

  it('configuration: admin-only catalogue, nothing writable, change attempts refused and audited, unknown keys 404, secrets never listed', async () => {
    await resetAdmin2();
    const list = await call('configuration', '', tok.owner);
    expect(list.status).toBe(200);
    const d = list.json.data as { runtimeWriteAllowList: string[]; controls: { key: string; runtimeWritable: boolean; class: string }[] };
    expect(d.runtimeWriteAllowList).toEqual([]);
    expect(d.controls.every((x) => !x.runtimeWritable)).toBe(true);
    expect(JSON.stringify(d)).not.toMatch(/SECRET|PASSWORD|CREDENTIAL|SIGNING_KEY/i);
    expect((await call('configuration', '', tok.support)).status).toBe(403);
    const r = await call('configuration', '/TENTASHIP_BADGES_ENABLED', tok.owner, { method: 'PUT', body: { enabled: true, reason: why } });
    expect(r.code).toBe('CONFIG_NOT_RUNTIME_WRITABLE');
    expect((await client.query(`select metadata from audit_log where action='platform.config_change_refused' and actor_user_id=$1`, [id.owner])).rows[0].metadata).toMatchObject({ key: 'TENTASHIP_BADGES_ENABLED', requested: true });
    expect((await call('configuration', '/NOT_A_REAL_ENABLED', tok.owner, { method: 'PUT', body: { enabled: true, reason: why } })).code).toBe('CONFIG_KEY_UNKNOWN');
    expect((await call('configuration', '/TENTASHIP_BADGES_ENABLED', tok.support, { method: 'PUT', body: { enabled: true, reason: why } })).status).toBe(403);
  });
});
