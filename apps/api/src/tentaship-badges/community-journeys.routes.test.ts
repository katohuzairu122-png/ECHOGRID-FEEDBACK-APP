import { describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import { AppError } from '../lib/errors';

vi.mock('../middleware/customer-authenticate', () => ({
  customerAuthenticate: async (c: { set: (k: string, v: string) => void }, next: () => Promise<void>) => { c.set('customerId', '11111111-1111-4111-8111-111111111111'); await next(); },
}));
vi.mock('../middleware/rate-limit', () => ({ rateLimitByCustomer: () => async (_c: unknown, next: () => Promise<void>) => { await next(); } }));
import { createJourneyRoutes } from './community-journeys.routes';
import { createPlatformFeedbackRoutes } from '../community/community-platform-feedback.routes';
import { isCommunitySocialEnabled } from '../community/community-social-controls';
import { isTentashipBadgesEnabled } from './badge-flag';

const ME = '11111111-1111-4111-8111-111111111111';
const AW = '22222222-2222-4222-8222-222222222222';
const onErr = (a: Hono) => a.onError((e, c) => (e instanceof AppError ? c.json({ code: e.code }, e.status as 404) : c.json({ code: 'X' }, 500)));
const call = (a: Hono, method: string, path: string) => a.fetch(new Request(`https://t/j${path}`, { method }), {} as never, {} as never);

describe('journey routes', () => {
  const svc = { listOwn: vi.fn(async () => []), share: vi.fn(async () => ({ shared: true })), withdraw: vi.fn(async () => ({ withdrawn: true })), listForProfile: vi.fn(async () => []) };
  const build = (enabled: boolean) => { const a = new Hono(); onErr(a); a.route('/j', createJourneyRoutes({ isEnabled: () => enabled, assertVerifiedPhone: async () => undefined, open: async () => ({ service: svc as never }) })); return a; };
  it('404 while off; acts only as the session customer when on', async () => {
    const off = build(false);
    for (const [m, p] of [['GET', '/mine'], ['PUT', `/awards/${AW}/share`], ['DELETE', `/awards/${AW}/share`], ['GET', `/customers/${ME}`]]) expect((await call(off, m!, p!)).status).toBe(404);
    expect(svc.share).not.toHaveBeenCalled();
    const on = build(true);
    expect((await call(on, 'PUT', `/awards/${AW}/share`)).status).toBe(200);
    expect(svc.share).toHaveBeenCalledWith(ME, AW);
    expect((await call(on, 'GET', '/mine?locale=fr')).status).toBe(200);
    expect((await call(on, 'GET', '/mine?locale=xx')).status).toBe(400);
  });
  it('needs BOTH controls: neither the profile control nor the badge control alone opens it', () => {
    const both = { NETWORK_FEED_ENABLED: 'true', COMMUNITY_PROFILES_DISCOVERY_ENABLED: 'true', TENTASHIP_BADGES_ENABLED: 'true' };
    const open = (e: Record<string, string>) => isCommunitySocialEnabled(e, 'profiles_discovery') && isTentashipBadgesEnabled(e);
    expect(open(both)).toBe(true);
    expect(open({ ...both, TENTASHIP_BADGES_ENABLED: 'false' })).toBe(false);
    expect(open({ ...both, COMMUNITY_PROFILES_DISCOVERY_ENABLED: 'TRUE' })).toBe(false);
  });
});

describe('platform feedback routes', () => {
  const build = (enabled: boolean) => {
    const execute = vi.fn(async () => ({ rows: [{ campaign_id: AW, title: 'How are we doing?', description: null, repeat_policy: 'once_per_campaign', ends_at: null }] }));
    const a = new Hono(); onErr(a);
    a.route('/j', createPlatformFeedbackRoutes({ isEnabled: () => enabled, open: async () => ({ db: { execute } as never }) }));
    return { a, execute };
  };
  it('404 while off; on, lists platform campaign titles only (no answers) for the session customer', async () => {
    const off = build(false);
    expect((await call(off.a, 'GET', '/campaigns')).status).toBe(404);
    expect(off.execute).not.toHaveBeenCalled();
    const on = build(true);
    const res = await call(on.a, 'GET', '/campaigns');
    expect(res.status).toBe(200);
    const body = JSON.stringify(await res.json());
    expect(body).toContain('How are we doing?');
    expect(body).not.toMatch(/answer|response|customer/i);
    expect((await call(on.a, 'POST', '/campaigns')).status).toBe(404);
  });
});
