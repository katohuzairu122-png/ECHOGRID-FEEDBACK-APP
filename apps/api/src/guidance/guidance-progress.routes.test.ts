import { describe, expect, it, vi } from 'vitest';
import type { Bindings } from '../config/env';

const opened = vi.hoisted(() => ({ count: 0 }));
vi.mock('../db/client', () => ({ createDb: vi.fn(async () => { opened.count += 1; return { db: {}, close: async () => {} }; }) }));
vi.mock('../middleware/rate-limit', () => ({
  rateLimit: () => async (_c: unknown, next: () => Promise<void>) => next(),
  globalApiRateLimit: () => async (_c: unknown, next: () => Promise<void>) => next(),
  rateLimitByCustomer: () => async (_c: unknown, next: () => Promise<void>) => next(),
  staffLoginRateLimit: () => async (_c: unknown, next: () => Promise<void>) => next(),
  signupRateLimit: () => async (_c: unknown, next: () => Promise<void>) => next(),
  passwordResetRequestRateLimit: () => async (_c: unknown, next: () => Promise<void>) => next(),
  passwordResetConfirmRateLimit: () => async (_c: unknown, next: () => Promise<void>) => next(),
  passwordChangeRateLimit: () => async (_c: unknown, next: () => Promise<void>) => next(),
  cashierAuthRateLimit: () => async (_c: unknown, next: () => Promise<void>) => next(),
  managedCashierLoginRateLimit: () => async (_c: unknown, next: () => Promise<void>) => next(),
  adminReauthRateLimit: () => async (_c: unknown, next: () => Promise<void>) => next(),
  anonymousReportRateLimit: () => async (_c: unknown, next: () => Promise<void>) => next(),
}));
vi.mock('../middleware/audit', () => ({ auditTrail: async (_c: unknown, next: () => Promise<void>) => next() }));

import worker from '../index';

const env = { CUSTOMER_JWT_SECRET: 'customer-test-secret', JWT_ACCESS_SECRET: 'staff-test-secret', PUBLIC_RATE_LIMITER: { limit: async () => ({ success: true }) } } as unknown as Bindings;
const ctx = { waitUntil: vi.fn(), passThroughOnException: vi.fn() } as unknown as ExecutionContext;
const body = JSON.stringify({ state: { version: 2, activation: { paused: false, lastStep: 0 }, tutorials: {}, suggestions: true, offered: [] }, baseRevision: null });

describe('UGS-02 guidance progress routes', () => {
  it.each(['/api/v1/staff-guidance-progress', '/api/v1/customer-guidance-progress'])('%s requires a session before any database access', async (path) => {
    opened.count = 0;
    for (const method of ['GET', 'PUT']) {
      const res = await worker.fetch(new Request('https://api.test' + path, { method, headers: { 'content-type': 'application/json' }, ...(method === 'PUT' ? { body } : {}) }), env, ctx);
      expect(res.status).toBe(401);
    }
    expect(opened.count).toBe(0);
  });
});
