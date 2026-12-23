import { describe, expect, it } from 'vitest';
import app, { listRegisteredRoutes } from './index';
import { CONTROL_KEYS } from './platform/config-registry';

/**
 * NGMP-08: one reconciliation of authentication and authorization across every route the NGMP programme touches (platform segments and announcements, the business
 * announcement inbox, business communications, the automation engine, kiosk terminals and the kiosk terminal's own route), driven through the REAL composed app with
 * every feature control open so a route is judged on its own authorization and not hidden behind a closed feature.
 *
 *  1. Anonymous and malformed-bearer requests are refused (401) on every one of them, whatever the method.
 *  2. A cashier-scoped token is refused with CASHIER_ROUTE_DENIED (403) on every one of them: none is on the cashier allow-list. (The two NGMP-06 serving routes live
 *     under /loyalty and are covered by the exact allow-list tests.)
 *  3. A kiosk terminal credential is refused (401) everywhere except its single route, where it is checked against the terminal registry (no database here).
 */
const RATE = { limit: async () => ({ success: true }) };
const ctx = { waitUntil() {}, passThroughOnException() {} } as never;
const OPEN = { ENVIRONMENT: 'development', KIOSK_CREDENTIAL_PEPPER: 'p'.repeat(40), ...Object.fromEntries(CONTROL_KEYS.map((k) => [k, 'true'])) };
const concrete = (p: string) => p.replace(/:[A-Za-z]+/g, '00000000-0000-4000-8000-000000000000').replace(/\*/g, 'x');
const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const cashierClaim = `Bearer ${b64({ alg: 'HS256' })}.${b64({ client: 'cashier', bid: 'b', brid: 'r', sub: 'u' })}.sig`;
const call = (method: string, path: string, headers: Record<string, string>) =>
  app.fetch(new Request(`https://api.test${path}`, { method, headers: { 'content-type': 'application/json', ...headers }, ...(method === 'GET' || method === 'HEAD' ? {} : { body: '{}' }) }), { API_RATE_LIMITER: RATE, ...OPEN } as never, ctx);

const PREFIXES = ['/api/v1/platform/segments', '/api/v1/platform/announcements', '/api/v1/business-announcements', '/api/v1/communications', '/api/v1/automation', '/api/v1/kiosk-terminals'];
const NGMP = [...new Map(listRegisteredRoutes().filter((r) => r.method !== 'ALL' && PREFIXES.some((p) => r.path === p || r.path.startsWith(`${p}/`))).map((r) => [`${r.method} ${r.path}`, r])).values()];

describe('NGMP-08 authority reconciliation', () => {
  it('covers a meaningful set of routes across every NGMP prefix', () => {
    for (const prefix of PREFIXES) expect(NGMP.some((r) => r.path.startsWith(prefix)), prefix).toBe(true);
    expect(NGMP.length).toBeGreaterThan(30);
  });

  it('anonymous and malformed-bearer requests are refused on every NGMP route, whatever the method', async () => {
    const wrong: string[] = [];
    for (const r of NGMP) {
      for (const headers of [{}, { authorization: 'Bearer not.a.token' }] as const) {
        const res = await call(r.method, concrete(r.path), headers);
        if (res.status !== 401) wrong.push(`${r.method} ${r.path}: ${res.status}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('a cashier-scoped token is refused with CASHIER_ROUTE_DENIED on every NGMP route', async () => {
    const wrong: string[] = [];
    for (const r of NGMP) {
      const res = await call(r.method, concrete(r.path), { authorization: cashierClaim });
      const body = (await res.json().catch(() => ({}))) as { error?: { code?: string } };
      if (res.status !== 403 || body.error?.code !== 'CASHIER_ROUTE_DENIED') wrong.push(`${r.method} ${r.path}: ${res.status} ${body.error?.code}`);
    }
    expect(wrong).toEqual([]);
  });

  it('a kiosk terminal credential authenticates nothing on the NGMP staff and platform routes', async () => {
    const kiosk = `Kiosk kt_${'a'.repeat(32)}.${'B'.repeat(43)}`;
    const wrong: string[] = [];
    for (const r of NGMP) {
      const res = await call(r.method, concrete(r.path), { authorization: kiosk });
      if (res.status !== 401) wrong.push(`${r.method} ${r.path}: ${res.status}`);
    }
    expect(wrong).toEqual([]);
  });
});
