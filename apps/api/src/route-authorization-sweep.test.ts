import { describe, expect, it } from 'vitest';
import app, { listRegisteredRoutes } from './index';
import { CONTROL_KEYS } from './platform/config-registry';

/**
 * PCC-OD-03 E-2: authorization sweep over EVERY mutating route (POST, PUT, PATCH, DELETE) of the real composed app.
 * An anonymous request, and a request with a malformed bearer token, must never reach a handler's business logic: it is refused with 401 or 403 (or a
 * flag-closed 404/503 for a feature that is off). The only exceptions are the routes below, which are public BY DESIGN (they take a credential, a signed token or
 * a public form instead of a session). A new mutating route that answers anything else fails this test until it is either protected or deliberately listed here with
 * its reason. No database exists in this test, so a route that tried to act would fail with a 500, not a refusal.
 */
const RATE = { limit: async () => ({ success: true }) };
const ctx = { waitUntil() {}, passThroughOnException() {} } as never;
const concrete = (p: string) => p.replace(/:[A-Za-z]+/g, '00000000-0000-4000-8000-000000000000').replace(/\*/g, 'x');
/**
 * Mutating routes that are public BY DESIGN: they authenticate with a credential, a refresh token or a signed provider payload in the BODY, or they are public
 * forms that identify a customer by a QR token. Each answers 400/500 here (no body, no database) instead of a refusal, so each is listed with its reason.
 * Adding to this list is a security review decision.
 */
const PUBLIC_BY_DESIGN: Readonly<Record<string, string>> = {
  'POST /api/v1/auth/login': 'credential sign-in',
  'POST /api/v1/auth/signup': 'registration',
  'POST /api/v1/auth/refresh': 'refresh token in the body',
  'POST /api/v1/auth/logout': 'refresh token in the body',
  'POST /api/v1/auth/password-reset/request': 'public recovery request, always the same answer',
  'POST /api/v1/auth/password-reset/confirm': 'single-use token',
  'POST /api/v1/auth/email-verification/request': 'public verification request',
  'POST /api/v1/auth/email-verification/confirm': 'single-use token',
  'POST /api/v1/public-quality-reports': 'QUALITY-01 batch 6 (Owner decision): anonymous product-problem report from a public page; behind its own control (404 while off), a per-source rate limit and a closed body schema; stores no identity, writes only a report row, reads nothing',
  'POST /api/v1/auth/cashier/login': 'cashier credential sign-in',
  'POST /api/v1/auth/cashier/managed-login': 'managed cashier credential sign-in',
  'POST /api/v1/auth/cashier/session': 'cashier session open (credential in the body)',
  'POST /api/v1/auth/cashier/refresh': 'cashier refresh token in the body',
  'POST /api/v1/auth/cashier/logout': 'cashier refresh token in the body',
  'POST /api/v1/auth/cashier/branches': 'cashier refresh token in the body',
  'POST /api/v1/auth/cashier/switch-branch': 'cashier refresh token in the body',
  'POST /api/v1/customer-auth/otp/request': 'customer one-time code request',
  'POST /api/v1/customer-auth/otp/verify': 'customer one-time code verification',
  'POST /api/v1/customer-appeal-access/otp/request': 'restricted appeals access: one-time code request (rate limited, generic outcome, flag-gated)',
  'POST /api/v1/customer-appeal-access/otp/verify': 'restricted appeals access: one-time code verification (rate limited, generic failure, flag-gated)',
  'POST /api/v1/qr/:token/feedback': 'public feedback form identified by a QR token',
  'POST /api/v1/qr/:token/follow-up-question': 'public follow-up identified by a QR token',
  'POST /api/v1/qr/:token/scan': 'public QR scan identified by a QR token',
  'POST /webhooks/stripe': 'signed provider payload (signature verified before any action)',
};

// Every feature control OPEN, so a route is judged on its own authorization and not hidden behind a closed feature (a closed feature answers 404).
const OPEN = { ENVIRONMENT: 'development', ...Object.fromEntries(CONTROL_KEYS.map((k) => [k, 'true'])) };
const call = (method: string, path: string, headers: Record<string, string>, env: Record<string, unknown> = OPEN) =>
  app.fetch(new Request(`https://api.test${path}`, { method, headers: { 'content-type': 'application/json', ...headers }, body: '{}' }), { API_RATE_LIMITER: RATE, ...env } as never, ctx);

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const routes = [...new Map(listRegisteredRoutes().filter((r) => MUTATING.has(r.method)).map((r) => [`${r.method} ${r.path}`, r])).values()];

describe('E-2 mutating-route authorization sweep', () => {
  it('covers every mutating route', () => { expect(routes.length).toBeGreaterThan(400); });
  it('every public-by-design entry is a real route (no stale entries)', () => {
    const known = new Set(routes.map((r) => `${r.method} ${r.path}`));
    expect(Object.keys(PUBLIC_BY_DESIGN).filter((k) => !known.has(k))).toEqual([]);
  });
  it('refuses an anonymous request on every mutating route that is not public by design (controls open)', async () => {
    const wrong: string[] = [];
    for (const r of routes) {
      const key = `${r.method} ${r.path}`;
      if (PUBLIC_BY_DESIGN[key]) continue;
      const res = await call(r.method, concrete(r.path), {});
      // 401/403: refused. 404: a route that hides itself (internal or gated). 503: refused for missing server configuration. Anything else means the handler ran.
      if (![401, 403, 404, 503].includes(res.status)) wrong.push(`${res.status} ${key}`);
    }
    expect(wrong).toEqual([]);
  });
  it('refuses a malformed bearer token the same way, and never accepts it as a session', async () => {
    const wrong: string[] = [];
    for (const r of routes) {
      const key = `${r.method} ${r.path}`;
      if (PUBLIC_BY_DESIGN[key]) continue;
      for (const authorization of ['Bearer not.a.jwt', 'Bearer ', 'Basic Zm9vOmJhcg==']) {
        const res = await call(r.method, concrete(r.path), { authorization });
        if (![401, 403, 404, 503].includes(res.status)) wrong.push(`${res.status} ${key} (${authorization})`);
      }
    }
    expect(wrong).toEqual([]);
  }, 60_000);
  it('a mutating route that answers 404 anonymously is closed behind a gate or hidden on purpose, never silently open', async () => {
    // With every control closed the same routes must still refuse: closing a feature can only reduce what is reachable.
    const open: string[] = [];
    for (const r of routes) {
      const key = `${r.method} ${r.path}`;
      if (PUBLIC_BY_DESIGN[key]) continue;
      const res = await call(r.method, concrete(r.path), {}, {});
      if (res.status >= 200 && res.status < 300) open.push(`${res.status} ${key}`);
    }
    expect(open).toEqual([]);
  }, 60_000);
});
