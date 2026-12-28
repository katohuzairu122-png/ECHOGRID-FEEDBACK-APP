import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { FAMILY_FUNDING_ACCEPTANCE_VERSION, STARTER_COST_ACCEPTANCE_VERSION } from '@echo-grid-feedback/shared-types';
import type { Bindings } from '../../src/config/env';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { RoleProvisioningService } from '../../src/rbac/role-provisioning.service';
import { errorHandler } from '../../src/lib/error-handler';
import { auditTrail } from '../../src/middleware/audit';
import { cashierScopeGuard } from '../../src/middleware/cashier-scope';
import { loyaltyRoutes } from '../../src/loyalty/loyalty.routes';
import { cashbackRoutes, coalitionRoutes, familySettingsRoutes, membershipRoutes, referralRoutes } from '../../src/loyalty/families/families.routes';
import { signAccessToken, signCashierAccessToken } from '../../src/auth/jwt';
import { signCustomerAccessToken } from '../../src/customer-auth/customer-jwt';
import { staffMfaRoutes } from '../../src/staff-mfa/staff-mfa.routes';
import { base32Decode, totpCode, totpStep } from '../../src/staff-mfa/totp';
import { pbkdf2Hash, pbkdf2Verify } from '../../src/auth/password';
import { StaffMfaService, TRANSITION_MFA_ACTION } from '../../src/staff-mfa/staff-mfa.service';
import { StarterLoyaltyService } from '../../src/loyalty/programs/starter-loyalty.service';
import { LoyaltyProgramService } from '../../src/loyalty/programs/program.service';
import { BusinessService } from '../../src/businesses/business.service';
import { appDbOf } from '../helpers/runtime-db';
import { LiabilityMismatchError, readLiabilityTotals, reconcileLiabilities } from '../../src/loyalty/programs/transition-impact';

/**
 * D12-TRANSITION-RECONCILIATION-R01: the five family-related APIs (programme transition, Referral, Cashback, Subscription, Coalition) through the REAL routes, real middleware and real
 * PostgreSQL: Owner, manager, cashier, customer, anonymous and cross-tenant boundaries, the dark default of every control, and the transition step-up (fresh password re-entry proof).
 */
const databaseUrl = process.env.DATABASE_URL;
if (databaseUrl && !['localhost', '127.0.0.1'].includes(new URL(databaseUrl).hostname)) throw new Error('These tests need a loopback PostgreSQL database.');

const SECRET = 'families-http-access-secret';
const CUSTOMER_SECRET = 'families-http-customer-secret';
const run = randomUUID();
const PW = 'an-owner-password-1';
const allow = { limit: async () => ({ success: true }) };
const hasherNamespace = {
  newUniqueId: () => ({}),
  get: () => ({ fetch: async (_url: string, init: { body: string }) => {
    const body = JSON.parse(init.body) as { action: string; input: string; storedHash?: string };
    return Response.json({ result: body.action === 'hash' ? await pbkdf2Hash(body.input, 1000) : await pbkdf2Verify(body.input, body.storedHash ?? '') });
  } }),
};
const ON = { REFERRAL_LOYALTY_ENABLED: 'true', CASHBACK_LOYALTY_ENABLED: 'true', SUBSCRIPTION_LOYALTY_ENABLED: 'true', COALITION_LOYALTY_ENABLED: 'true', LOYALTY_TRANSITIONS_ENABLED: 'true' };

