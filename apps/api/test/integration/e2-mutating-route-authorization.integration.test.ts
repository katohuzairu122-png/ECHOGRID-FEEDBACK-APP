import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import app, { listRegisteredRoutes } from '../../src/index';
import { CONTROL_KEYS } from '../../src/platform/config-registry';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { BusinessService } from '../../src/businesses/business.service';
import { appDbOf } from '../helpers/runtime-db';
import { signAccessToken } from '../../src/auth/jwt';
import type { Bindings } from '../../src/config/env';

/**
 * PCC-OD-03 E-2, authenticated layer. A signed-in account that holds NO role anywhere, sending a foreign business id (tenant isolation), must never succeed
 * on any mutating route that acts on a business, a platform or a customer. Self-service routes that act only on the caller's own account are listed with their
 * reason. Runs on the disposable database only.
 */
const databaseUrl = process.env.DATABASE_URL;
const SECRET = 'e2-sweep-access-secret';
const run = randomUUID().slice(0, 8);
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const concrete = (p: string) => p.replace(/:[A-Za-z]+/g, '00000000-0000-4000-8000-000000000000').replace(/\*/g, 'x');

/**
 * Routes that answer 400 (a validation refusal) to a role-less caller because they are public by design, act only on the caller's OWN account, or check the grant
 * inside the service AFTER validating the body (nothing executes in either case). Every other mutating route must refuse with 401, 403, 404 or 503.
 */
const VALIDATES_FIRST: Readonly<Record<string, string>> = {
  'POST /api/v1/auth/login': 'public', 'POST /api/v1/auth/signup': 'public', 'POST /api/v1/auth/refresh': 'public', 'POST /api/v1/auth/logout': 'public',
  'POST /api/v1/auth/password-reset/request': 'public', 'POST /api/v1/auth/password-reset/confirm': 'public',
  'POST /api/v1/auth/email-verification/request': 'public', 'POST /api/v1/auth/email-verification/confirm': 'public',
  'POST /api/v1/auth/cashier/login': 'public', 'POST /api/v1/auth/cashier/managed-login': 'public', 'POST /api/v1/auth/cashier/session': 'public',
  'POST /api/v1/auth/cashier/refresh': 'public', 'POST /api/v1/auth/cashier/logout': 'public', 'POST /api/v1/auth/cashier/branches': 'public', 'POST /api/v1/auth/cashier/switch-branch': 'public',
  'POST /api/v1/customer-auth/otp/request': 'public', 'POST /api/v1/customer-auth/otp/verify': 'public',
  'POST /api/v1/qr/:token/feedback': 'public', 'POST /api/v1/qr/:token/follow-up-question': 'public', 'POST /api/v1/qr/:token/scan': 'public', 'POST /webhooks/stripe': 'signed provider payload',
  'PATCH /api/v1/auth/me': 'own account', 'POST /api/v1/auth/password/change': 'own account', 'POST /api/v1/identity-links': 'own account', 'POST /api/v1/identity-links/unlink': 'own account',
  'POST /api/v1/staff-mfa/totp/enrol': 'own account: the caller enrols a second factor for THEMSELVES (the person is the verified session, never a body field); the body is a closed schema checked first, the password is re-verified, and nothing is read or written for any other user or tenant',
  'POST /api/v1/staff-mfa/totp/activate': 'own account: confirms the caller\'s own pending authenticator with a code; the body is a closed schema checked first and nothing is read or written for any other user or tenant',
  'POST /api/v1/staff-mfa/recovery/request': 'own account: the caller starts recovery of THEIR OWN authenticator (password required; the one-time token goes only to their mailbox); the person is the verified session (never a body field), the body is a closed schema checked first, and nothing is read or written for any other user or tenant',
  'POST /api/v1/staff-mfa/recovery/confirm-email': 'own account: the caller proves THEIR OWN mailbox with the one-time token; the person is the verified session (never a body field), the body is a closed schema checked first, and nothing is read or written for any other user or tenant',
  'POST /api/v1/staff-mfa/recovery/cancel': 'own account: the caller cancels THEIR OWN open request; the person is the verified session (never a body field), the body is a closed schema checked first, and nothing is read or written for any other user or tenant',
  'POST /api/v1/staff-mfa/recovery/complete': 'own account: the caller finishes THEIR OWN approved, cooled-off request (password required); the person is the verified session (never a body field), the body is a closed schema checked first, and nothing is read or written for any other user or tenant',
  'POST /api/v1/businesses': 'any signed-in user may create their own business',
  'POST /api/v1/team/invitations/accept': 'single-use invitation token',
  'POST /api/v1/platform/staff/invitations/accept': 'single-use staff invitation token bound to the invited verified email (PCC-OD04-D); any other caller gets the same generic 404 after validation, and nothing runs without a matching token',
  'POST /api/v1/staff-quality-reports': 'QUALITY-01: any authenticated staff-plane account may report a product problem; the reporter is the verified session (never a body field), no tenant or platform data is read or written, and the body is validated against a closed schema first',
  'POST /api/v1/public-quality-reports': 'QUALITY-01 batch 6: a signed-out visitor may report a product problem; there is deliberately no identity or role, the body is validated against a closed schema first, the route is behind the feature gate and a per-source rate limit, it stores no address or cookie, and it writes only a report row',
  'POST /api/v1/staff-translation-notice': 'I18N-GOV-02C: any authenticated staff-plane account may acknowledge the translation notice for itself; the person is the verified session (never a body field) and the body is a closed schema checked first',
  'POST /api/v1/staff-quality-reports/:id/reopen': 'QUALITY-01 batch 2: a reporter reopens only their OWN report; the body is validated against a closed schema first, then ownership is checked under a row lock and a report that is not theirs is a generic 404',
  'POST /api/v1/staff-complaints': 'any staff member may file a complaint about governance (service resolves the reporter from the session)',
  'POST /api/v1/customer-appeal-access/otp/request': 'MASTER-03E: public by design (a suspended or banned customer has no session yet); the body is a closed schema checked first, the feature control fails closed, the route is rate limited per phone and answers generically so no account state is revealed',
  'POST /api/v1/customer-appeal-access/otp/verify': 'MASTER-03E: public by design (identity proof by phone code); the body is a closed schema checked first, rate limited per phone, a generic 401 for every failure, and only a suspended or banned customer receives the restricted appeal-only credential',
  'POST /api/v1/independent-governance/advance': 'grant checked in the service after validation (environment-configured reviewer grants); nothing runs without it',
  'POST /api/v1/independent-governance/assign': 'grant checked in the service after validation (environment-configured reviewer grants); nothing runs without it',
};

