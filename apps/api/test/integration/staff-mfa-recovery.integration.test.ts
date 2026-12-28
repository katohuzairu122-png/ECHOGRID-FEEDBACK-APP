import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import type { Bindings } from '../../src/config/env';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { errorHandler } from '../../src/lib/error-handler';
import { auditTrail } from '../../src/middleware/audit';
import { cashierScopeGuard } from '../../src/middleware/cashier-scope';
import { signAccessToken, signCashierAccessToken } from '../../src/auth/jwt';
import { staffMfaRoutes } from '../../src/staff-mfa/staff-mfa.routes';
import { platformStaffMfaRecoveryRoutes } from '../../src/platform/staff-mfa-recovery.routes';
import { base32Decode, totpCode, totpStep } from '../../src/staff-mfa/totp';
import { pbkdf2Hash, pbkdf2Verify } from '../../src/auth/password';
import { StaffMfaRecoveryService } from '../../src/staff-mfa/staff-mfa-recovery.service';
import { StaffMfaService } from '../../src/staff-mfa/staff-mfa.service';
import { BusinessService } from '../../src/businesses/business.service';
import { appDbOf } from '../helpers/runtime-db';

/**
 * D12-PRODUCTION-READINESS-R01: authenticator recovery through the REAL routes, middleware and PostgreSQL. Proves: no password-only reset, no single-party reset, no self approval,
 * independent approver with their own second factor, mailbox proof, cooling-off, expiry, one open request, atomic reset (secret replaced, sessions and proofs revoked), audit rows,
 * the break-glass runbook for a sole administrator, and that tokens/secrets never appear in responses or audit metadata.
 */
const databaseUrl = process.env.DATABASE_URL;
if (databaseUrl && !['localhost', '127.0.0.1'].includes(new URL(databaseUrl).hostname)) throw new Error('These tests need a loopback PostgreSQL database.');

const SECRET = 'mfa-recovery-access-secret';
const KEY = 'mfa-recovery-test-encryption-key-0001';
const PW = 'a-recovery-password-1';
const run = randomUUID();
const allow = { limit: async () => ({ success: true }) };
const hasher = {
  newUniqueId: () => ({}),
  get: () => ({ fetch: async (_u: string, init: { body: string }) => {
    const b = JSON.parse(init.body) as { action: string; input: string; storedHash?: string };
    return Response.json({ result: b.action === 'hash' ? await pbkdf2Hash(b.input, 1000) : await pbkdf2Verify(b.input, b.storedHash ?? '') });
  } }),
};

const app = new Hono<{ Bindings: Bindings }>();
app.use('/api/v1/*', auditTrail, cashierScopeGuard);
app.route('/api/v1/staff-mfa', staffMfaRoutes);
app.route('/api/v1/platform/staff-mfa-recovery', platformStaffMfaRecoveryRoutes);
app.onError(errorHandler);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Envelope = { data?: any; error?: { code: string } };
async function http(method: string, path: string, call: { token?: string; body?: unknown } = {}): Promise<{ status: number; raw: string } & Envelope> {
  const pending: Promise<unknown>[] = [];
  const headers = new Headers();
  if (call.token) headers.set('Authorization', `Bearer ${call.token}`);
  if (call.body !== undefined) headers.set('Content-Type', 'application/json');
  const env = { HYPERDRIVE: { connectionString: databaseUrl }, JWT_ACCESS_SECRET: SECRET, JWT_REFRESH_SECRET: 'r', PASSWORD_HASHER: hasher, AUTH_RATE_LIMITER: allow, API_RATE_LIMITER: allow, PUBLIC_RATE_LIMITER: allow, LOOKUP_RATE_LIMITER: allow, ENVIRONMENT: 'development', MFA_ENCRYPTION_KEY: KEY } as unknown as Bindings;
  const response = await app.request(`/api/v1${path}`, { method, headers, ...(call.body === undefined ? {} : { body: JSON.stringify(call.body) }) }, env, { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => undefined } as never);
  await Promise.all(pending);
  const raw = await response.text();
  let parsed: Envelope = {};
  try { parsed = raw ? (JSON.parse(raw) as Envelope) : {}; } catch { /* plain */ }
  return { status: response.status, raw, ...parsed };
}

