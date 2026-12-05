import { describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import { AppError } from '../lib/errors';

const holds = vi.hoisted(() => ({ perms: new Set<string>(['feedback:manage']), wide: true }));
vi.mock('../middleware/authenticate', () => ({
  authenticate: async (c: { set: (k: string, v: unknown) => void }, next: () => Promise<void>) => { c.set('userId', 'u1'); await next(); },
}));
vi.mock('../middleware/tenant-context', () => ({
  resolveTenantContext: async (c: { set: (k: string, v: unknown) => void }, next: () => Promise<void>) => { c.set('businessId', '33333333-3333-4333-8333-333333333333'); c.set('permissions', holds.perms); c.set('businessWideAccess', holds.wide); await next(); },
}));
vi.mock('../middleware/require-business-wide-access', () => ({
  requireBusinessWideAccess: async (c: { get: (k: string) => unknown }, next: () => Promise<void>) => { if (!c.get('businessWideAccess')) throw new AppError('no', 403, 'BRANCH_ACCESS_DENIED'); await next(); },
}));
vi.mock('../middleware/require-permission', () => ({
  requireAnyPermission: (keys: string[]) => async (c: { get: (k: string) => Set<string> }, next: () => Promise<void>) => { if (!keys.some((k) => c.get('permissions').has(k))) throw new AppError('no', 403, 'PERMISSION_DENIED'); await next(); },
}));
import { createReviewResponseRoutes } from './community-review-responses.routes';

const BIZ = '33333333-3333-4333-8333-333333333333';
const H = 'A'.repeat(22);
function app(enabled: boolean) {
  const service = {
    list: vi.fn(async () => ({ items: [], nextCursor: null })), respond: vi.fn(async () => ({ handle: H })),
    edit: vi.fn(async () => ({ edited: true })), withdraw: vi.fn(async () => ({ withdrawn: true })),
  };
  const a = new Hono();
  a.onError((e, c) => (e instanceof AppError ? c.json({ code: e.code }, e.status as 404) : c.json({ code: 'X' }, 500)));
  a.route('/b', createReviewResponseRoutes({ isEnabled: () => enabled, open: async () => ({ service: service as never }) }));
  return { a, service };
}
const call = (a: Hono, method: string, path: string, body?: unknown) =>
  a.fetch(new Request(`https://t/b${path}`, { method, body: body && method !== 'GET' ? JSON.stringify(body) : null, headers: { 'content-type': 'application/json' } }), {} as never, {} as never);

describe('review response routes', () => {
  it('404 while the control is off, before any auth or service call', async () => {
    const { a, service } = app(false);
    for (const [m, p] of [['GET', ''], ['POST', `/${H}/response`], ['PATCH', `/responses/${H}`], ['DELETE', `/responses/${H}`]] as Array<[string, string]>) expect((await call(a, m, p, { body: 'x' })).status).toBe(404);
    expect(service.respond).not.toHaveBeenCalled();
  });
  it('uses the tenant business id and acting user, never body fields', async () => {
    holds.perms = new Set(['feedback:manage']); holds.wide = true;
    const { a, service } = app(true);
    expect((await call(a, 'POST', `/${H}/response`, { body: 'Thanks' })).status).toBe(201);
    expect(service.respond).toHaveBeenCalledWith(BIZ, 'u1', H, { body: 'Thanks' });
    expect((await call(a, 'POST', `/${H}/response`, { body: 'x', businessId: 'other' })).status).toBe(400);
    expect((await call(a, 'PATCH', `/responses/${H}`, { body: 'Edit' })).status).toBe(200);
    expect(service.edit).toHaveBeenCalledWith(BIZ, H, { body: 'Edit' });
    expect((await call(a, 'DELETE', `/responses/${H}`)).status).toBe(200);
    expect((await call(a, 'GET', '?unanswered=true')).status).toBe(200);
    expect((await call(a, 'GET', '?unanswered=maybe')).status).toBe(400);
  });
  it('refuses staff without the permission and branch-scoped identities; no route exists to alter a review', async () => {
    const { a, service } = app(true);
    holds.perms = new Set(['loyalty:serve']); expect((await call(a, 'POST', `/${H}/response`, { body: 'x' })).status).toBe(403);
    holds.perms = new Set(['feedback:manage']); holds.wide = false; expect((await call(a, 'POST', `/${H}/response`, { body: 'x' })).status).toBe(403);
    holds.wide = true;
    for (const [m, p] of [['PATCH', `/${H}`], ['DELETE', `/${H}`], ['PUT', `/${H}`]] as Array<[string, string]>) expect((await call(a, m, p, { rating: 5 })).status).toBe(404);
    expect(service.respond).not.toHaveBeenCalled();
  });
});
