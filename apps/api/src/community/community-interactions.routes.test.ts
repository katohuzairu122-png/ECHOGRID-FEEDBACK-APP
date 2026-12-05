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
  const comments = {
    create: vi.fn(async () => ({ handle: H })), list: vi.fn(async () => ({ items: [], nextCursor: null })), listReplies: vi.fn(async () => ({ items: [], nextCursor: null })),
    edit: vi.fn(async () => ({ edited: true })), withdraw: vi.fn(async () => ({ withdrawn: true })),
  };
  const reports = { report: vi.fn(async () => ({ reported: true })) };
  const shares = { share: vi.fn(async () => ({ shared: true, shareCount: 1 })), unshare: vi.fn(async () => ({ shared: false, shareCount: 0 })) };
  const a = new Hono();
  a.onError((e, c) => (e instanceof AppError ? c.json({ code: e.code }, e.status as 404) : c.json({ code: 'X' }, 500)));
  a.route('/i', createInteractionRoutes({ isEnabled: () => enabled, assertVerifiedPhone: async () => undefined, open: async () => ({ likes: likes as never, comments: comments as never, reports: reports as never, shares: shares as never }) }));
  return { a, likes, comments, reports, shares };
}
const call = (a: Hono, method: string, path: string, body?: unknown) =>
  a.fetch(new Request(`https://t/i${path}`, { method, body: body ? JSON.stringify(body) : null, headers: { 'content-type': 'application/json' } }), {} as never, {} as never);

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
  it('comments: off means 404; on means session-scoped create, list, replies, edit and delete', async () => {
    const off = app(false);
    for (const [m, p] of [['POST', `/posts/${H}/comments`], ['GET', `/posts/${H}/comments`], ['GET', `/comments/${H}/replies`], ['PATCH', `/comments/${H}`], ['DELETE', `/comments/${H}`]] as Array<[string, string]>) {
      expect((await call(off.a, m, p, m === 'POST' || m === 'PATCH' ? { body: 'hi' } : undefined)).status).toBe(404);
    }
    expect(off.comments.create).not.toHaveBeenCalled();
    const { a, comments } = app(true);
    expect((await call(a, 'POST', `/posts/${H}/comments`, { body: 'hi', parentHandle: H })).status).toBe(201);
    expect(comments.create).toHaveBeenCalledWith(ME, H, { body: 'hi', parentHandle: H });
    expect((await call(a, 'GET', `/posts/${H}/comments?limit=5`)).status).toBe(200);
    expect((await call(a, 'GET', `/comments/${H}/replies`)).status).toBe(200);
    expect((await call(a, 'PATCH', `/comments/${H}`, { body: 'edited' })).status).toBe(200);
    expect(comments.edit).toHaveBeenCalledWith(ME, H, { body: 'edited' });
    expect((await call(a, 'DELETE', `/comments/${H}`)).status).toBe(200);
    expect(comments.withdraw).toHaveBeenCalledWith(ME, H);
  });
  it('comments reject client identity, html, empty text and bad queries', async () => {
    const { a, comments } = app(true);
    for (const bad of [{ body: 'x', authorCustomerId: ME }, { body: '<b>x</b>' }, { body: '   ' }, { body: 'x', parentHandle: 'short' }, {}]) {
      expect((await call(a, 'POST', `/posts/${H}/comments`, bad)).status).toBe(400);
    }
    expect((await call(a, 'GET', `/posts/${H}/comments?limit=500`)).status).toBe(400);
    expect((await call(a, 'GET', `/posts/${H}/comments?junk=1`)).status).toBe(400);
    expect(comments.create).not.toHaveBeenCalled();
  });
  it('reports: 404 while off; on, session-scoped with a strict coded reason', async () => {
    const off = app(false);
    expect((await call(off.a, 'POST', '/reports', { kind: 'post', handle: H, reasonCode: 'spam_or_duplicate' })).status).toBe(404);
    expect(off.reports.report).not.toHaveBeenCalled();
    const { a, reports } = app(true);
    expect((await call(a, 'POST', '/reports', { kind: 'comment', handle: H, reasonCode: 'hate_or_harassment', note: 'rude' })).status).toBe(201);
    expect(reports.report).toHaveBeenCalledWith(ME, { kind: 'comment', handle: H, reasonCode: 'hate_or_harassment', note: 'rude' });
    expect((await call(a, 'POST', '/reports', { kind: 'review', handle: H, reasonCode: 'threats' })).status).toBe(404); // reviews have their own surface and control
    for (const bad of [{ kind: 'post', handle: H, reasonCode: 'because' }, { kind: 'post', handle: 'short', reasonCode: 'threats' }, { kind: 'post', handle: H, reasonCode: 'threats', reporterId: ME }, { kind: 'post', handle: H, reasonCode: 'threats', note: 'x'.repeat(301) }]) {
      expect((await call(a, 'POST', '/reports', bad)).status).toBe(400);
    }
    expect(reports.report).toHaveBeenCalledTimes(1);
  });
  it('reshare: 404 while off; on, session-scoped with no body, so no text or recipient can be supplied', async () => {
    const off = app(false);
    expect((await call(off.a, 'PUT', `/posts/${H}/share`)).status).toBe(404);
    expect(off.shares.share).not.toHaveBeenCalled();
    const { a, shares } = app(true);
    expect((await call(a, 'PUT', `/posts/${H}/share`, { recipientId: ME, text: 'hi' })).status).toBe(200);
    expect(shares.share).toHaveBeenCalledWith(ME, H);
    expect((await call(a, 'DELETE', `/posts/${H}/share`)).status).toBe(200);
    expect(shares.unshare).toHaveBeenCalledWith(ME, H);
  });
  it('exposes no other path and no message route', async () => {
    const { a } = app(true);
    for (const p of ['/messages', `/posts/${H}/message`, `/posts/${H}/like/extra`, '/inbox']) {
      expect([404, 405]).toContain((await call(a, 'POST', p)).status);
    }
  });
});
