import { describe, expect, it } from 'vitest';
import app, { listRegisteredRoutes } from '../../index';

/**
 * TCSA boundary: closed by default (identical generic 404, before authentication), and with the control open every route still refuses anonymous, malformed and
 * cashier-scoped callers. No database is reachable here: a request that got past authentication would fail loudly, not return 401/403.
 */
const RATE = { limit: async () => ({ success: true }) };
const ctx = { waitUntil() {}, passThroughOnException() {} } as never;
const concrete = (p: string) => p.replace(/:[A-Za-z]+/g, '00000000-0000-4000-8000-000000000000').replace(/\*/g, 'x');
const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const cashierClaim = `Bearer ${b64({ alg: 'HS256' })}.${b64({ client: 'cashier', bid: 'b', brid: 'r', sub: 'u' })}.sig`;
const call = (method: string, path: string, headers: Record<string, string>, env: Record<string, unknown>) =>
  app.fetch(new Request(`https://api.test${path}`, { method, headers: { 'content-type': 'application/json', ...headers }, ...(method === 'GET' ? {} : { body: '{}' }) }), { API_RATE_LIMITER: RATE, ENVIRONMENT: 'development', ...env } as never, ctx);

const STAFF = '/api/v1/tcsa';
const CUSTOMER = '/api/v1/customer-tcsa';
const routes = [...new Map(listRegisteredRoutes().filter((r) => r.method !== 'ALL' && (r.path === STAFF || r.path.startsWith(`${STAFF}/`) || r.path === CUSTOMER || r.path.startsWith(`${CUSTOMER}/`))).map((r) => [`${r.method} ${r.path}`, r])).values()];

describe('TCSA route boundary', () => {
  it('registers the expected staff and customer routes', () => {
    expect(routes.map((r) => `${r.method} ${r.path}`).sort()).toEqual([
      'GET /api/v1/customer-tcsa/discovery', 'GET /api/v1/customer-tcsa/discovery-preferences', 'GET /api/v1/customer-tcsa/offers/:id/join-disclosure', 'GET /api/v1/customer-tcsa/publications', 'GET /api/v1/customer-tcsa/tickets',
      'GET /api/v1/tcsa/publications', 'GET /api/v1/tcsa/templates', 'GET /api/v1/tcsa/usage',
      'POST /api/v1/customer-tcsa/offers/:id/join', 'POST /api/v1/customer-tcsa/publications/:id/claim', 'POST /api/v1/customer-tcsa/tickets/:id/activate', 'POST /api/v1/tcsa/product-sales/:id/reverse', 'POST /api/v1/tcsa/publications',
      'POST /api/v1/tcsa/publications/:id/screen', 'POST /api/v1/tcsa/tickets/:id/redeem', 'PUT /api/v1/customer-tcsa/discovery-preferences',
    ]);

  });

  it('is a generic, identical 404 for every route unless the control is exactly "true" (before authentication)', async () => {
    const bodies = new Set<string>();
    for (const value of [undefined, 'false', 'TRUE', '1', ' true']) {
      for (const r of routes) {
        for (const headers of [{}, { authorization: 'Bearer forged' }]) {
          const res = await call(r.method, concrete(r.path), headers, { TCSA_COMMERCIAL_ENABLED: value });
          expect(res.status, `${r.method} ${r.path} ${String(value)}`).toBe(404);
          bodies.add(JSON.stringify(((await res.json()) as { error?: { message?: string } }).error?.message));
        }
        // The app-wide cashier scope (deny by default) answers before any route, so a cashier token is refused either way and never reaches a handler.
        const cashier = await call(r.method, concrete(r.path), { authorization: cashierClaim }, { TCSA_COMMERCIAL_ENABLED: value });
        expect([403, 404]).toContain(cashier.status);
      }
    }
    expect(bodies.size).toBe(1);
  });

  it('with the control open, anonymous and malformed-bearer requests are refused (401) on every route', async () => {
    const wrong: string[] = [];
    for (const r of routes) for (const headers of [{}, { authorization: 'Bearer not.a.token' }]) {
      const res = await call(r.method, concrete(r.path), headers, { TCSA_COMMERCIAL_ENABLED: 'true' });
      if (res.status !== 401) wrong.push(`${r.method} ${r.path}: ${res.status}`);
    }
    expect(wrong).toEqual([]);
  });

  it('with the control open, a cashier-scoped token is refused on every staff and customer route (cashier responsibilities are unchanged)', async () => {
    const wrong: string[] = [];
    for (const r of routes) {
      const res = await call(r.method, concrete(r.path), { authorization: cashierClaim }, { TCSA_COMMERCIAL_ENABLED: 'true' });
      if (![401, 403].includes(res.status)) wrong.push(`${r.method} ${r.path}: ${res.status}`);
      if (r.path.startsWith(STAFF)) {
        const body = (await res.json().catch(() => ({}))) as { error?: { code?: string } };
        if (res.status !== 403 || body.error?.code !== 'CASHIER_ROUTE_DENIED') wrong.push(`${r.method} ${r.path}: ${res.status} ${body.error?.code}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('TCSA-06-R01 counter product routes: a generic 404 while closed, 401 for anonymous or malformed callers when open (no confirmation without authentication)', async () => {
    const paths = ['/api/v1/loyalty/actions/customer-product-offers', '/api/v1/loyalty/actions/confirm-product-sale', '/api/v1/loyalty/actions/customer-tickets', '/api/v1/loyalty/actions/redeem-ticket'];
    const wrong: string[] = [];
    for (const path of paths) {
      for (const value of [undefined, 'false', 'TRUE']) {
        const res = await call('POST', path, { authorization: 'Bearer forged' }, { TCSA_COMMERCIAL_ENABLED: value });
        if (res.status !== 401 && res.status !== 404) wrong.push(`${path} ${String(value)}: ${res.status}`);
      }
      for (const headers of [{}, { authorization: 'Bearer not.a.token' }]) {
        const res = await call('POST', path, headers, { TCSA_COMMERCIAL_ENABLED: 'true' });
        if (res.status !== 401) wrong.push(`${path} open: ${res.status}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('TCSA-09 platform review routes: a generic 404 unless BOTH controls are "true", then 401 for an anonymous caller (never a decision without a platform admin)', async () => {
    const paths: [string, string][] = [['GET', '/api/v1/platform/tcsa-reviews/queue'], ['POST', '/api/v1/platform/tcsa-reviews/00000000-0000-4000-8000-000000000000/decision']];
    for (const [method, path] of paths) {
      for (const env of [{}, { TCSA_COMMERCIAL_ENABLED: 'true' }, { TCSA_EXTENDED_AUDIENCES_ENABLED: 'true' }, { TCSA_COMMERCIAL_ENABLED: 'true', TCSA_EXTENDED_AUDIENCES_ENABLED: 'TRUE' }]) {
        expect((await call(method, path, {}, env)).status, `${method} ${path} ${JSON.stringify(env)}`).toBe(404);
      }
      expect((await call(method, path, {}, { TCSA_COMMERCIAL_ENABLED: 'true', TCSA_EXTENDED_AUDIENCES_ENABLED: 'true' })).status, `${method} ${path} open`).toBe(401);
    }
  });
});
