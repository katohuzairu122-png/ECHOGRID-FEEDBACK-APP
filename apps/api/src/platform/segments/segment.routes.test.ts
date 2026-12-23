import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Hono } from 'hono';
import type { Bindings } from '../../config/env';
import type { PlatformRole } from '../../db/schema/users';

/** NGMP-02 authorization matrix: real authenticate and requirePlatformRole; only the database layer is faked. */
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const SEGMENT_ID = '22222222-2222-4222-8222-222222222222';
const mocks = vi.hoisted(() => ({
  userFindById: vi.fn(async (_id: string) => undefined as unknown),
  execute: vi.fn(async (_q: unknown) => ({ rows: [{ n: 7 }] })),
  auditRecord: vi.fn(async () => undefined),
  close: vi.fn(async () => undefined),
}));
vi.mock('../../db/client', () => ({
  createDb: vi.fn(async () => ({ db: { execute: mocks.execute, select: () => ({ from: () => ({ orderBy: () => ({ limit: async () => [] }) }) }) }, close: mocks.close })),
}));
vi.mock('../../repositories', () => ({
  createRepositories: vi.fn(() => ({ users: { findById: mocks.userFindById }, auditLog: { record: mocks.auditRecord } })),
}));

const { platformSegmentRoutes } = await import('./segment.routes');
const { errorHandler } = await import('../../lib/error-handler');
const { signAccessToken } = await import('../../auth/jwt');
const SECRET = 'test-only-access-secret-not-a-real-value';
const env = { ENVIRONMENT: 'production', JWT_ACCESS_SECRET: SECRET, HYPERDRIVE: { connectionString: 'postgresql://unused' } } as unknown as Bindings;
const app = new Hono<{ Bindings: Bindings }>();
app.route('/api/v1/platform/segments', platformSegmentRoutes);
app.onError(errorHandler);

const asRole = (platformRole: PlatformRole | null) => mocks.userFindById.mockResolvedValue({ id: ADMIN_ID, status: 'active', platformRole });
async function call(path: string, init: { method?: string; body?: unknown; token?: string | null } = {}) {
  const token = init.token === undefined ? await signAccessToken(ADMIN_ID, SECRET) : init.token;
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  return app.request(`/api/v1/platform/segments${path}`, { method: init.method ?? 'GET', headers, ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }) }, env, { waitUntil: vi.fn(), passThroughOnException: vi.fn() } as unknown as ExecutionContext);
}
const rules = [{ field: 'status', op: 'eq', value: 'active' }];
const requests: Array<[string, string, unknown?]> = [
  ['GET', ''], ['POST', '/preview', { audience: 'business', rules }], ['POST', '', { audience: 'business', name: 'x', rules }],
  ['PUT', `/${SEGMENT_ID}`, { audience: 'business', name: 'x', rules }], ['POST', `/${SEGMENT_ID}/archive`], ['GET', `/${SEGMENT_ID}/count`],
];

beforeEach(() => { vi.clearAllMocks(); asRole('admin'); });

describe('platform segments routes (NGMP-02)', () => {
  it.each(requests)('%s %s: no token is 401; support, billing, no platform role and a customer-style non-admin are 403', async (method, path, body) => {
    expect((await call(path, { method, body, token: null })).status).toBe(401);
    for (const role of ['support', 'billing', null] as const) {
      asRole(role);
      expect((await call(path, { method, body })).status).toBe(403);
    }
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('an administrator can preview: a count is returned, suppressed below the threshold', async () => {
    mocks.execute.mockResolvedValueOnce({ rows: [{ n: 7 }] });
    const big = await call('/preview', { method: 'POST', body: { audience: 'business', rules } });
    expect(big.status).toBe(200);
    expect(((await big.json()) as { data: { count: number } }).data.count).toBe(7);
    mocks.execute.mockResolvedValueOnce({ rows: [{ n: 2 }] });
    const small = (await (await call('/preview', { method: 'POST', body: { audience: 'customer', rules } })).json()) as { data: { count: number | null; suppressed: boolean } };
    expect(small.data).toMatchObject({ count: null, suppressed: true });
  });

  it('rejects rules outside the allowlist and malformed ids before touching data', async () => {
    expect((await call('/preview', { method: 'POST', body: { audience: 'business', rules: [{ field: 'passwordHash', op: 'eq', value: 'x' }] } })).status).toBe(400);
    expect((await call('/not-a-uuid/count')).status).toBe(400);
    expect(mocks.execute).not.toHaveBeenCalled();
  });
});
