import { describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import { AppError } from '../lib/errors';

vi.mock('../middleware/customer-authenticate', () => ({
  customerAuthenticate: async (c: { set: (k: string, v: string) => void }, next: () => Promise<void>) => { c.set('customerId', '11111111-1111-4111-8111-111111111111'); await next(); },
}));
vi.mock('../middleware/rate-limit', () => ({ rateLimitByCustomer: () => async (_c: unknown, next: () => Promise<void>) => { await next(); } }));
import { createCustomerPostRoutes } from './community-customer-posts.routes';

const ME = '11111111-1111-4111-8111-111111111111';
const H = 'A'.repeat(22);
function app(enabled: boolean) {
  const service = {
    create: vi.fn(async () => ({ handle: H, state: 'pending' })), listOwn: vi.fn(async () => []),
    edit: vi.fn(async () => ({ handle: H, state: 'pending_revision' })), withdraw: vi.fn(async () => ({ withdrawn: true })),
  };
  const routes = createCustomerPostRoutes({ isEnabled: () => enabled, assertVerifiedPhone: async () => undefined, open: async () => ({ service: service as never }) });
  const a = new Hono();
  a.onError((e, c) => (e instanceof AppError ? c.json({ code: e.code }, e.status as 404) : c.json({ code: 'X' }, 500)));
  a.route('/p', routes);
  return { a, service };
}
const call = (a: Hono, method: string, path: string, body?: unknown) =>
  a.fetch(new Request(`https://t/p${path}`, { method, body: body ? JSON.stringify(body) : null, headers: { 'content-type': 'application/json' } }), {} as never, {} as never);
const valid = { kind: 'status', body: 'Hello', contentLocale: 'en' };

describe('customer post routes', () => {
  it('every route is a generic 404 while the control is off', async () => {
    const { a, service } = app(false);
    for (const [m, p] of [['POST', ''], ['GET', '/mine'], ['PATCH', `/${H}`], ['DELETE', `/${H}`]] as Array<[string, string]>) {
      expect((await call(a, m, p, m === 'GET' || m === 'DELETE' ? undefined : valid)).status).toBe(404);
    }
    expect(service.create).not.toHaveBeenCalled();
  });
  it('creates, edits, lists and withdraws as the session customer only', async () => {
    const { a, service } = app(true);
    expect((await call(a, 'POST', '', valid)).status).toBe(201);
    expect(service.create).toHaveBeenCalledWith(ME, valid);
    expect((await call(a, 'PATCH', `/${H}`, { body: 'Edited' })).status).toBe(200);
    expect(service.edit).toHaveBeenCalledWith(ME, H, { body: 'Edited' });
    expect((await call(a, 'GET', '/mine')).status).toBe(200);
    expect((await call(a, 'DELETE', `/${H}`)).status).toBe(200);
    expect(service.withdraw).toHaveBeenCalledWith(ME, H);
  });
  it('rejects client-supplied identity, unknown kinds, html and empty bodies', async () => {
    const { a, service } = app(true);
    for (const bad of [{ ...valid, authorCustomerId: ME }, { ...valid, customerId: ME }, { ...valid, kind: 'direct_message' }, { ...valid, body: '<b>x</b>' }, { ...valid, body: '   ' }, { ...valid, contentLocale: 'xx' }]) {
      expect((await call(a, 'POST', '', bad)).status).toBe(400);
    }
    expect(service.create).not.toHaveBeenCalled();
  });
});
