import { describe, expect, it } from 'vitest';
import app from '../index';

/**
 * CONT-10 security acceptance: every CCP feature router is dark by default. With an EMPTY environment each path answers a generic 404 BEFORE any
 * authentication or database access, so nothing about the feature (or its existence) is observable. A flag set to anything but 'true' stays dark.
 * Drives the real composed app (no mocks).
 */
const PATHS: { flag: string; method: string; path: string }[] = [
  { flag: 'CARD_DESIGNS_ENABLED', method: 'GET', path: '/api/v1/loyalty-card-designs' },
  { flag: 'CARD_DESIGNS_ENABLED', method: 'POST', path: '/api/v1/loyalty-card-designs' },
  { flag: 'CRM_DIRECTORY_ENABLED', method: 'GET', path: '/api/v1/crm/customers' },
  { flag: 'CUSTOMER_INTELLIGENCE_ENABLED', method: 'GET', path: '/api/v1/customer-intelligence/config' },
  { flag: 'AUTOMATION_ENABLED', method: 'GET', path: '/api/v1/automation/workflows' },
  { flag: 'AUTOMATION_ENABLED', method: 'POST', path: '/api/v1/automation/workflows' },
  { flag: 'KIOSK_ENABLED', method: 'GET', path: '/api/v1/kiosk-terminals' },
  { flag: 'KIOSK_ENABLED', method: 'POST', path: '/api/v1/kiosk/checkin' },
  { flag: 'BUSINESS_ASSETS_ENABLED', method: 'GET', path: '/api/v1/business-assets' },
  { flag: 'BUSINESS_ASSETS_ENABLED', method: 'POST', path: '/api/v1/business-assets?kind=card_logo' },
  { flag: 'INTEGRATIONS_ENABLED', method: 'GET', path: '/api/v1/integrations' },
  { flag: 'INTEGRATIONS_ENABLED', method: 'POST', path: '/api/v1/integrations/email_resend/connect-sandbox' },
  { flag: 'INTEGRATIONS_ENABLED', method: 'POST', path: '/api/v1/integrations/email_resend/test' },
  { flag: 'INTEGRATIONS_ENABLED', method: 'GET', path: '/api/v1/integrations/email_resend/history' },
  { flag: 'LOYALTY_ANALYTICS_ENABLED', method: 'GET', path: '/api/v1/loyalty-analytics/summary' },
  { flag: 'LOYALTY_PROMOTIONS_ENABLED', method: 'GET', path: '/api/v1/loyalty-promotions' },
  { flag: 'LOYALTY_PROMOTIONS_ENABLED', method: 'POST', path: '/api/v1/loyalty-promotions' },
  { flag: 'LOYALTY_PROMOTIONS_ENABLED', method: 'POST', path: '/api/v1/loyalty-promotions/00000000-0000-4000-8000-000000000000/activate' },
  { flag: 'COMMUNICATIONS_ENABLED', method: 'GET', path: '/api/v1/communications/campaigns' },
  { flag: 'COMMUNICATIONS_ENABLED', method: 'POST', path: '/api/v1/communications/campaigns/preview' },
  { flag: 'COMMUNICATIONS_ENABLED', method: 'POST', path: '/api/v1/communications/campaigns/estimate' },
  { flag: 'COMMUNICATIONS_ENABLED', method: 'GET', path: '/api/v1/customer-communications/consent' },
];

/** The only binding the shared middleware needs before routing; a permissive stub so the flag gate is what is under test. */
const RATE = { limit: async () => ({ success: true }) };

async function call(method: string, path: string, env: Record<string, string>) {
  const init: RequestInit = { method, headers: { 'content-type': 'application/json' } };
  if (method !== 'GET') init.body = '{}';
  return app.fetch(new Request(`https://api.test${path}`, init), { API_RATE_LIMITER: RATE, ...env } as never, { waitUntil() {}, passThroughOnException() {} } as never);
}

describe('CCP feature flags are dark by default', () => {
  for (const { flag, method, path } of PATHS) {
    it(`${method} ${path} is a generic 404 with an empty env`, async () => {
      const res = await call(method, path, {});
      expect(res.status).toBe(404);
    });
    it(`${method} ${path} stays dark when ${flag} is not exactly "true"`, async () => {
      for (const v of ['false', 'TRUE', '1', 'yes', '']) {
        const res = await call(method, path, { [flag]: v });
        expect(res.status).toBe(404);
      }
    });
  }
  it('the dark response is identical across features (no feature fingerprint)', async () => {
    const bodies = new Set<string>();
    for (const { method, path } of PATHS) bodies.add(JSON.stringify((await (await call(method, path, {})).json() as { error?: { message?: string } }).error?.message));
    expect(bodies.size).toBe(1);
  });
});

/**
 * CONT-23 adversarial acceptance: switching a flag ON must not open anything. With the exact flag value but NO credentials, or a forged one, every CCP route
 * answers a clean 4xx (never 200, never a 5xx that could leak internals) and the body carries no stack trace or secret-looking detail.
 */
const ON_PATHS = PATHS;
describe('CCP routes fail closed when the flag is on but the caller is unauthenticated', () => {
  const FORGED = [{}, { authorization: 'Bearer not-a-real-token' }, { authorization: 'Bearer ' }, { cookie: 'session=forged' }, { 'x-business-id': '00000000-0000-4000-8000-000000000000' }];
  for (const { flag, method, path } of ON_PATHS) {
    it(`${method} ${path} refuses anonymous and forged callers with the flag on`, async () => {
      for (const headers of FORGED) {
        const init: RequestInit = { method, headers: { 'content-type': 'application/json', ...headers } };
        if (method !== 'GET') init.body = '{}';
        const res = await app.fetch(new Request(`https://api.test${path}`, init), { API_RATE_LIMITER: RATE, [flag]: 'true' } as never, { waitUntil() {}, passThroughOnException() {} } as never);
        expect([401, 403]).toContain(res.status);
        const text = await res.text();
        expect(text).not.toMatch(/\bat \S+ \(|node_modules|stack|ECONN|password|secret/i);
      }
    });
  }
});

describe('the kiosk check-in refuses forged terminal credentials even when fully configured', () => {
  it('answers 401 for missing and forged credentials and never reaches the database', async () => {
    const env = { API_RATE_LIMITER: RATE, KIOSK_ENABLED: 'true', KIOSK_CREDENTIAL_PEPPER: 'p'.repeat(40) } as never;
    for (const headers of [{}, { authorization: 'Bearer forged' }, { 'x-kiosk-credential': 'forged' }]) {
      const res = await app.fetch(new Request('https://api.test/api/v1/kiosk/checkin', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: '{"customerQr":"x"}' }), env, { waitUntil() {}, passThroughOnException() {} } as never);
      expect(res.status).toBe(401);
    }
  });
});
