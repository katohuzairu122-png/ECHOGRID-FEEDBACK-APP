import { describe, expect, it } from 'vitest';
import app from '../../index';

/** D12-MASTER-R02: every restricted-family and transition path is dark by default: a generic 404 BEFORE authentication, per its OWN control. */
const PATHS: { flag: string; method: string; path: string }[] = [
  { flag: 'LOYALTY_TRANSITIONS_ENABLED', method: 'GET', path: '/api/v1/loyalty-transitions' },
  { flag: 'LOYALTY_TRANSITIONS_ENABLED', method: 'POST', path: '/api/v1/loyalty-transitions/preview' },
  { flag: 'LOYALTY_TRANSITIONS_ENABLED', method: 'POST', path: '/api/v1/loyalty-transitions/00000000-0000-4000-8000-000000000000/execute' },
  { flag: 'REFERRAL_LOYALTY_ENABLED', method: 'GET', path: '/api/v1/loyalty-referrals' },
  { flag: 'REFERRAL_LOYALTY_ENABLED', method: 'POST', path: '/api/v1/loyalty-referrals/attribute' },
  { flag: 'CASHBACK_LOYALTY_ENABLED', method: 'GET', path: '/api/v1/loyalty-cashback/liability' },
  { flag: 'CASHBACK_LOYALTY_ENABLED', method: 'POST', path: '/api/v1/loyalty-cashback/redeem' },
  { flag: 'SUBSCRIPTION_LOYALTY_ENABLED', method: 'GET', path: '/api/v1/loyalty-memberships/plans' },
  { flag: 'SUBSCRIPTION_LOYALTY_ENABLED', method: 'POST', path: '/api/v1/loyalty-memberships' },
  { flag: 'COALITION_LOYALTY_ENABLED', method: 'GET', path: '/api/v1/loyalty-coalitions' },
  { flag: 'COALITION_LOYALTY_ENABLED', method: 'POST', path: '/api/v1/loyalty-coalitions/00000000-0000-4000-8000-000000000000/allocate' },
  { flag: 'REFERRAL_LOYALTY_ENABLED', method: 'GET', path: '/api/v1/loyalty-families/referral' },
  { flag: 'CASHBACK_LOYALTY_ENABLED', method: 'PUT', path: '/api/v1/loyalty-families/cashback' },
  { flag: 'SUBSCRIPTION_LOYALTY_ENABLED', method: 'POST', path: '/api/v1/loyalty-families/subscription/activate' },
  { flag: 'COALITION_LOYALTY_ENABLED', method: 'POST', path: '/api/v1/loyalty-families/coalition/pause' },
];
const RATE = { limit: async () => ({ success: true }) };
const call = (method: string, path: string, env: Record<string, string>) =>
  app.fetch(new Request(`https://api.test${path}`, { method, headers: { 'content-type': 'application/json' }, ...(method === 'GET' ? {} : { body: '{}' }) }), { API_RATE_LIMITER: RATE, ...env } as never, { waitUntil() {}, passThroughOnException() {} } as never);

describe('restricted family and transition controls', () => {
  it.each(PATHS)('$method $path is a generic 404 with an empty environment', async ({ method, path }) => {
    expect((await call(method, path, {})).status).toBe(404);
  });
  it.each(PATHS)('$method $path stays 404 for a value other than the exact string true', async ({ method, path, flag }) => {
    expect((await call(method, path, { [flag]: 'TRUE' })).status).toBe(404);
    expect((await call(method, path, { [flag]: '1' })).status).toBe(404);
  });
  it.each(PATHS)('$method $path with only ANOTHER family control on is still 404 (independent controls)', async ({ method, path, flag }) => {
    const other = PATHS.find((p) => p.flag !== flag)!.flag;
    expect((await call(method, path, { [other]: 'true' })).status).toBe(404);
  });
  it.each(PATHS)('$method $path with its own control on reaches authentication (401), never data', async ({ method, path, flag }) => {
    expect((await call(method, path, { [flag]: 'true' })).status).toBe(401);
  });
});
