import { describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import { AppError } from '../lib/errors';

vi.mock('../middleware/customer-authenticate', () => ({
  customerAuthenticate: async (c: { set: (k: string, v: string) => void }, next: () => Promise<void>) => { c.set('customerId', '11111111-1111-4111-8111-111111111111'); await next(); },
}));
vi.mock('../middleware/rate-limit', () => ({ rateLimitByCustomer: () => async (_c: unknown, next: () => Promise<void>) => { await next(); } }));
import { createReviewRoutes } from './community-reviews.routes';

const ME = '11111111-1111-4111-8111-111111111111';
const PURCHASE = '22222222-2222-4222-8222-222222222222';
const H = 'A'.repeat(22);
function app(enabled: boolean) {
  const reviews = {
    eligiblePurchases: vi.fn(async () => []), create: vi.fn(async () => ({ handle: H })),
    listForBusiness: vi.fn(async () => ({ summary: { count: 0, average: null }, items: [], nextCursor: null })),
    listForCustomer: vi.fn(async () => ({ items: [], nextCursor: null })),
    edit: vi.fn(async () => ({ edited: true })), withdraw: vi.fn(async () => ({ withdrawn: true })),
  };
  const reports = { report: vi.fn(async () => ({ reported: true })) };
  const routes = createReviewRoutes({ isEnabled: () => enabled, assertVerifiedPhone: async () => undefined, open: async () => ({ reviews: reviews as never, reports: reports as never }) });
  const a = new Hono();
  a.onError((e, c) => (e instanceof AppError ? c.json({ code: e.code }, e.status as 404) : c.json({ code: 'X' }, 500)));
  a.route('/r', routes);
  return { a, reviews, reports };
}
const call = (a: Hono, method: string, path: string, body?: unknown) =>
  a.fetch(new Request(`https://t/r${path}`, { method, body: body ? JSON.stringify(body) : null, headers: { 'content-type': 'application/json' } }), {} as never, {} as never);
const valid = { purchaseId: PURCHASE, rating: 5, body: 'Lovely coffee' };

describe('review routes', () => {
  it('every route is a generic 404 while COMMUNITY_REVIEWS_ENABLED is off', async () => {
    const { a, reviews } = app(false);
    for (const [m, p] of [['GET', '/eligible'], ['POST', ''], ['GET', `/businesses/${H}`], ['GET', `/customers/${ME}`], ['PATCH', `/${H}`], ['DELETE', `/${H}`], ['POST', `/${H}/reports`]] as Array<[string, string]>) {
      expect((await call(a, m, p, m === 'POST' || m === 'PATCH' ? valid : undefined)).status, `${m} ${p}`).toBe(404);
    }
    expect(reviews.create).not.toHaveBeenCalled();
  });
  it('acts only as the session customer', async () => {
    const { a, reviews, reports } = app(true);
    expect((await call(a, 'POST', '', valid)).status).toBe(201);
    expect(reviews.create).toHaveBeenCalledWith(ME, valid);
    expect((await call(a, 'PATCH', `/${H}`, { rating: 4 })).status).toBe(200);
    expect(reviews.edit).toHaveBeenCalledWith(ME, H, { rating: 4 });
    expect((await call(a, 'DELETE', `/${H}`)).status).toBe(200);
    expect((await call(a, 'GET', `/businesses/${H}`)).status).toBe(200);
    expect((await call(a, 'POST', `/${H}/reports`, { reasonCode: 'spam_or_duplicate' })).status).toBe(201);
    expect(reports.report).toHaveBeenCalledWith(ME, { kind: 'review', handle: H, reasonCode: 'spam_or_duplicate' });
  });
  it('rejects identity or amount injection, bad ratings and html', async () => {
    const { a, reviews } = app(true);
    for (const bad of [{ ...valid, customerId: ME }, { ...valid, businessId: ME }, { ...valid, amount: 10 }, { ...valid, rating: 0 }, { ...valid, rating: 6 }, { ...valid, rating: 4.5 }, { ...valid, body: '<b>x</b>' }, { rating: 5 }, { ...valid, purchaseId: 'not-a-uuid' }]) {
      expect((await call(a, 'POST', '', bad)).status).toBe(400);
    }
    expect((await call(a, 'PATCH', `/${H}`, {})).status).toBe(400);
    expect(reviews.create).not.toHaveBeenCalled();
  });
});