describe.skipIf(!databaseUrl)('E-2 authenticated outsider sweep', () => {
  let admin: Client; let token: string; let foreignBusiness: string;
  beforeAll(async () => {
    admin = new Client({ connectionString: databaseUrl }); await admin.connect();
    const repos = createRepositories(buildDb(admin));
    const outsider = await repos.users.create({ email: `e2-outsider-${run}@example.test`, fullName: 'Outsider', passwordHash: 'x', status: 'active' });
    token = await signAccessToken(outsider.id, SECRET);
    const owner = await repos.users.create({ email: `e2-owner-${run}@example.test`, fullName: 'Owner', passwordHash: 'x', status: 'active' });
    foreignBusiness = (await new BusinessService(appDbOf(buildDb(admin))).createBusiness({ name: `E2 ${run}` } as never, owner.id)).businessId;
  });
  afterAll(async () => { await admin.end(); });

  it('an account with no role and a foreign business id never succeeds, and is refused by authorization (not merely by validation) wherever it acts on a tenant, platform or customer', async () => {
    const OPEN = { ENVIRONMENT: 'development', ...Object.fromEntries(CONTROL_KEYS.map((k) => [k, 'true'])) };
    const limiters = Object.fromEntries(['API_RATE_LIMITER', 'AUTH_RATE_LIMITER', 'CUSTOMER_API_RATE_LIMITER', 'FOLLOWUP_QUESTION_RATE_LIMITER', 'LOOKUP_RATE_LIMITER', 'OTP_RATE_LIMITER', 'PUBLIC_RATE_LIMITER'].map((k) => [k, { limit: async () => ({ success: true }) }]));
    const routes = [...new Map(listRegisteredRoutes().filter((r) => MUTATING.has(r.method)).map((r) => [`${r.method} ${r.path}`, r])).values()];
    expect(routes.length).toBeGreaterThan(400);
    const stale = Object.keys(VALIDATES_FIRST).filter((k) => !routes.some((r) => `${r.method} ${r.path}` === k));
    expect(stale).toEqual([]);
    const succeeded: string[] = []; const wrongRefusal: string[] = []; const crashed: string[] = [];
    for (const r of routes) {
      const key = `${r.method} ${r.path}`;
      const res = await app.fetch(new Request(`https://api.test${concrete(r.path)}`, { method: r.method, headers: { authorization: `Bearer ${token}`, 'x-business-id': foreignBusiness, 'content-type': 'application/json' }, body: '{}' }),
        { HYPERDRIVE: { connectionString: databaseUrl }, JWT_ACCESS_SECRET: SECRET, ...limiters, ...OPEN } as unknown as Bindings,
        { waitUntil() {}, passThroughOnException() {}, props: {} } as never);
      if (res.status >= 200 && res.status < 300) succeeded.push(`${res.status} ${key}`);
      else if (res.status >= 500 && res.status !== 503) crashed.push(`${res.status} ${key}`);
      else if (!VALIDATES_FIRST[key] && ![401, 403, 404, 503].includes(res.status)) wrongRefusal.push(`${res.status} ${key}`);
    }
    expect(succeeded).toEqual([]);
    expect(crashed).toEqual([]);
    expect(wrongRefusal).toEqual([]);
  }, 120_000);
});