describe.skipIf(!databaseUrl)('staff authenticator recovery (real HTTP, real PostgreSQL)', () => {
  let client: Client; let repos: ReturnType<typeof createRepositories>;
  const q = async (text: string, values: unknown[] = []) => (await client.query(text, values)).rows;
  const svc = () => new StaffMfaRecoveryService(appDbOf(buildDb(client)), KEY);
  const secrets = new Map<string, Uint8Array>();
  const code = async (userId: string, offset = 0) => totpCode(secrets.get(userId)!, totpStep(Date.now()) + offset);
  let tokenCounter = 0;
  const mk = async (label: string, platformRole: 'admin' | null = null) => {
    const user = await repos.users.create({ email: `rec-${label}-${run}@example.test`, fullName: `Recovery ${label}`, passwordHash: await pbkdf2Hash(PW, 1000), status: 'active', ...(platformRole ? { platformRole } : {}) } as never);
    return { id: user.id, token: await signAccessToken(user.id, SECRET) };
  };
  /** Enrols and activates a factor through the real routes; the secret stays in this test only. */
  const enrol = async (u: { id: string; token: string }) => {
    const e = await http('POST', '/staff-mfa/totp/enrol', { token: u.token, body: { password: PW } });
    expect(e.status).toBe(200);
    secrets.set(u.id, base32Decode(e.data.secret));
    await tick();
    expect((await http('POST', '/staff-mfa/totp/activate', { token: u.token, body: { code: await code(u.id) } })).status).toBe(200);
  };
  /** Each code is single-use per 30 s step: move the factor's replay marker back so successive checks in one test can use a fresh step. */
  const tick = async () => { await q(`UPDATE staff_totp_factors SET last_used_step = 0`); };
  const openRequest = async (userId: string) => (await q(`SELECT * FROM staff_mfa_recovery_requests WHERE user_id=$1 ORDER BY created_at DESC LIMIT 1`, [userId]))[0];
  const audits = async (userId: string) => (await q(`SELECT action, metadata::text AS m FROM audit_log WHERE entity_type='staff_mfa_recovery' AND actor_user_id=$1 ORDER BY created_at`, [userId]));
  const startRequest = async (u: { id: string; token: string }) => {
    const r = await svc().request(u.id, {});
    tokenCounter += 1;
    return r;
  };

  beforeAll(async () => { client = new Client({ connectionString: databaseUrl }); await client.connect(); repos = createRepositories(buildDb(client)); });
  afterAll(async () => { await client?.end(); });

  it('needs an active authenticator, the password, and never returns the mailbox token', async () => {
    const u = await mk('norfactor');
    expect((await http('POST', '/staff-mfa/recovery/request', { token: u.token, body: { password: PW } })).error?.code).toBe('MFA_RECOVERY_NOT_NEEDED');
    await enrol(u);
    expect((await http('POST', '/staff-mfa/recovery/request', { token: u.token, body: { password: 'wrong-password-9' } })).status).toBe(401);
    expect((await http('POST', '/staff-mfa/recovery/request', { body: { password: PW } })).status).toBe(401);
    const ok = await http('POST', '/staff-mfa/recovery/request', { token: u.token, body: { password: PW } });
    expect(ok.status).toBe(200);
    const row = await openRequest(u.id);
    expect(row.status).toBe('pending_email');
    expect(ok.raw).not.toContain(row.email_token_hash);
    expect(JSON.stringify(ok.data)).not.toMatch(/token/i);
    expect(row.email_token_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(new Date(row.not_before).getTime() - Date.now()).toBeGreaterThan(23 * 3_600_000);
    expect((await http('POST', '/staff-mfa/recovery/request', { token: u.token, body: { password: PW } })).error?.code).toBe('MFA_RECOVERY_ALREADY_OPEN');
    expect((await audits(u.id)).map((a) => a.action)).toEqual(['staff_mfa.recovery_requested']);
  });

  it('refuses a cashier token and an unauthenticated caller on every recovery route', async () => {
    const u = await mk('cash');
    const cashier = await signCashierAccessToken(u.id, SECRET, { sessionId: randomUUID(), businessId: randomUUID() });
    for (const [m, p, body] of [['GET', '/staff-mfa/recovery', undefined], ['POST', '/staff-mfa/recovery/request', { password: PW }], ['POST', '/staff-mfa/recovery/confirm-email', { token: 'a'.repeat(64) }], ['POST', '/staff-mfa/recovery/cancel', {}], ['POST', '/staff-mfa/recovery/complete', { password: PW }]] as const) {
      expect([401, 403]).toContain((await http(m, p, { ...(body ? { body } : {}) })).status);
      expect([401, 403]).toContain((await http(m, p, { token: cashier, ...(body ? { body } : {}) })).status);
    }
    expect((await http('GET', '/platform/staff-mfa-recovery', { token: cashier })).status).toBeGreaterThanOrEqual(401);
  });

  it('full path: mailbox proof, independent approver with their own authenticator, cooling-off, atomic reset', async () => {
    const owner = await mk('owner'); const admin = await mk('admin1', 'admin'); const plain = await mk('plain');
    await enrol(owner); await enrol(admin); await enrol(plain);
    const { token } = await startRequest(owner);
    const rid = (await openRequest(owner.id)).id as string;
    // Live session and an unspent proof that the reset must kill.
    await q(`INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 day')`, [owner.id, randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '')]);
    const biz = await new BusinessService(appDbOf(buildDb(client))).createBusiness({ name: `Rec ${run.slice(0, 8)}` } as never, owner.id);
    await q(`INSERT INTO staff_mfa_action_proofs (user_id, business_id, action, digest, expires_at) VALUES ($1,$2,'x',$3, now() + interval '2 minutes')`, [owner.id, biz.businessId, 'a'.repeat(64)]);
    expect((await q(`SELECT count(*)::int AS n FROM staff_mfa_action_proofs WHERE user_id=$1 AND consumed_at IS NULL`, [owner.id]))[0].n).toBe(1);

    // Not approvable before the mailbox is proven, and nobody can complete early.
    await tick();
    expect((await http('POST', `/platform/staff-mfa-recovery/${rid}/approve`, { token: admin.token, body: { reference: 'CHANGE-REF-0001', code: await code(admin.id) } })).error?.code).toBe('MFA_RECOVERY_NOT_FOUND');
    expect((await http('POST', '/staff-mfa/recovery/complete', { token: owner.token, body: { password: PW } })).error?.code).toBe('MFA_RECOVERY_NOT_APPROVED');
    expect((await http('POST', '/staff-mfa/recovery/confirm-email', { token: owner.token, body: { token: 'b'.repeat(64) } })).error?.code).toBe('MFA_RECOVERY_TOKEN_INVALID');
    expect((await http('POST', '/staff-mfa/recovery/confirm-email', { token: plain.token, body: { token } })).status).toBe(400); // someone else's token is useless
    expect((await http('POST', '/staff-mfa/recovery/confirm-email', { token: owner.token, body: { token } })).status).toBe(200);
    expect((await http('POST', '/staff-mfa/recovery/confirm-email', { token: owner.token, body: { token } })).status).toBe(400); // single use

    // Authority boundaries on approval: not a platform admin, wrong code, own request.
    await tick();
    expect((await http('POST', `/platform/staff-mfa-recovery/${rid}/approve`, { token: plain.token, body: { reference: 'CHANGE-REF-0001', code: await code(plain.id) } })).status).toBe(403);
    expect((await http('POST', `/platform/staff-mfa-recovery/${rid}/approve`, { token: owner.token, body: { reference: 'CHANGE-REF-0001', code: await code(owner.id) } })).status).toBe(403); // owner has no platform role
    expect((await http('POST', `/platform/staff-mfa-recovery/${rid}/approve`, { token: admin.token, body: { reference: 'CHANGE-REF-0001', code: '000000' } })).status).toBe(401);
    expect((await http('POST', `/platform/staff-mfa-recovery/${rid}/approve`, { token: admin.token, body: { reference: 'short', code: await code(admin.id) } })).status).toBe(400);
    const listed = await http('GET', '/platform/staff-mfa-recovery', { token: admin.token });
    expect(listed.status).toBe(200); expect(listed.raw).not.toMatch(/token_hash|emailTokenHash/);
    expect(listed.data.requests.some((r: { id: string }) => r.id === rid)).toBe(true);
    await tick();
    expect((await http('POST', `/platform/staff-mfa-recovery/${rid}/approve`, { token: admin.token, body: { reference: 'CHANGE-REF-0001', code: await code(admin.id) } })).status).toBe(200);
    expect((await openRequest(owner.id)).approver_kind).toBe('platform_admin');

    // Cooling-off: approved but not yet completable. The password is required again.
    expect((await http('POST', '/staff-mfa/recovery/complete', { token: owner.token, body: { password: PW } })).error?.code).toBe('MFA_RECOVERY_COOLING_OFF');
    await q(`UPDATE staff_mfa_recovery_requests SET not_before = now() - interval '1 minute' WHERE id=$1`, [rid]);
    expect((await http('POST', '/staff-mfa/recovery/complete', { token: owner.token, body: { password: 'wrong-password-9' } })).status).toBe(401);
    const oldCode = await code(owner.id, 1);
    const done = await http('POST', '/staff-mfa/recovery/complete', { token: owner.token, body: { password: PW } });
    expect(done.status).toBe(200);
    expect(done.data.signedOutSessions).toBeGreaterThanOrEqual(1);

    // Atomic effects.
    const [factor] = await q(`SELECT status FROM staff_totp_factors WHERE user_id=$1`, [owner.id]);
    expect(factor.status).toBe('pending');
    expect((await q(`SELECT count(*)::int AS n FROM refresh_tokens WHERE user_id=$1 AND revoked_at IS NULL`, [owner.id]))[0].n).toBe(0);
    expect((await q(`SELECT count(*)::int AS n FROM staff_mfa_action_proofs WHERE user_id=$1 AND consumed_at IS NULL`, [owner.id]))[0].n).toBe(0);
    expect((await openRequest(owner.id)).status).toBe('completed');
    // The lost device can neither activate the reset factor nor issue a proof; a second completion is refused.
    expect((await http('POST', '/staff-mfa/totp/activate', { token: owner.token, body: { code: await code(owner.id) } })).status).toBe(401);
    expect((await http('POST', '/staff-mfa/totp/activate', { token: owner.token, body: { code: oldCode } })).status).toBe(401);
    expect((await http('POST', '/staff-mfa/recovery/complete', { token: owner.token, body: { password: PW } })).error?.code).toBe('MFA_RECOVERY_NOT_FOUND');
    // Re-enrolment works and gives a working factor again.
    await enrol(owner);
    expect((await http('GET', '/staff-mfa/status', { token: owner.token })).data.enrolled).toBe(true);

    // Audit trail: every step, attributed, no secret material.
    const ownerAudit = await audits(owner.id); const adminAudit = await audits(admin.id);
    expect(ownerAudit.map((a) => a.action)).toEqual(['staff_mfa.recovery_requested', 'staff_mfa.recovery_email_verified', 'staff_mfa.recovery_completed']);
    expect(adminAudit.map((a) => a.action)).toEqual(['staff_mfa.recovery_approved']);
    for (const a of [...ownerAudit, ...adminAudit]) expect(a.m ?? '').not.toMatch(new RegExp(`${token}|[a-f0-9]{64}`));
  });

  it('an administrator can never approve their own recovery, and the database refuses it too', async () => {
    const solo = await mk('solo', 'admin'); const other = await mk('other', 'admin');
    await enrol(solo); await enrol(other);
    const { token } = await startRequest(solo);
    await svc().confirmEmail(solo.id, token, {});
    const rid = (await openRequest(solo.id)).id as string;
    await tick();
    const self = await http('POST', `/platform/staff-mfa-recovery/${rid}/approve`, { token: solo.token, body: { reference: 'SELF-APPROVAL-1', code: await code(solo.id) } });
    expect(self.status).toBe(403); expect(self.error?.code).toBe('MFA_RECOVERY_SELF_APPROVAL');
    expect((await http('GET', '/platform/staff-mfa-recovery', { token: solo.token })).data.requests.some((r: { id: string }) => r.id === rid)).toBe(false);
    await expect(client.query(`UPDATE staff_mfa_recovery_requests SET status='approved', approver_kind='platform_admin', approver_user_id=$1, approval_reference='SELF-APPROVAL-1', approved_at=now() WHERE id=$2`, [solo.id, rid])).rejects.toThrow(/staff_mfa_recovery_approver_check/);
    await expect(client.query(`UPDATE staff_mfa_recovery_requests SET status='approved', approver_kind='migrator_runbook', approval_reference='SHORT' , approved_at=now() WHERE id=$1`, [rid])).rejects.toThrow(/approver_check/);
    // No factor-less shortcut: the other administrator rejecting ends it; the request cannot be completed.
    await tick();
    expect((await http('POST', `/platform/staff-mfa-recovery/${rid}/reject`, { token: other.token, body: { reference: 'REJECT-REF-0001' } })).status).toBe(200);
    expect((await http('POST', '/staff-mfa/recovery/complete', { token: solo.token, body: { password: PW } })).error?.code).toBe('MFA_RECOVERY_NOT_FOUND');
  });

  it('a sole administrator recovers only through the migrator break-glass runbook, with every other proof still required', async () => {
    const sole = await mk('sole', 'admin'); await enrol(sole);
    const { token } = await startRequest(sole);
    const rid = (await openRequest(sole.id)).id as string;
    const runbook = (reference: string) => client.query(`UPDATE staff_mfa_recovery_requests SET status='approved', approver_kind='migrator_runbook', approval_reference=$2, approved_at=now() WHERE id=$1 AND status='pending_approval' AND email_verified_at IS NOT NULL`, [rid, reference]);
    expect((await runbook('RUNBOOK-REF-0001')).rowCount).toBe(0); // the mailbox was not proven yet: the runbook cannot skip it
    await expect(client.query(`UPDATE staff_mfa_recovery_requests SET status='approved', approver_kind='migrator_runbook', approval_reference='RUNBOOK-REF-0001', approved_at=now() WHERE id=$1`, [rid])).rejects.toThrow(/approved_needs_email_check/);
    await svc().confirmEmail(sole.id, token, {});
    expect((await runbook('RUNBOOK-REF-0001')).rowCount).toBe(1);
    expect((await http('POST', '/staff-mfa/recovery/complete', { token: sole.token, body: { password: PW } })).error?.code).toBe('MFA_RECOVERY_COOLING_OFF');
    await q(`UPDATE staff_mfa_recovery_requests SET not_before = now() - interval '1 minute' WHERE id=$1`, [rid]);
    expect((await http('POST', '/staff-mfa/recovery/complete', { token: sole.token, body: { password: PW } })).status).toBe(200);
    expect((await audits(sole.id)).map((a) => a.action)).toContain('staff_mfa.recovery_completed');
  });

  it('lapses after the request window, can be cancelled by the owner, and only one completion can win a race', async () => {
    const a = await mk('expire'); await enrol(a);
    const first = await startRequest(a);
    await q(`UPDATE staff_mfa_recovery_requests SET expires_at = now() - interval '1 minute' WHERE user_id=$1`, [a.id]);
    expect((await http('POST', '/staff-mfa/recovery/confirm-email', { token: a.token, body: { token: first.token } })).status).toBe(400);
    expect((await http('GET', '/staff-mfa/recovery', { token: a.token })).data.request.status).toBe('expired');
    const second = await http('POST', '/staff-mfa/recovery/request', { token: a.token, body: { password: PW } }); // a fresh one is allowed after expiry
    expect(second.status).toBe(200);
    expect((await http('POST', '/staff-mfa/recovery/cancel', { token: a.token })).status).toBe(200);
    expect((await http('POST', '/staff-mfa/recovery/cancel', { token: a.token })).status).toBe(404);

    const b = await mk('race'); const adm = await mk('raceadm', 'admin'); await enrol(b); await enrol(adm);
    const { token } = await startRequest(b);
    await svc().confirmEmail(b.id, token, {});
    const rid = (await openRequest(b.id)).id as string;
    await tick();
    expect((await http('POST', `/platform/staff-mfa-recovery/${rid}/approve`, { token: adm.token, body: { reference: 'RACE-REF-0001', code: await code(adm.id) } })).status).toBe(200);
    await q(`UPDATE staff_mfa_recovery_requests SET not_before = now() - interval '1 minute' WHERE id=$1`, [rid]);
    const results = await Promise.all([1, 2, 3].map(() => http('POST', '/staff-mfa/recovery/complete', { token: b.token, body: { password: PW } })));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect((await q(`SELECT count(*)::int AS n FROM audit_log WHERE entity_type='staff_mfa_recovery' AND action='staff_mfa.recovery_completed' AND entity_id=$1`, [rid]))[0].n).toBe(1);
  });

  it('fails closed without the encryption key and never resets through an ordinary password change', async () => {
    const u = await mk('nokey'); await enrol(u);
    const { token } = await startRequest(u);
    await svc().confirmEmail(u.id, token, {});
    const noKey = new StaffMfaRecoveryService(appDbOf(buildDb(client)), undefined);
    await expect(noKey.complete(u.id, {})).rejects.toMatchObject({ code: 'MFA_UNAVAILABLE' });
    await q(`UPDATE users SET password_hash = $2 WHERE id=$1`, [u.id, await pbkdf2Hash('another-password-77', 1000)]);
    expect((await new StaffMfaService(appDbOf(buildDb(client)), KEY).status(u.id)).enrolled).toBe(true); // a password change alone leaves the factor intact
    const [factor] = await q(`SELECT status FROM staff_totp_factors WHERE user_id=$1`, [u.id]);
    expect(factor.status).toBe('active');
  });
});
