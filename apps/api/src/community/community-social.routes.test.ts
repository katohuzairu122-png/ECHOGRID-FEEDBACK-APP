import { describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import { AppError } from '../lib/errors';

vi.mock('../middleware/customer-authenticate', () => ({
  customerAuthenticate: async (c: { set: (k: string, v: string) => void }, next: () => Promise<void>) => { c.set('customerId', '11111111-1111-4111-8111-111111111111'); await next(); },
}));
vi.mock('../middleware/rate-limit', () => ({ rateLimitByCustomer: () => async (_c: unknown, next: () => Promise<void>) => { await next(); } }));
import { createCommunitySocialRoutes } from './community-social.routes';

const T = '22222222-2222-4222-8222-222222222222';
function app(open: string[]) {
  const service = {
    getOwn: vi.fn(async () => ({ displayName: null })), upsertOwn: vi.fn(async () => ({})), search: vi.fn(async () => ({ items: [], nextCursor: null })),
    suggestions: vi.fn(async () => ({ items: [], nextCursor: null })), getProfile: vi.fn(async () => ({})), follow: vi.fn(async () => ({ following: true })),
    unfollow: vi.fn(async () => ({ following: false })), block: vi.fn(async () => ({ blocked: true })), unblock: vi.fn(async () => ({ blocked: false })),
  };
  const routes = createCommunitySocialRoutes({ isEnabled: (_e, a) => open.includes(a), assertVerifiedPhone: async () => undefined, open: async () => ({ service: service as never }) });
  const a = new Hono();
  a.onError((e, c) => (e instanceof AppError ? c.json({ code: e.code }, e.status as 404) : c.json({ code: 'X' }, 500)));
  a.route('/s', routes);
  return { a, service };
}
const call = (a: Hono, method: string, path?: string, body?: unknown) => a.fetch(new Request(`https://t/s${path ?? ""}`, { method, body: body ? JSON.stringify(body) : null, headers: { 'content-type': 'application/json' } }), {} as never, {} as never);

describe('community social routes', () => {
  it('every route is a generic 404 while its control is off', async () => {
    const { a, service } = app([]);
    for (const [m, p] of [['GET', '/profile'], ['PUT', '/profile'], ['GET', '/search?q=ab'], ['GET', '/suggestions'], ['GET', `/profiles/${T}`], ['PUT', `/follows/${T}`], ['DELETE', `/follows/${T}`], ['PUT', `/blocks/${T}`], ['DELETE', `/blocks/${T}`]] as Array<[string, string]>) {
      expect((await call(a, m, p, m === 'PUT' ? { displayName: 'x' } : undefined)).status).toBe(404);
    }
    expect(service.follow).not.toHaveBeenCalled();
  });
  it('capabilities are independent: discovery on does not open following', async () => {
    const { a } = app(['profiles_discovery']);
    expect((await call(a, 'GET', '/suggestions')).status).toBe(200);
    expect((await call(a, 'PUT', `/follows/${T}`)).status).toBe(404);
    expect((await call(a, 'PUT', `/blocks/${T}`)).status).toBe(200);
  });
  it('validates input and rejects client-supplied identity or contact fields', async () => {
    const { a, service } = app(['profiles_discovery', 'customer_following']);
    expect((await call(a, 'PUT', '/profile', { displayName: 'x', customerId: T })).status).toBe(400);
    expect((await call(a, 'PUT', '/profile', { displayName: 'x', phone: '+1' })).status).toBe(400);
    expect((await call(a, 'GET', '/search?q=ab&junk=1')).status).toBe(400);
    expect((await call(a, 'PUT', '/follows/not-a-uuid')).status).toBe(404);
    expect((await call(a, 'PUT', `/follows/${T}`)).status).toBe(200);
    expect(service.follow).toHaveBeenCalledWith('11111111-1111-4111-8111-111111111111', T);
  });
  it('exposes no message route', async () => {
    const { a } = app(['profiles_discovery', 'customer_following', 'customer_posts', 'interactions']);
    for (const p of ['/messages', `/messages/${T}`, `/profiles/${T}/message`, '/conversations']) {
      expect([404, 405]).toContain((await call(a, 'POST', p, {})).status);
    }
  });
});
