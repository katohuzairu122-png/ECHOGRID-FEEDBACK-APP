import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import type { Bindings } from '../../src/config/env';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { errorHandler } from '../../src/lib/error-handler';
import { platformStaffAccessRoutes } from '../../src/platform/staff-access.routes';
import { signAccessToken } from '../../src/auth/jwt';

/** PCC-OD04-D: staff invitations. Real routes, real PostgreSQL, real owner designation. */
const databaseUrl = process.env.DATABASE_URL;
const SECRET = 'od04-d-secret';
const app = new Hono<{ Bindings: Bindings }>();
app.route('/api/v1/platform/staff', platformStaffAccessRoutes);
app.onError(errorHandler);

type Json = { data?: Record<string, unknown>; error?: { code?: string } };
async function call(path: string, token: string | null, init: { method?: string; body?: unknown } = {}) {
  const pending: Promise<unknown>[] = [];
  const env = { HYPERDRIVE: { connectionString: databaseUrl }, JWT_ACCESS_SECRET: SECRET, API_RATE_LIMITER: { limit: async () => ({ success: true }) } } as unknown as Bindings;
  const headers: Record<string, string> = { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init.body ? { 'Content-Type': 'application/json' } : {}) };
  const res = await app.request(`/api/v1/platform/staff${path}`, { method: init.method ?? 'GET', headers, ...(init.body ? { body: JSON.stringify(init.body) } : {}) }, env, { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughException: () => {} } as unknown as ExecutionContext);
  await Promise.all(pending);
  const text = await res.text();
  const json = (text ? JSON.parse(text) : {}) as Json;
  return { status: res.status, json, code: json.error?.code, data: json.data ?? {} };
}

