import { describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import { AppError } from '../lib/errors';

vi.mock('../middleware/customer-authenticate', () => ({
  customerAuthenticate: async (c: { set: (k: string, v: string) => void }, next: () => Promise<void>) => { c.set('customerId', '11111111-1111-4111-8111-111111111111'); await next(); },
}));
vi.mock('../middleware/rate-limit', () => ({ rateLimitByCustomer: () => async (_c: unknown, next: () => Promise<void>) => { await next(); } }));
import { createInteractionRoutes } from './community-interactions.routes';
import { COMMUNITY_TERMS_ACCEPTANCE_REQUIRED, isNewCommunityActivity } from './community-terms-pause';

const H = 'A'.repeat(22);

describe('isNewCommunityActivity', () => {
  it.each([
    ['POST', '/community/posts', true], ['PATCH', `/community/posts/${H}`, true], ['PUT', `/community/interactions/posts/${H}/like`, true],
    ['POST', `/community/interactions/posts/${H}/comments`, true], ['PUT', `/community/social/follows/${H}`, true], ['PUT', `/community/media/posts/${H}`, true],
    ['GET', '/community/posts/mine', false], ['DELETE', `/community/posts/${H}`, false], ['DELETE', `/community/interactions/posts/${H}/like`, false],
    ['POST', '/community/interactions/reports', false], ['POST', `/community/reviews/${H}/reports`, false], ['PUT', `/community/social/blocks/${H}`, false],
    ['PUT', '/community/social/profile', false],
  ])('%s %s -> %s', (method, path, expected) => { expect(isNewCommunityActivity(method, path)).toBe(expected); });
});

describe('paused member on the interaction routes', () => {
  const paused = new AppError('accept', 403, COMMUNITY_TERMS_ACCEPTANCE_REQUIRED);
  const likes = { like: vi.fn(async () => ({})), unlike: vi.fn(async () => ({})) };
  const comments = { create: vi.fn(async () => ({})), list: vi.fn(async () => ({})), listReplies: vi.fn(async () => ({})), edit: vi.fn(async () => ({})), withdraw: vi.fn(async () => ({})) };
  const reports = { report: vi.fn(async () => ({})) };
  const shares = { share: vi.fn(async () => ({})), unshare: vi.fn(async () => ({})) };
  const a = new Hono();
  a.onError((e, c) => (e instanceof AppError ? c.json({ code: e.code }, e.status as 403) : c.json({ code: 'X' }, 500)));
  a.route('/community/interactions', createInteractionRoutes({
    isEnabled: () => true, assertVerifiedPhone: async () => undefined,
    assertTermsCurrent: async (c) => { if (isNewCommunityActivity(c.req.method, c.req.path)) throw paused; },
    open: async () => ({ likes: likes as never, comments: comments as never, reports: reports as never, shares: shares as never }),
  }));
  const call = (method: string, path: string, body?: unknown) => a.fetch(new Request(`https://t/community/interactions${path}`, { method, body: body ? JSON.stringify(body) : null, headers: { 'content-type': 'application/json' } }), {} as never, {} as never);

  it('refuses new activity with the acceptance-required code and never reaches the service', async () => {
    for (const [m, p, b] of [['PUT', `/posts/${H}/like`], ['POST', `/posts/${H}/comments`, { body: 'hi' }], ['PUT', `/posts/${H}/share`]] as Array<[string, string, unknown?]>) {
      const res = await call(m, p, b);
      expect(res.status).toBe(403); expect(await res.json()).toEqual({ code: COMMUNITY_TERMS_ACCEPTANCE_REQUIRED });
    }
    expect(likes.like).not.toHaveBeenCalled(); expect(comments.create).not.toHaveBeenCalled(); expect(shares.share).not.toHaveBeenCalled();
  });
  it('keeps reading, unliking, deleting own comments and reporting available', async () => {
    expect((await call('GET', `/posts/${H}/comments`)).status).toBe(200);
    expect((await call('DELETE', `/posts/${H}/like`)).status).toBe(200);
    expect((await call('DELETE', `/comments/${H}`)).status).toBe(200);
    expect((await call('POST', '/reports', { targetType: 'post', targetHandle: H, reason: 'spam' })).status).not.toBe(403);
  });
});