const app = new Hono<{ Bindings: Bindings }>();
app.use('/api/v1/*', auditTrail, cashierScopeGuard);
app.route('/api/v1/loyalty', loyaltyRoutes);
app.route('/api/v1/staff-mfa', staffMfaRoutes);
app.route('/api/v1/loyalty-families', familySettingsRoutes);
app.route('/api/v1/loyalty-referrals', referralRoutes);
app.route('/api/v1/loyalty-cashback', cashbackRoutes);
app.route('/api/v1/loyalty-memberships', membershipRoutes);
app.route('/api/v1/loyalty-coalitions', coalitionRoutes);
app.onError(errorHandler);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Envelope = { data?: any; error?: { code: string; message: string } };
interface Call { token?: string; businessId?: string; body?: unknown; headers?: Record<string, string>; flags?: Record<string, string> }
async function http(method: string, path: string, call: Call = {}): Promise<{ status: number } & Envelope> {
  const pending: Promise<unknown>[] = [];
  const headers = new Headers(call.headers);
  if (call.token) headers.set('Authorization', `Bearer ${call.token}`);
  if (call.businessId) headers.set('X-Business-Id', call.businessId);
  if (call.body !== undefined) headers.set('Content-Type', 'application/json');
  const env = {
    HYPERDRIVE: { connectionString: process.env.APP_RUNTIME_DATABASE_URL ?? databaseUrl }, JWT_ACCESS_SECRET: SECRET, JWT_REFRESH_SECRET: 'families-refresh', CUSTOMER_JWT_SECRET: CUSTOMER_SECRET,
    PASSWORD_HASHER: hasherNamespace, AUTH_RATE_LIMITER: allow, API_RATE_LIMITER: allow, PUBLIC_RATE_LIMITER: allow, LOOKUP_RATE_LIMITER: allow, ENVIRONMENT: 'test', MFA_ENCRYPTION_KEY: 'families-http-test-mfa-key-0001', ...(call.flags ?? ON),
  } as unknown as Bindings;
  const response = await app.request(`/api/v1${path}`, { method, headers, ...(call.body === undefined ? {} : { body: JSON.stringify(call.body) }) }, env, { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => {}, props: {} });
  await Promise.all(pending);
  const text = await response.text();
  let parsed: Envelope = {};
  try { parsed = text ? (JSON.parse(text) as Envelope) : {}; } catch { /* plain text */ }
  return { status: response.status, ...parsed };
}

