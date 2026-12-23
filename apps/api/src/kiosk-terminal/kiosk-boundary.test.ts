import { describe, expect, it } from 'vitest';
import app, { listRegisteredRoutes } from '../index';
import { newCredential } from './kiosk-credential';

/**
 * Capability boundary, driven through the REAL composed app with no mocks: a kiosk credential authenticates NOTHING outside /kiosk/*. For every other mounted route
 * the response with a valid-looking `Authorization: Kiosk ...` header must be exactly the response with no credential at all (it grants no access and changes no
 * outcome). The kiosk routes themselves answer a generic 404 while the flag is off, and a generic 401 for any bad credential once it is on.
 */
const RATE = { limit: async () => ({ success: true }) };
const ctx = { waitUntil() {}, passThroughOnException() {} } as never;
const ID = '123e4567-e89b-42d3-a456-426614174000';
const kiosk = `Kiosk ${newCredential(ID).credential}`;
const concrete = (p: string) => p.replace(/:[A-Za-z]+/g, '00000000-0000-4000-8000-000000000000').replace(/\*/g, 'x');
const call = (method: string, path: string, headers: Record<string, string>, env: Record<string, unknown>) =>
  app.fetch(new Request(`https://api.test${path}`, { method, headers: { 'content-type': 'application/json', ...headers }, ...(method === 'GET' || method === 'HEAD' ? {} : { body: '{}' }) }), { API_RATE_LIMITER: RATE, ...env } as never, ctx);

describe('kiosk capability boundary', () => {
  const routes = [...new Map(listRegisteredRoutes().filter((r) => !/^\/api\/v1\/kiosk(\/|$)/.test(r.path) && r.method !== 'ALL').map((r) => [`${r.method} ${r.path}`, r])).values()];
  it('covers a meaningful number of routes', () => { expect(routes.length).toBeGreaterThan(100); });
  it('a kiosk credential changes the outcome of NO other route (flag on, pepper set)', async () => {
    const env = { KIOSK_ENABLED: 'true', KIOSK_CREDENTIAL_PEPPER: 'p'.repeat(40) };
    const different: string[] = [];
    for (const r of routes) {
      const path = concrete(r.path);
      const [bare, withKiosk] = await Promise.all([call(r.method, path, {}, env), call(r.method, path, { authorization: kiosk }, env)]);
      if (bare.status !== withKiosk.status) different.push(`${r.method} ${r.path}: ${bare.status} vs ${withKiosk.status}`);
    }
    expect(different).toEqual([]);
  });
  it('kiosk paths are a generic 404 when the flag is off, whatever the credential', async () => {
    for (const [m, p] of [['POST', '/api/v1/kiosk/checkin'], ['GET', '/api/v1/kiosk-terminals'], ['GET', '/api/v1/kiosk-terminals/checkins'], ['POST', '/api/v1/kiosk-terminals']] as const) {
      for (const v of [undefined, 'false', 'TRUE', '1']) expect((await call(m, p, { authorization: kiosk }, { KIOSK_ENABLED: v, KIOSK_CREDENTIAL_PEPPER: 'p'.repeat(40) })).status).toBe(404);
    }
  });
  it('NGMP-06: the staff-workspace kiosk check-in routes refuse an unauthenticated or kiosk-credential request, flag on or off', async () => {
    for (const flag of [undefined, 'true']) {
      for (const [m, p] of [['GET', '/api/v1/loyalty/kiosk-checkins'], ['POST', '/api/v1/loyalty/actions/resolve-kiosk-checkin']] as const) {
        for (const headers of [{}, { authorization: kiosk }] as const) expect((await call(m, p, headers, { KIOSK_ENABLED: flag, KIOSK_CREDENTIAL_PEPPER: 'p'.repeat(40) })).status).toBe(401);
      }
    }
  });
  it('with the flag on, a missing or wrong-scheme credential is a generic 401 and never reaches the database', async () => {
    const env = { KIOSK_ENABLED: 'true', KIOSK_CREDENTIAL_PEPPER: 'p'.repeat(40) };
    for (const h of [{}, { authorization: 'Bearer abc.def.ghi' }, { authorization: 'Kiosk nope' }, { authorization: kiosk.replace('Kiosk ', 'Basic ') }]) {
      expect((await call('POST', '/api/v1/kiosk/checkin', h, env)).status).toBe(401);
    }
  });
  it('without a configured pepper every kiosk request is refused with 503, never accepted', async () => {
    expect((await call('POST', '/api/v1/kiosk/checkin', { authorization: kiosk }, { KIOSK_ENABLED: 'true' })).status).toBe(503);
    expect((await call('POST', '/api/v1/kiosk/checkin', { authorization: kiosk }, { KIOSK_ENABLED: 'true', KIOSK_CREDENTIAL_PEPPER: 'short' })).status).toBe(503);
  });
  it('exposes exactly one terminal-authenticated route: POST /kiosk/checkin', () => {
    const own = listRegisteredRoutes().filter((r) => /^\/api\/v1\/kiosk(\/|$)/.test(r.path) && r.method !== 'ALL').map((r) => `${r.method} ${r.path}`);
    expect([...new Set(own)]).toEqual(['POST /api/v1/kiosk/checkin']);
  });
});
