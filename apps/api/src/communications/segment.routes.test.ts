import { describe, it, expect, vi } from 'vitest';
import { Hono } from 'hono';
import type { Bindings } from '../config/env';

/** NGMP-04: the saved-segment routes sit behind the same communications control and authentication as campaigns. Nothing reaches the database. */
const mocks = vi.hoisted(() => ({ createDb: vi.fn() }));
vi.mock('../db/client', () => ({ createDb: mocks.createDb }));

const { communicationRoutes } = await import('./communication.routes');
const { errorHandler } = await import('../lib/error-handler');
const app = new Hono<{ Bindings: Bindings }>();
app.route('/api/v1/communications', communicationRoutes);
app.onError(errorHandler);
const ID = '33333333-3333-4333-8333-333333333333';
const body = { name: 'Regulars', rules: [{ field: 'visitCount', op: 'gte', value: 5 }] };
const calls: Array<[string, string, unknown?]> = [
  ['GET', '/segments'], ['POST', '/segments/preview', body], ['POST', '/segments', body], ['PUT', `/segments/${ID}`, body], ['POST', `/segments/${ID}/archive`],
];
const hit = (method: string, path: string, b: unknown, flag: string | undefined) => app.request(`/api/v1/communications${path}`, {
  method, headers: { 'content-type': 'application/json' }, ...(b === undefined ? {} : { body: JSON.stringify(b) }),
}, { ENVIRONMENT: 'production', JWT_ACCESS_SECRET: 'test-only-access-secret-not-a-real-value', COMMUNICATIONS_ENABLED: flag, HYPERDRIVE: { connectionString: 'postgresql://unused' } } as unknown as Bindings, { waitUntil: vi.fn(), passThroughException: vi.fn() } as never);

describe('business saved segment routes (NGMP-04)', () => {
  it.each(calls)('%s %s: a generic 404 while the communications control is not exactly "true", and 401 without a token once it is', async (method, path, b) => {
    for (const flag of [undefined, 'false', 'TRUE', '1']) expect((await hit(method, path, b, flag)).status).toBe(404);
    expect((await hit(method, path, b, 'true')).status).toBe(401);
    expect(mocks.createDb).not.toHaveBeenCalled();
  });
});
