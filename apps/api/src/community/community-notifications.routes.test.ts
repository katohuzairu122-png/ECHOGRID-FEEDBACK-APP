import { describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import { AppError } from '../lib/errors';

vi.mock('../middleware/customer-authenticate', () => ({
  customerAuthenticate: async (c: { set: (k: string, v: string) => void }, next: () => Promise<void>) => { c.set('customerId', '11111111-1111-4111-8111-111111111111'); await next(); },
}));
vi.mock('../middleware/rate-limit', () => ({ rateLimitByCustomer: () => async (_c: unknown, next: () => Promise<void>) => { await next(); } }));
import { createNotificationRoutes } from './community-notifications.routes';

const ME = '11111111-1111-4111-8111-111111111111';
const NID = '22222222-2222-4222-8222-222222222222';
const onErr = (a: Hono) => a.onError((e, c) => (e instanceof AppError ? c.json({ code: e.code }, e.status as 404) : c.json({ code: 'X' }, 500)));
const call = (a: Hono, method: string, path: string, body?: unknown) =>
  a.fetch(new Request(`https://t/n${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }) }), {} as never, {} as never);

describe('notification routes', () => {
  const svc = {
    list: vi.fn(async () => ({ items: [], nextCursor: null })), unreadCount: vi.fn(async () => ({ unread: 0 })), markRead: vi.fn(async () => ({ read: true })),
    markAllRead: vi.fn(async () => ({ read: true })), preferences: vi.fn(async () => ({ preferences: [] })), setPreference: vi.fn(async () => ({ kind: 'post_like', enabled: false })),
  };
  const build = (enabled: boolean) => { const a = new Hono(); onErr(a); a.route('/n', createNotificationRoutes({ isEnabled: () => enabled, assertVerifiedPhone: async () => undefined, open: async () => ({ service: svc as never }) })); return a; };
  it('404 while every social control is off; acts only as the session customer when on', async () => {
    const off = build(false);
    for (const [m, p] of [['GET', ''], ['GET', '/unread-count'], ['POST', '/read-all'], ['POST', `/${NID}/read`], ['GET', '/preferences']]) expect((await call(off, m!, p!)).status).toBe(404);
    expect(svc.list).not.toHaveBeenCalled();
    const on = build(true);
    expect((await call(on, 'GET', '?limit=5&unread=true')).status).toBe(200);
    expect(svc.list).toHaveBeenCalledWith(ME, { limit: 5, cursor: undefined, unreadOnly: true });
    expect((await call(on, 'POST', `/${NID}/read`)).status).toBe(200);
    expect(svc.markRead).toHaveBeenCalledWith(ME, NID);
    expect((await call(on, 'PUT', '/preferences/post_like', { enabled: false })).status).toBe(200);
    expect(svc.setPreference).toHaveBeenCalledWith(ME, 'post_like', { enabled: false });
  });
  it('rejects unknown query and unknown body fields', async () => {
    const on = build(true);
    expect((await call(on, 'GET', '?recipient=x')).status).toBe(400);
    expect((await call(on, 'GET', '?limit=500')).status).toBe(400);
    expect((await call(on, 'PUT', '/preferences/post_like', { enabled: true, customerId: 'x' })).status).toBe(400);
  });
});