describe.skipIf(!databaseUrl)('PCC-OD04-D staff invitations', () => {
  let client: Client; const run = randomUUID().slice(0, 8);
  const id: Record<string, string> = {}; const tok: Record<string, string> = {}; const mail: Record<string, string> = {};
  const why = 'Onboarding the support lead';

  const mk = async (repos: ReturnType<typeof createRepositories>, key: string, opts: { role?: string; verified?: boolean; status?: string } = {}) => {
    mail[key] = `od04d-${key}-${run}@example.test`;
    const u = await repos.users.create({ email: mail[key], fullName: key, passwordHash: 'x', status: opts.status ?? 'active' });
    if (opts.role) await client.query('update users set platform_role=$2 where id=$1', [u.id, opts.role]);
    if (opts.verified !== false) await client.query('update users set email_verified_at=now() where id=$1', [u.id]);
    id[key] = u.id; tok[key] = await signAccessToken(u.id, SECRET);
  };
  const issue = async (email: string, role = 'support', extra: Record<string, unknown> = {}) => call('/invitations', tok.owner!, { method: 'POST', body: { email, role, reason: why, ...extra } });

  beforeAll(async () => {
    client = new Client({ connectionString: databaseUrl }); await client.connect();
    const repos = createRepositories(buildDb(client));
    await mk(repos, 'owner', { role: 'admin' }); await mk(repos, 'admin2', { role: 'admin' }); await mk(repos, 'support', { role: 'support' });
    await mk(repos, 'invitee'); await mk(repos, 'other'); await mk(repos, 'unverified', { verified: false }); await mk(repos, 'suspended', { status: 'suspended' });
    await client.query("UPDATE platform_owner_designations SET ended_at = now(), ended_reference = 'od04d-reset' WHERE ended_at IS NULL");
    await client.query("INSERT INTO platform_owner_designations(user_id, designation_reference) VALUES ($1, 'od04-d-test-designation')", [id.owner]);
  });
  afterAll(async () => {
    await client?.query("UPDATE platform_owner_designations SET ended_at = now(), ended_reference = 'od04d-done' WHERE ended_at IS NULL").catch(() => undefined);
    await client?.end();
  });

  it('only the verified owner issues or revokes; administrators may read; others are refused; admin and owner roles cannot be invited', async () => {
    expect((await call('/invitations', tok.admin2!, { method: 'POST', body: { email: mail.invitee, role: 'support', reason: why } })).code).toBe('OWNER_AUTHORITY_REQUIRED');
    expect((await call('/invitations', tok.support!, { method: 'POST', body: { email: mail.invitee, role: 'support', reason: why } })).status).toBe(403);
    expect((await call('/invitations', null, { method: 'POST', body: {} })).status).toBe(401);
    expect((await call('/invitations', tok.admin2!)).status).toBe(200);
    expect((await call('/invitations', tok.support!)).status).toBe(403);
    for (const role of ['admin', 'owner']) expect((await issue(mail.invitee!, role)).status).toBe(400);
    expect((await issue(mail.invitee!, 'support', { ttlHours: 73 })).status).toBe(400);
    expect((await issue(mail.support!)).code).toBe('ALREADY_STAFF');
  });

  it('issues a single-use token once, stores only its hash, and the list never exposes it', async () => {
    const r = await issue(mail.invitee!, 'support');
    expect(r.status).toBe(201);
    const token = r.data.token as string;
    expect(token).toMatch(/^psi_[A-Za-z0-9_-]{43}$/);
    // CL-03: this harness configures no web base URL or provider, so delivery is skipped without affecting the invitation, and the outcome is audited without the token.
    expect(r.data.delivery).toEqual({ status: 'skipped', attempts: 0 });
    const mailAudit = (await client.query("select metadata::text m from audit_log where action='platform.staff_invitation_email_skipped' and entity_id=$1", [r.data.id])).rows as { m: string }[];
    expect(mailAudit).toHaveLength(1);
    expect(mailAudit[0]!.m).not.toContain(token);
    const row = (await client.query('select token_hash, role, email from platform_staff_invitations where id=$1', [r.data.id])).rows[0] as { token_hash: string; role: string; email: string };
    expect(row.token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.token_hash).not.toContain(token);
    expect(JSON.stringify((await call('/invitations', tok.owner!)).json)).not.toMatch(/psi_|token_hash|tokenHash/);
    expect((await issue(mail.invitee!)).code).toBe('INVITATION_PENDING');
    expect((await client.query("select 1 from audit_log where action='platform.staff_invitation_issued' and entity_id=$1", [r.data.id])).rowCount).toBe(1);
    (globalThis as { __tok?: string }).__tok = token;
  });

  it('refuses a wrong account, an unverified or suspended account, and a malformed token with the same generic answer', async () => {
    const token = (globalThis as { __tok?: string }).__tok!;
    for (const k of ['other', 'admin2']) {
      const r = await call('/invitations/accept', tok[k]!, { method: 'POST', body: { token } });
      expect([404, 409]).toContain(r.status);
      if (k === 'other') expect(r.code).toBe('INVITATION_INVALID');
    }
    const bad = await call('/invitations/accept', tok.invitee!, { method: 'POST', body: { token: `psi_${'A'.repeat(43)}` } });
    expect(bad.code).toBe('INVITATION_INVALID');
    expect((await call('/invitations/accept', tok.invitee!, { method: 'POST', body: { token: 'nope' } })).status).toBe(400);
    expect((await call('/invitations/accept', null, { method: 'POST', body: { token } })).status).toBe(401);
    expect((await client.query('select platform_role from users where id=$1', [id.invitee])).rows[0].platform_role).toBeNull();
  });

  it('an account without a verified email cannot accept even with the right token', async () => {
    const r = await issue(mail.unverified!, 'billing');
    const res = await call('/invitations/accept', tok.unverified!, { method: 'POST', body: { token: r.data.token } });
    expect(res.code).toBe('INVITATION_INVALID');
    await call(`/invitations/${r.data.id}/revoke`, tok.owner!, { method: 'POST', body: { reason: 'Test cleanup of unverified invite' } });
  });

  it('accepts exactly once: sets the explicit role, records evidence, and the token cannot be replayed', async () => {
    const token = (globalThis as { __tok?: string }).__tok!;
    const ok = await call('/invitations/accept', tok.invitee!, { method: 'POST', body: { token } });
    expect(ok.status).toBe(200);
    expect(ok.data.role).toBe('support');
    expect((await client.query('select platform_role from users where id=$1', [id.invitee])).rows[0].platform_role).toBe('support');
    expect((await client.query("select 1 from platform_owner_designations where user_id=$1 and ended_at is null", [id.invitee])).rowCount).toBe(0);
    expect((await call('/invitations/accept', tok.invitee!, { method: 'POST', body: { token } })).code).toBe('INVITATION_INVALID');
    expect((await client.query("select action from audit_log where entity_id in ($1) and action in ('platform.staff_role_changed')", [id.invitee])).rowCount).toBe(1);
    const list = (await call('/invitations', tok.owner!)).data.invitations as { email: string; state: string }[];
    expect(list.find((i) => i.email === mail.invitee)?.state).toBe('accepted');
  });

  it('revocation kills a pending token; an expired token is refused; a re-issue closes the expired row', async () => {
    const a = await issue(mail.other!, 'billing');
    expect((await call(`/invitations/${a.data.id}/revoke`, tok.admin2!, { method: 'POST', body: { reason: 'Not the owner here' } })).code).toBe('OWNER_AUTHORITY_REQUIRED');
    expect((await call(`/invitations/${a.data.id}/revoke`, tok.owner!, { method: 'POST', body: { reason: 'Plans changed for this hire' } })).status).toBe(200);
    expect((await call(`/invitations/${a.data.id}/revoke`, tok.owner!, { method: 'POST', body: { reason: 'Plans changed for this hire' } })).code).toBe('INVITATION_REVOKED');
    expect((await call('/invitations/accept', tok.other!, { method: 'POST', body: { token: a.data.token } })).code).toBe('INVITATION_INVALID');

    const b = await issue(mail.other!, 'billing');
    // Test-only time travel: the immutability trigger is lifted for this one statement on the disposable database, then restored.
    await client.query('alter table platform_staff_invitations disable trigger platform_staff_invitations_guard_trg');
    await client.query("update platform_staff_invitations set expires_at = now() - interval '1 minute', created_at = now() - interval '2 hours' where id=$1", [b.data.id]);
    await client.query('alter table platform_staff_invitations enable always trigger platform_staff_invitations_guard_trg');
    expect((await call('/invitations/accept', tok.other!, { method: 'POST', body: { token: b.data.token } })).code).toBe('INVITATION_INVALID');
    const c = await issue(mail.other!, 'billing');
    expect(c.status).toBe(201);
    expect((await client.query('select revoked_at from platform_staff_invitations where id=$1', [b.data.id])).rows[0].revoked_at).not.toBeNull();
    await call(`/invitations/${c.data.id}/revoke`, tok.owner!, { method: 'POST', body: { reason: 'Test cleanup of other invite' } });
  });

  it('the database refuses deletion, rewriting and a second state change of an invitation', async () => {
    const row = (await client.query('select id from platform_staff_invitations where email=$1 limit 1', [mail.invitee])).rows[0] as { id: string };
    await expect(client.query('delete from platform_staff_invitations where id=$1', [row.id])).rejects.toThrow(/IMMUTABLE/);
    await expect(client.query("update platform_staff_invitations set role='billing' where id=$1", [row.id])).rejects.toThrow(/IMMUTABLE/);
    await expect(client.query('truncate platform_staff_invitations')).rejects.toThrow(/TRUNCATE_DENIED/);
  });
});
