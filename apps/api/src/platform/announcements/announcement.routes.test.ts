import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Hono } from 'hono';
import type { Bindings } from '../../config/env';
import type { PlatformRole } from '../../db/schema/users';

/** NGMP-03 authorization matrix: real authenticate and requirePlatformRole; only the database layer is faked. */
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const ANN_ID = '33333333-3333-4333-8333-333333333333';
const mocks = vi.hoisted(() => ({
  userFindById: vi.fn(async (_id: string) => undefined as unknown),
  execute: vi.fn(async (_q: unknown) => ({ rows: [] as unknown[] })),
  auditRecord: vi.fn(async () => undefined),
  close: vi.fn(async () => undefined),
}));
vi.mock('../../db/client', () => ({
  createDb: vi.fn(async () => ({ db: { execute: mocks.execute, select: () => ({ from: () => ({ orderBy: () => ({ limit: async () => [] }) }) }) }, close: mocks.close })),
}));
vi.mock('../../repositories', () => ({
  createRepositories: vi.fn(() => ({ users: { findById: mocks.userFindById }, auditLog: { record: mocks.auditRecord } })),
}));

const { platformAnnouncementRoutes } = await import('./announcement.routes');
const { errorHandler } = await import('../../lib/error-handler');
const { signAccessToken } = await import('../../auth/jwt');
const SECRET = 'test-only-access-secret-not-a-real-value';
const baseEnv = { ENVIRONMENT: 'production', JWT_ACCESS_SECRET: SECRET, HYPERDRIVE: { connectionString: 'postgresql://unused' } } as unknown as Bindings;
const app = new Hono<{ Bindings: Bindings }>();
app.route('/api/v1/platform/announcements', platformAnnouncementRoutes);
app.onError(errorHandler);

const asRole = (platformRole: PlatformRole | null) => mocks.userFindById.mockResolvedValue({ id: ADMIN_ID, status: 'active', platformRole });
async function call(path: string, init: { method?: string; body?: unknown; token?: string | null; env?: Bindings } = {}) {
  const token = init.token === undefined ? await signAccessToken(ADMIN_ID, SECRET) : init.token;
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  return app.request(`/api/v1/platform/announcements${path}`, { method: init.method ?? 'GET', headers, ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }) }, init.env ?? baseEnv, { waitUntil: vi.fn(), passThroughException: vi.fn() } as never);
}
const input = { title: 'Scheduled maintenance', body: 'The platform will be read-only for ten minutes.', segmentId: null };
const requests: Array<[string, string, unknown?]> = [
  ['GET', ''], ['POST', '', input], ['PUT', `/${ANN_ID}`, input], ['GET', `/${ANN_ID}/audience`], ['POST', `/${ANN_ID}/publish`], ['POST', `/${ANN_ID}/withdraw`],
];

beforeEach(() => { vi.clearAllMocks(); asRole('admin'); });

describe('platform announcement routes (NGMP-03)', () => {
  it.each(requests)('%s %s: no token is 401; support, billing and no platform role are 403 and no data is touched', async (method, path, body) => {
    expect((await call(path, { method, body, token: null })).status).toBe(401);
    for (const role of ['support', 'billing', null] as const) {
      asRole(role);
      expect((await call(path, { method, body })).status).toBe(403);
    }
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('publishing is closed while the official direct-publishing control is not exactly "true", even for an administrator, and touches no data', async () => {
    for (const value of [undefined, 'false', 'TRUE', '1']) {
      const res = await call(`/${ANN_ID}/publish`, { method: 'POST', env: { ...baseEnv, NETWORK_OFFICIAL_DIRECT_PUBLISHING_ENABLED: value } as Bindings });
      expect(res.status).toBe(403);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe('OFFICIAL_DIRECT_PUBLISHING_DISABLED');
    }
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('rejects malformed ids and invalid announcements before touching data', async () => {
    expect((await call('/not-a-uuid/publish', { method: 'POST' })).status).toBe(400);
    expect((await call('', { method: 'POST', body: { title: 'x', body: 'y', segmentId: null } })).status).toBe(400);
    expect((await call('', { method: 'POST', body: { ...input, extra: 'field' } })).status).toBe(400);
    expect(mocks.execute).not.toHaveBeenCalled();
  });
});