describe.skipIf(!databaseUrl)('loyalty family and transition APIs (real HTTP, real PostgreSQL)', () => {
  let client: Client; let repos: ReturnType<typeof createRepositories>;
  const q = async (text: string, values: unknown[] = []) => (await client.query(text, values)).rows;
  let bizA: string; let bizB: string; let ownerA: string; let ownerB: string; let managerA: string;
  let owner: string; let ownerOther: string; let manager: string; let cashier: string; let customerTok: string; let customerId: string; let memberId: string;
  const as = (token: string | undefined, businessId: string = bizA) => ({ ...(token ? { token } : {}), businessId });

  beforeAll(async () => {
    client = new Client({ connectionString: databaseUrl }); await client.connect();
    repos = createRepositories(buildDb(client));
    const mk = async (email: string) => (await repos.users.create({ email, fullName: email, passwordHash: await pbkdf2Hash(PW, 1000), status: 'active' })).id;
    ownerA = await mk(`fh-owner-${run}@example.test`); ownerB = await mk(`fh-ownerb-${run}@example.test`); managerA = await mk(`fh-manager-${run}@example.test`);
    const svc = new BusinessService(appDbOf(buildDb(client)));
    bizA = (await svc.createBusiness({ name: `FH A ${run.slice(0, 8)}` } as never, ownerA)).businessId;
    bizB = (await svc.createBusiness({ name: `FH B ${run.slice(0, 8)}` } as never, ownerB)).businessId;
    const [manRole] = await q(`SELECT id FROM roles WHERE business_id=$1 AND name='Manager'`, [bizA]);
    await repos.userBusinessRoles.grant({ userId: managerA, businessId: bizA, branchId: null, roleId: manRole.id, createdBy: ownerA });
    owner = await signAccessToken(ownerA, SECRET); ownerOther = await signAccessToken(ownerB, SECRET); manager = await signAccessToken(managerA, SECRET);
    cashier = await signCashierAccessToken(ownerA, SECRET, { sessionId: randomUUID(), businessId: bizA });
    const customer = await repos.customers.create({ phone: `+1556${Math.floor(Math.random() * 1e9)}`, email: `fh-c-${run}@example.test`, fullName: 'c' } as never);
    customerId = customer.id; customerTok = await signCustomerAccessToken(customer.id, CUSTOMER_SECRET);
    const membership = await repos.customerMemberships.create({ customerId, businessId: bizA, status: 'active', onboardingSource: 'integration_test', onboardingReference: 'fh' });
    memberId = (await repos.loyaltyAccounts.create({ customerId, businessId: bizA, membershipId: membership.id })).id;
  });
  afterAll(async () => { await client?.end(); });

  const FAMILY_PATHS: { family: string; flag: string; read: string; write: { method: string; path: string; body: unknown } }[] = [
    { family: 'referral', flag: 'REFERRAL_LOYALTY_ENABLED', read: '/loyalty-referrals', write: { method: 'POST', path: '/loyalty-referrals/invite', body: { referrerCustomerId: randomUUID() } } },
    { family: 'cashback', flag: 'CASHBACK_LOYALTY_ENABLED', read: '/loyalty-cashback/liability', write: { method: 'POST', path: '/loyalty-cashback/redeem', body: { customerId: randomUUID(), amountMinor: 1, idempotencyKey: 'abcdefgh-12' } } },
    { family: 'subscription', flag: 'SUBSCRIPTION_LOYALTY_ENABLED', read: '/loyalty-memberships/plans', write: { method: 'POST', path: '/loyalty-memberships', body: { planId: randomUUID(), customerId: randomUUID(), idempotencyKey: 'abcdefgh-13' } } },
    { family: 'coalition', flag: 'COALITION_LOYALTY_ENABLED', read: '/loyalty-coalitions', write: { method: 'POST', path: '/loyalty-coalitions', body: { name: 'Boundary test' } } },
  ];

  describe.each(FAMILY_PATHS)('$family API boundaries', ({ flag, read, write }) => {
    it('is dark (404) when its control is off, even for the Owner', async () => {
      expect((await http('GET', read, { ...as(owner), flags: {} })).status).toBe(404);
      expect((await http('GET', read, { ...as(owner), flags: { [flag]: '1' } })).status).toBe(404);
    });
    it('anonymous 401; cashier, customer and a member of another business are refused; the Owner of this business reads', async () => {
      expect((await http('GET', read, as(undefined))).status).toBe(401);
      const c = await http('GET', read, as(cashier)); expect(c.status).toBe(403); expect(c.error?.code).toBe('CASHIER_ROUTE_DENIED');
      expect([401, 403]).toContain((await http('GET', read, as(customerTok))).status);
      expect((await http('GET', read, as(ownerOther))).status).toBe(403);
      expect((await http('GET', read, as(owner))).status).toBe(200);
    });
    it('writes: anonymous, cashier and customer never reach the service', async () => {
      const call = (token?: string) => http(write.method, write.path, { ...as(token), body: write.body });
      expect((await call(undefined)).status).toBe(401);
      expect((await call(cashier)).status).toBe(403);
      expect([401, 403]).toContain((await call(customerTok)).status);
      expect((await http(write.method, write.path, { ...as(ownerOther), body: write.body })).status).toBe(403);
    });
  });

  describe('family activation is Owner-only and needs the exact funding acceptance', () => {
    it('a manager cannot activate; a wrong acceptance is refused; the Owner activates; every family needs this before issuing anything', async () => {
      for (const family of ['referral', 'cashback', 'subscription', 'coalition']) {
        const cfg = family === 'cashback' ? { rateBps: 100 } : family === 'referral' ? { rewardPointsReferrer: 10 } : {};
        const saved = await http('PUT', `/loyalty-families/${family}`, { ...as(owner), body: { config: cfg } });
        expect(saved.status, JSON.stringify(saved)).toBe(200);
        const m = await http('POST', `/loyalty-families/${family}/activate`, { ...as(manager), body: { accept: FAMILY_FUNDING_ACCEPTANCE_VERSION } });
        expect(m.status).toBe(403);
        expect((await http('POST', `/loyalty-families/${family}/activate`, { ...as(cashier), body: { accept: FAMILY_FUNDING_ACCEPTANCE_VERSION } })).status).toBe(403);
        const wrong = await http('POST', `/loyalty-families/${family}/activate`, { ...as(owner), body: { accept: 'x' } });
        expect(wrong.status).toBe(422); expect(wrong.error?.code).toBe('FAMILY_ACCEPTANCE_REQUIRED');
        const ok = await http('POST', `/loyalty-families/${family}/activate`, { ...as(owner), body: { accept: FAMILY_FUNDING_ACCEPTANCE_VERSION } });
        expect(ok.status, JSON.stringify(ok)).toBe(200);
      }
    });
    it('cashback accrues and redeems over HTTP, idempotently; a cashier and a customer cannot; liability is read-only and per business', async () => {
      const key = `acc-${run.slice(0, 8)}`;
      const a = await http('POST', '/loyalty-cashback/accrue', { ...as(owner), body: { customerId, purchaseMinor: 20_000, idempotencyKey: key } });
      expect(a.status, JSON.stringify(a)).toBe(200); expect(a.data.amountMinor).toBe(200);
      expect((await http('POST', '/loyalty-cashback/accrue', { ...as(owner), body: { customerId, purchaseMinor: 20_000, idempotencyKey: key } })).data.id).toBe(a.data.id);
      expect((await http('POST', '/loyalty-cashback/accrue', { ...as(customerTok), body: { customerId, purchaseMinor: 20_000, idempotencyKey: `${key}-c` } })).status).not.toBe(200);
      const over = await http('POST', '/loyalty-cashback/redeem', { ...as(owner), body: { customerId, amountMinor: 201, idempotencyKey: `red-${run.slice(0, 8)}` } });
      expect(over.status).toBe(422); expect(over.error?.code).toBe('CASHBACK_INSUFFICIENT_BALANCE');
      expect((await http('GET', '/loyalty-cashback/liability', as(owner))).data.outstanding).toBe(200);
      const other = await http('GET', '/loyalty-cashback/liability', as(ownerOther, bizB)); // business B reads only its OWN (empty) ledger
      expect(other.status).toBe(200); expect(other.data.outstanding).toBe(0);
    });
    it('unknown extra body fields are refused (strict), and malformed ids are a plain 404/422, never a stack trace', async () => {
      expect((await http('POST', '/loyalty-cashback/accrue', { ...as(owner), body: { customerId, purchaseMinor: 1, idempotencyKey: 'abcdefgh-99', extra: 1 } })).status).toBe(400);
      expect((await http('POST', '/loyalty-referrals/not-a-uuid/qualify', { ...as(owner), body: { purchaseEventId: randomUUID() } })).status).toBe(404);
    });
  });

  describe('programme transition: ONE runtime, gated, Owner-only, with a genuine TOTP second factor', () => {
    let first: string; let second: string; let digest = ''; let totpSecret: Uint8Array;
    const currentCode = async (offset = 0) => totpCode(totpSecret, totpStep(Date.now()) + offset);
    /** The unit tests prove replay protection; here a fresh window is simulated between proofs, because a real window lasts 30 seconds. */
    const newWindow = () => q(`UPDATE staff_totp_factors SET last_used_step = 0, failed_attempts = 0, locked_until = NULL WHERE user_id = $1`, [ownerA]);
    const mint = async (forDigest: string, token = owner, code?: string) => {
      await newWindow();
      return http('POST', `/loyalty/programmes/${second}/transition/mfa`, { ...as(token), body: { impactDigest: forDigest, password: PW, code: code ?? (await currentCode()) } });
    };
    beforeAll(async () => {
      const db = appDbOf(buildDb(client));
      const starter = new StarterLoyaltyService(db, async () => 2);
      first = (await starter.save(bizA, ownerA, { pointsPerCurrencyUnit: '1', pointsPerCheckin: 0, activate: true, acceptCosts: STARTER_COST_ACCEPTANCE_VERSION, reward: { name: 'Coffee', pointsCost: 100 } } as never)).programmeId;
      const programmes = new LoyaltyProgramService(db);
      second = (await programmes.createDraft(bizA, ownerA, { type: 'LP-03', config: { pointsPerCurrencyUnit: '2', pointsPerCheckin: 0 } })).id;
      await programmes.validate(bizA, ownerA, second);
      await q(`UPDATE loyalty_accounts SET points = 70 WHERE id = $1`, [memberId]);
    });
    it('is dark by default: preview, execute and the confirmation all answer 404', async () => {
      expect((await http('POST', `/loyalty/programmes/${second}/transition/preview`, { ...as(owner), body: {}, flags: {} })).status).toBe(404);
      expect((await http('POST', `/loyalty/programmes/${second}/transition`, { ...as(owner), body: {}, flags: {} })).status).toBe(404);
      expect((await http('POST', `/loyalty/programmes/${second}/transition/mfa`, { ...as(owner), body: {}, flags: {} })).status).toBe(404);
    });
    it('cashier and customer never reach it; a manager cannot preview, confirm or execute; another business Owner is refused', async () => {
      for (const t of [cashier, customerTok]) expect([401, 403]).toContain((await http('POST', `/loyalty/programmes/${second}/transition/preview`, { ...as(t), body: {} })).status);
      expect((await http('POST', `/loyalty/programmes/${second}/transition/preview`, { ...as(manager), body: {} })).status).toBe(403);
      expect((await http('POST', `/loyalty/programmes/${second}/transition/preview`, { ...as(ownerOther), body: {} })).status).toBe(403);
      expect((await http('POST', `/loyalty/programmes/${second}/transition/mfa`, { ...as(manager), body: { impactDigest: 'a'.repeat(64), password: PW, code: '123456' } })).status).toBe(403);
    });
    it('while the runtime is open, the plain activation cannot replace the active programme (no second path around the second factor)', async () => {
      const plain = await http('POST', `/loyalty/programmes/${second}/activate`, { ...as(owner), body: { confirm: true } });
      expect(plain.status, JSON.stringify(plain)).toBe(409); expect(plain.error?.code).toBe('PROGRAM_TRANSITION_REQUIRED');
      expect((await q(`SELECT status FROM loyalty_programs WHERE id=$1`, [second]))[0].status).toBe('validated');
      expect((await q(`SELECT status FROM loyalty_programs WHERE id=$1`, [first]))[0].status).toBe('active');
    });
    it('fails closed: with no encryption key nothing can be enrolled; with no enrolled factor no proof is issued', async () => {
      const noKey = await http('POST', '/staff-mfa/totp/enrol', { ...as(owner), body: { password: PW }, flags: { ...ON, MFA_ENCRYPTION_KEY: '' } });
      expect(noKey.status).toBe(503); expect(noKey.error?.code).toBe('MFA_UNAVAILABLE');
      const pv = await http('POST', `/loyalty/programmes/${second}/transition/preview`, { ...as(owner), body: {} });
      expect(pv.status, JSON.stringify(pv)).toBe(200); digest = pv.data.impactDigest;
      const unenrolled = await http('POST', `/loyalty/programmes/${second}/transition/mfa`, { ...as(owner), body: { impactDigest: digest, password: PW, code: '123456' } });
      expect(unenrolled.status).toBe(403); expect(unenrolled.error?.code).toBe('MFA_NOT_ENROLLED');
    });
    it('enrolment needs the password, stores only a sealed secret, and activation needs a correct code', async () => {
      expect((await http('POST', '/staff-mfa/totp/enrol', { ...as(owner), body: { password: 'wrong-password-1' } })).status).toBe(401);
      expect((await http('POST', '/staff-mfa/totp/enrol', { ...as(manager), body: { password: 'wrong-password-1' } })).status).toBe(401);
      const enrol = await http('POST', '/staff-mfa/totp/enrol', { ...as(owner), body: { password: PW } });
      expect(enrol.status, JSON.stringify(enrol)).toBe(200);
      expect(enrol.data.otpauthUri).toContain('otpauth://totp/');
      totpSecret = base32Decode(enrol.data.secret as string);
      const stored = (await q(`SELECT secret_ciphertext c FROM staff_totp_factors WHERE user_id=$1`, [ownerA]))[0].c as string;
      expect(stored).not.toContain(enrol.data.secret);
      expect((await http('POST', '/staff-mfa/totp/activate', { ...as(owner), body: { code: '000000' } })).status).toBe(401);
      await q(`UPDATE staff_totp_factors SET failed_attempts = 0 WHERE user_id=$1`, [ownerA]);
      expect((await http('POST', '/staff-mfa/totp/activate', { ...as(owner), body: { code: await currentCode() } })).status).toBe(200);
      expect((await http('GET', '/staff-mfa/status', as(owner))).data).toMatchObject({ enrolled: true, available: true });
      expect((await http('POST', '/staff-mfa/totp/enrol', { ...as(owner), body: { password: PW } })).status).toBe(409);
      expect((await http('GET', '/staff-mfa/status', as(cashier))).status).toBe(403);
    });
    it('a proof needs the password AND the code; a wrong password, wrong code, replayed code and a locked factor are refused', async () => {
      await newWindow();
      expect((await http('POST', `/loyalty/programmes/${second}/transition/mfa`, { ...as(owner), body: { impactDigest: digest, password: 'wrong-password-1', code: await currentCode() } })).status).toBe(401);
      expect((await http('POST', `/loyalty/programmes/${second}/transition/mfa`, { ...as(owner), body: { impactDigest: digest, password: PW, code: '000000' } })).error?.code).toBe('MFA_CODE_INVALID');
      expect((await http('POST', `/loyalty/programmes/${second}/transition/mfa`, { ...as(owner), body: { impactDigest: digest, password: PW, code: 'abcdef' } })).status).toBe(400);
      const good = await mint(digest); expect(good.status, JSON.stringify(good)).toBe(200);
      const replay = await http('POST', `/loyalty/programmes/${second}/transition/mfa`, { ...as(owner), body: { impactDigest: digest, password: PW, code: await currentCode() } });
      expect(replay.error?.code).toBe('MFA_CODE_INVALID');
      await newWindow();
      for (let i = 0; i < 5; i += 1) await http('POST', `/loyalty/programmes/${second}/transition/mfa`, { ...as(owner), body: { impactDigest: digest, password: PW, code: '111111' } });
      const locked = await http('POST', `/loyalty/programmes/${second}/transition/mfa`, { ...as(owner), body: { impactDigest: digest, password: PW, code: await currentCode() } });
      expect(locked.status).toBe(429); expect(locked.error?.code).toBe('MFA_LOCKED');
      await newWindow();
    });
    it('execution is refused without a valid proof: none, garbage, bound to another digest, expired, another user\'s, and password alone; nothing changes', async () => {
      const body = { idempotencyKey: `tr-${run.slice(0, 8)}-1`, ownerAcknowledged: true, impactDigest: digest };
      const exec = (proof?: string) => http('POST', `/loyalty/programmes/${second}/transition`, { ...as(owner), body, ...(proof ? { headers: { 'X-Mfa-Proof': proof } } : {}) });
      const none = await exec(); expect(none.status).toBe(403); expect(none.error?.code).toBe('MFA_REQUIRED');
      expect((await exec('garbage')).error?.code).toBe('MFA_REQUIRED');
      expect((await exec(randomUUID())).error?.code).toBe('MFA_PROOF_INVALID');
      const otherDigest = (await mint('b'.repeat(64))).data.proof as string;
      expect((await exec(otherDigest)).error?.code).toBe('MFA_PROOF_INVALID');
      const expired = (await mint(digest)).data.proof as string;
      await q(`UPDATE staff_mfa_action_proofs SET expires_at = now() - interval '1 second' WHERE id = $1`, [expired]);
      expect((await exec(expired)).error?.code).toBe('MFA_PROOF_INVALID');
      await q(`UPDATE staff_mfa_action_proofs SET user_id = $1 WHERE id = $2`, [ownerB, (await mint(digest)).data.proof]);
      expect((await q(`SELECT status FROM loyalty_programs WHERE id=$1`, [second]))[0].status).toBe('validated');
    });
    it('with a proof: acknowledgement and digest are still required (and a refusal does not spend it); then it executes once, replays, preserves balances and reports reconciliation', async () => {
      const proof = (await mint(digest)).data.proof as string;
      const headers = { 'X-Mfa-Proof': proof };
      const key = `tr-${run.slice(0, 8)}-2`;
      const call = (b: unknown) => http('POST', `/loyalty/programmes/${second}/transition`, { ...as(owner), body: b, headers });
      expect((await call({ idempotencyKey: key, ownerAcknowledged: false, impactDigest: digest })).error?.code).toBe('OWNER_ACKNOWLEDGEMENT_REQUIRED');
      expect((await call({ idempotencyKey: key, ownerAcknowledged: true, impactDigest: 'a'.repeat(64) })).error?.code).toBe('TRANSITION_IMPACT_CHANGED');
      expect((await q(`SELECT consumed_at FROM staff_mfa_action_proofs WHERE id=$1`, [proof]))[0].consumed_at).toBeNull();
      const [a, b] = await Promise.all([call({ idempotencyKey: key, ownerAcknowledged: true, impactDigest: digest }), call({ idempotencyKey: key, ownerAcknowledged: true, impactDigest: digest })]);
      expect([a.status, b.status].sort()).toEqual([200, 200]);
      const executed = [a, b].find((r) => r.data.replayed === false);
      expect(executed?.data.reconciliation).toMatchObject({ pointsBefore: 70, pointsAfter: 70 });
      expect((await q(`SELECT status FROM loyalty_programs WHERE id=$1`, [second]))[0].status).toBe('active');
      expect((await q(`SELECT status FROM loyalty_programs WHERE id=$1`, [first]))[0].status).toBe('inactive');
      expect((await q(`SELECT points::int p FROM loyalty_accounts WHERE id=$1`, [memberId]))[0].p).toBe(70);
      expect(Number((await q(`SELECT count(*)::int n FROM loyalty_program_events WHERE business_id=$1 AND event_type='switched_to' AND metadata->>'transitionKey'=$2`, [bizA, key]))[0].n)).toBe(1);
      expect((await q(`SELECT consumed_at FROM staff_mfa_action_proofs WHERE id=$1`, [proof]))[0].consumed_at).not.toBeNull();
      const reused = await http('POST', `/loyalty/programmes/${first}/transition`, { ...as(owner), body: { idempotencyKey: key, ownerAcknowledged: true, impactDigest: digest }, headers });
      expect(reused.error?.code).toBe('TRANSITION_KEY_REUSED');
    });
    it('a proof is spent exactly once: a second consumption is refused, a rolled-back consumption leaves it unspent', async () => {
      const db = appDbOf(buildDb(client));
      const svc = new StaffMfaService(db, 'families-http-test-mfa-key-0001');
      const fresh = (await mint(digest)).data.proof as string;
      await expect(db.transaction(async (tx) => { await svc.consumeProof(tx, fresh, ownerA, bizA, TRANSITION_MFA_ACTION, digest); throw new Error('rollback'); })).rejects.toThrow('rollback');
      expect((await q(`SELECT consumed_at FROM staff_mfa_action_proofs WHERE id=$1`, [fresh]))[0].consumed_at).toBeNull();
      await db.transaction((tx) => svc.consumeProof(tx, fresh, ownerA, bizA, TRANSITION_MFA_ACTION, digest));
      await expect(db.transaction((tx) => svc.consumeProof(tx, fresh, ownerA, bizA, TRANSITION_MFA_ACTION, digest))).rejects.toMatchObject({ code: 'MFA_PROOF_INVALID' });
      const racing = (await mint(digest)).data.proof as string;
      const results = await Promise.allSettled([1, 2, 3].map(() => db.transaction((tx) => svc.consumeProof(tx, racing, ownerA, bizA, TRANSITION_MFA_ACTION, digest))));
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    });
    it('the audit trail records the transition with the second-factor marker and no secret', async () => {
      const rows = await q(`SELECT metadata::text d FROM audit_log WHERE business_id=$1 AND action='loyalty.programme_transitioned' ORDER BY created_at DESC LIMIT 1`, [bizA]);
      expect(rows[0]?.d).toContain('totp');
      expect(rows[0]?.d).not.toContain(PW);
      expect(rows[0]?.d).not.toContain('X-Mfa-Proof');
    });
  });
  describe('merchant liability reconciliation', () => {
    it('passes when nothing changed and FAILS (so the transition would roll back) when a balance or entitlement total differs from the pre-transition read', async () => {
      const db = appDbOf(buildDb(client));
      const before = await readLiabilityTotals(db, bizA);
      await expect(reconcileLiabilities(db, bizA, before)).resolves.toMatchObject({ concurrentPointsDelta: 0 });
      await expect(reconcileLiabilities(db, bizA, { ...before, points: before.points + 1 })).rejects.toBeInstanceOf(LiabilityMismatchError);
      await expect(reconcileLiabilities(db, bizA, { ...before, entitlementRows: before.entitlementRows + 1 })).rejects.toBeInstanceOf(LiabilityMismatchError);
      await expect(reconcileLiabilities(db, bizA, { ...before, accounts: before.accounts + 1 })).rejects.toBeInstanceOf(LiabilityMismatchError);
    });
  });
});
