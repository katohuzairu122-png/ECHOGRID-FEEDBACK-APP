import { describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import { AppError } from '../lib/errors';

vi.mock('../middleware/customer-authenticate', () => ({
  customerAuthenticate: async (c: { set: (k: string, v: string) => void }, next: () => Promise<void>) => { c.set('customerId', '11111111-1111-4111-8111-111111111111'); await next(); },
}));
vi.mock('../middleware/rate-limit', () => ({ rateLimitByCustomer: () => async (_c: unknown, next: () => Promise<void>) => { await next(); } }));
import { createInteractionRoutes } from './community-interactions.routes';

const ME = '11111111-1111-4111-8111-111111111111';
const H = 'A'.repeat(22);
function app(enabled: boolean) {
  const likes = { like: vi.fn(async () => ({ liked: true, likeCount: 1 })), unlike: vi.fn(async () => ({ liked: false, likeCount: 0 })) };
  const a = new Hono();
  a.onError((e, c) => (e instanceof AppError ? c.json({ code: e.code }, e.status as 404) : c.json({ code: 'X' }, 500)));
  a.route('/i', createInteractionRoutes({ isEnabled: () => enabled, assertVerifiedPhone: async () => undefined, open: async () => ({ likes: likes as never }) }));
  return { a, likes };
}
const call = (a: Hono, method: string, path: string) => a.fetch(new Request(`https://t/i${path}`, { method }), {} as never, {} as never);

describe('community interaction routes', () => {
  it('is a generic 404 while COMMUNITY_INTERACTIONS_ENABLED is off', async () => {
    const { a, likes } = app(false);
    expect((await call(a, 'PUT', `/posts/${H}/like`)).status).toBe(404);
    expect((await call(a, 'DELETE', `/posts/${H}/like`)).status).toBe(404);
    expect(likes.like).not.toHaveBeenCalled();
  });
  it('likes and unlikes as the session customer only', async () => {
    const { a, likes } = app(true);
    expect((await call(a, 'PUT', `/posts/${H}/like`)).status).toBe(200);
    expect(likes.like).toHaveBeenCalledWith(ME, H);
    expect((await call(a, 'DELETE', `/posts/${H}/like`)).status).toBe(200);
    expect(likes.unlike).toHaveBeenCalledWith(ME, H);
  });
  it('exposes no other path and no message route', async () => {
    const { a } = app(true);
    for (const p of ['/messages', `/posts/${H}/message`, `/posts/${H}/like/extra`, '/inbox']) {
      expect([404, 405]).toContain((await call(a, 'POST', p)).status);
    }
  });
});
