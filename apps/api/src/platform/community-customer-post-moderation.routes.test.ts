import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import type { Bindings } from '../config/env';
import { signAccessToken } from '../auth/jwt';
import type { PlatformRole } from '../db/schema/users';
import { errorHandler } from '../lib/error-handler';

const adminId = '11111111-1111-4111-8111-111111111111';
const secret = 'test-only-community-post-moderation';
const base = '/api/v1/platform/community-posts';
const state = vi.hoisted(() => ({ role: 'admin' as PlatformRole, findById: vi.fn(), calls: [] as string[] }));
vi.mock('../db/client', () => ({ createDb: async () => ({ db: {}, close: async () => undefined }) }));
vi.mock('../repositories', () => ({ createRepositories: () => ({ users: { findById: state.findById } }) }));
import { createCustomerPostModerationRoutes } from './community-customer-post-moderation.routes';

const service = {
  queue: async (o?: unknown) => { state.calls.push(`queue:${JSON.stringify(o)}`); return []; },
  published: async (o?: unknown) => { state.calls.push(`published:${JSON.stringify(o)}`); return []; },
  decide: async (...a: unknown[]) => { state.calls.push(`decide:${JSON.stringify(a)}`); return { decided: true }; },
  remove: async (h: string) => { state.calls.push(`remove:${h}`); return { removed: true }; },
};
const reports = {
  queue: async (o?: unknown) => { state.calls.push(`reports:${JSON.stringify(o)}`); return []; },
  resolve: async (...a: unknown[]) => { state.calls.push(`resolve:${JSON.stringify(a)}`); return { resolved: true }; },
};
const env = (flag: string | null) => ({ JWT_ACCESS_SECRET: secret, ...(flag !== null ? { NETWORK_FEED_ENABLED: 'true', COMMUNITY_CUSTOMER_POSTS_ENABLED: flag } : {}) }) as unknown as Bindings;
const ctx = { waitUntil: vi.fn(), passThroughOnException: vi.fn() } as unknown as ExecutionContext;
const H = 'A'.repeat(22);
const ROUTES: Array<[string, string, string | undefined]> = [
  ['GET', '/queue', undefined],
  ['GET', '/posts', undefined],
  ['POST', '/revisions/22222222-2222-4222-8222-222222222222/decision', JSON.stringify({ approve: true })],
  ['POST', `/posts/${H}/remove`, undefined],
  ['GET', '/reports', undefined],
  ['POST', '/reports/22222222-2222-4222-8222-222222222222/resolution', JSON.stringify({ action: 'remove' })],
];
let token: string;
async function call(method: string, path: string, body?: string, flag: string | null = 'true') {
  const a = new Hono<{ Bindings: Bindings }>();
  a.onError(errorHandler);
  a.route(base, createCustomerPostModerationRoutes({ open: async () => ({ service: service as never, reports: reports as never, release: () => undefined }) }));
  return a.request(base + path, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, ...(body ? { body } : {}) }, env(flag), ctx);
}

describe('platform customer-post moderation routes', () => {
  beforeEach(async () => {
    state.role = 'admin'; state.calls = [];
    state.findById.mockReset().mockImplementation(async (id: string) => ({ id, status: 'active', platformRole: state.role }));
    token = await signAccessToken(adminId, secret);
  });
  it.each(ROUTES)('%s %s is a generic 404 while the control is off, before authentication', async (m, p, b) => {
    for (const flag of [null, 'false', 'TRUE', '1']) expect((await call(m, p, b, flag)).status).toBe(404);
    expect(state.findById).not.toHaveBeenCalled();
    expect(state.calls).toEqual([]);
  });
  it.each(ROUTES)('%s %s refuses support and billing', async (m, p, b) => {
    for (const role of ['support', 'billing'] as const) { state.role = role; expect((await call(m, p, b)).status).toBe(403); }
    expect(state.calls).toEqual([]);
  });
  it.each(ROUTES)('%s %s works for a platform admin', async (m, p, b) => {
    expect((await call(m, p, b)).status).toBe(200);
    expect(state.calls.length).toBe(1);
  });
  it('report resolutions use the admin as moderator and accept only remove or dismiss', async () => {
    await call('POST', '/reports/22222222-2222-4222-8222-222222222222/resolution', JSON.stringify({ action: 'dismiss' }));
    expect(state.calls[0]).toContain(adminId);
    state.calls = [];
    for (const bad of [{ action: 'ban' }, { action: 'remove', moderatorId: 'x' }, {}]) {
      expect((await call('POST', '/reports/22222222-2222-4222-8222-222222222222/resolution', JSON.stringify(bad))).status).toBe(400);
    }
    expect(state.calls).toEqual([]);
  });
  it('uses the authenticated admin as moderator and validates decisions', async () => {
    await call('POST', '/revisions/22222222-2222-4222-8222-222222222222/decision', JSON.stringify({ approve: false, reasonCode: 'spam_or_duplicate' }));
    expect(state.calls[0]).toContain(adminId);
    state.calls = [];
    for (const bad of [{ approve: false }, { approve: false, reasonCode: 'nonsense' }, { approve: true, reasonCode: 'spam_or_duplicate' }, { approve: true, moderatorId: 'x' }, {}]) {
      expect((await call('POST', '/revisions/22222222-2222-4222-8222-222222222222/decision', JSON.stringify(bad))).status).toBe(400);
    }
    expect(state.calls).toEqual([]);
  });
  it('paginates and filters the three read endpoints, and refuses invalid query values before any read', async () => {
    expect((await call('GET', '/queue?limit=10&offset=20&locale=ar')).status).toBe(200);
    expect((await call('GET', '/posts?limit=5')).status).toBe(200);
    expect((await call('GET', '/reports?kind=comment&limit=50')).status).toBe(200);
    expect(state.calls).toEqual([
      'queue:{"limit":10,"offset":20,"locale":"ar"}',
      'published:{"limit":5,"offset":0}',
      'reports:{"limit":50,"offset":0,"kind":"comment"}',
    ]);
    state.calls = [];
    for (const bad of ['/queue?limit=0', '/queue?limit=51', '/queue?offset=-1', '/queue?locale=EN_us;drop', '/posts?limit=abc', '/reports?kind=other']) {
      expect((await call('GET', bad)).status, bad).toBe(400);
    }
    expect(state.calls).toEqual([]);
  });
});
