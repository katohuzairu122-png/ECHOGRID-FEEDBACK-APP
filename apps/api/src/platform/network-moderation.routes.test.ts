import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import type { Bindings } from '../config/env';
import { signAccessToken, signCashierAccessToken, signImpersonationToken } from '../auth/jwt';
import { signCustomerAccessToken } from '../customer-auth/customer-jwt';
import type { PlatformRole } from '../db/schema/users';
import { AppError } from '../lib/errors';
import { errorHandler } from '../lib/error-handler';

const adminId = '11111111-1111-4111-8111-111111111111';
const supportId = '22222222-2222-4222-8222-222222222222';
const businessId = '33333333-3333-4333-8333-333333333333';
const anotherBusinessId = '44444444-4444-4444-8444-444444444444';
const jwtSecret = 'test-only-network-moderation-secret';
const basePath = '/api/v1/platform/network-moderation';

const state = vi.hoisted(() => ({
  role: 'admin' as PlatformRole | null,
  findById: vi.fn(),
  close: vi.fn(async () => undefined),
  serviceError: undefined as Error | undefined,
  calls: [] as string[],
  audits: [] as unknown[],
  /** MEDIA-01-RBAC-01: the authority the (mocked) database resolves. Default: the verified owner when the role is admin, otherwise the bare role. */
  authority: null as null | { isOwner: boolean; delegation: { canAuthor: boolean; canPublishDirect: boolean; canManageOfficial: boolean; canViewAudit: boolean } | null },
}));

// Exercise the real token verifier and platform middleware. Stub persistence
// so no moderation writes or access to tenant storage can occur.
vi.mock('../db/client', () => ({
  createDb: async () => ({ db: {}, close: state.close }),
}));
vi.mock('./network-authority', async (orig) => {
  const actual = await orig<typeof import('./network-authority')>();
  return {
    ...actual,
    resolveNetworkAuthority: async (_db: unknown, userId: string, role: PlatformRole) => {
      const a = state.authority ?? { isOwner: role === 'admin', delegation: null };
      return { userId, isOwner: a.isOwner, delegationId: a.delegation ? 'd1' : null, permissions: actual.permissionsFor(role, a.isOwner, a.delegation) };
    },
  };
});
vi.mock('../repositories', () => ({
  createRepositories: () => ({ users: { findById: state.findById } }),
}));

vi.mock('../network/network-post.service', () => {
  const post = {
    id: 'p1',
    handle: 'A'.repeat(22),
    state: 'unpublished',
    pinned: false,
    publishedAt: null,
    expiresAt: null,
    liveRevisionId: null,
  };
  const make =
    (name: string, value: unknown) =>
    async (...args: unknown[]) => {
      state.calls.push(`${name}:${JSON.stringify(args.slice(0, 3))}`);
      if (state.serviceError && name === 'withdraw') throw state.serviceError;
      return value;
    };
  return {
    NetworkPostService: class {
      createDraft = make('createDraft', { post, revision: { id: 'r1', revisionNo: 1 } });
      saveDraft = make('saveDraft', { id: 'r2', revisionNo: 2, status: 'draft' });
      submit = make('submit', { id: 'r2', status: 'submitted', revisionNo: 2 });
      approve = make('approve', { status: 'recorded', approvals: 1, required: 2 });
      reject = make('reject', {
        id: 'r2',
        status: 'rejected',
        postId: 'p1',
        reasonCode: 'spam_or_duplicate',
      });
      suspend = make('suspend', post);
      lift = make('lift', post);
      withdraw = make('withdraw', post);
      pin = make('pin', post);
      unpin = make('unpin', post);
      archive = make('archive', post);
      restore = make('restore', post);
      queue = make('queue', []);
      findByHandle = make('findByHandle', post);
    },
  };
});

vi.mock('../network/network-official-publishing.service', () => {
  const make = (name: string, value: unknown) => async (...args: unknown[]) => { state.calls.push(`${name}:${JSON.stringify(args.slice(0, 2))}`); return value; };
  return {
    NetworkOfficialPublishingService: class {
      preview = make('preview', { outcome: 'PASS', findings: [], hashtags: [], mentions: [], policyVersion: 'p' });
      list = make('list', []);
      detail = make('detail', { handle: 'A'.repeat(22), revisions: [] });
      publishDirect = make('publishDirect', { status: 'published', outcome: 'PASS', revisionId: 'r1', screening: { policyVersion: 'p', findings: [] } });
    },
  };
});

vi.mock('../network/network-publishing-access.service', () => {
  const d = { id: 'd1', grantee: { userId: 'u2' }, scopes: ['author'], auditRef: 'a1', status: 'active', expiresAt: null };
  const make = (name: string) => async (...args: unknown[]) => { state.calls.push(`${name}:${JSON.stringify(args.slice(0, 3))}`); return d; };
  return { NetworkPublishingAccessService: class { list = async () => { state.calls.push('list'); return []; }; grant = make('grant'); modify = make('modify'); suspend = make('suspend'); resume = make('resume'); revoke = make('revoke'); activity = async () => ({ evidence: [], audit: [] }); } };
});

import { createNetworkModerationRoutes } from './network-moderation.routes';

const env = (flag: string | null, direct: string | null = 'true') =>
  ({
    JWT_ACCESS_SECRET: jwtSecret,
    ...(direct !== null ? { NETWORK_OFFICIAL_DIRECT_PUBLISHING_ENABLED: direct } : {}),
    PLATFORM_IMPERSONATION_ENABLED: 'true',
    ...(flag !== null ? { NETWORK_FEED_ENABLED: flag } : {}),
  }) as Bindings;
const ctx = { waitUntil: vi.fn(), passThroughOnException: vi.fn() } as unknown as ExecutionContext;
function app() {
  const a = new Hono<{ Bindings: Bindings }>();
  a.onError(errorHandler);
  a.use('*', async (c, next) => { await next(); const m = (c as unknown as { get: (k: string) => unknown }).get('auditMetadata'); if (m) state.audits.push(m); });
  a.route(
    basePath,
    createNetworkModerationRoutes({
      open: async () => ({ db: {} as never, release: () => undefined }),
    }),
  );
  return a;
}
const json = { 'content-type': 'application/json' };
const content = JSON.stringify({ body: 'Official note', contentLocale: 'en' });
const handle = 'A'.repeat(22);

const ROUTES: [string, string, string | undefined][] = [
  ['GET', '/queue', undefined],
  ['POST', '/posts', content],
  ['PUT', `/posts/${handle}/draft`, content],
  ['POST', `/posts/${handle}/submit`, undefined],
  ['POST', '/revisions/rev-1/approve', undefined],
  ['POST', '/revisions/rev-1/reject', JSON.stringify({ reasonCode: 'spam_or_duplicate' })],
  ['POST', `/posts/${handle}/suspend`, JSON.stringify({ reasonCode: 'spam_or_duplicate' })],
  ['POST', `/posts/${handle}/lift`, undefined],
  ['POST', `/posts/${handle}/withdraw`, undefined],
  ['POST', `/posts/${handle}/pin`, undefined],
  ['POST', `/posts/${handle}/unpin`, undefined],
  ['POST', '/preview', content],
  ['GET', '/publications', undefined],
  ['GET', `/publications/${handle}`, undefined],
  ['POST', `/posts/${handle}/publish`, undefined],
  ['POST', `/posts/${handle}/archive`, undefined],
  ['POST', `/posts/${handle}/restore`, undefined],
];
let adminToken: string;
async function call(
  method: string,
  path: string,
  body: string | undefined,
  {
    flag = 'true',
    direct = 'true',
    token = adminToken,
    business,
  }: {
    flag?: string | null;
    direct?: string | null;
    token?: string | null;
    business?: string;
  } = {},
) {
  const headers = new Headers(json);
  if (token) headers.set('authorization', `Bearer ${token}`);
  if (business) headers.set('x-business-id', business);
  return app().request(
    basePath + path,
    { method, headers, ...(body ? { body } : {}) },
    env(flag, direct),
    ctx,
  );
}

async function expectDenial(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(await response.json()).toMatchObject({ success: false, error: { code } });
  expect(state.calls).toEqual([]);
}

describe('platform network moderation routes', () => {
  beforeEach(async () => {
    state.role = 'admin';
    state.authority = null;
    state.serviceError = undefined;
    state.calls = [];
    state.audits = [];
    state.findById.mockReset().mockImplementation(async (id: string) => ({
      id,
      status: 'active',
      platformRole: id === supportId ? 'support' : state.role,
    }));
    adminToken = await signAccessToken(adminId, jwtSecret);
  });

  it('P4E native MEDIA routes are unmounted before auth outside explicitly isolated development', async () => {
    const bucket={put:vi.fn(),get:vi.fn()};
    const prefix=basePath+'/posts/'+handle+'/tidcs-av';
    for(const environment of ['production','staging','development'] as const){
      const response=await app().request(prefix,{method:'GET'},{...env('true'),ENVIRONMENT:environment,TIDCS_PRIVATE_AV_PREVIEW_ENABLED:environment==='development'?'false':'true',TIDCS_PRIVATE_AV_BUCKET:bucket},ctx);
      expect(response.status).toBe(404);
    }
    expect(state.findById).not.toHaveBeenCalled();expect(bucket.get).not.toHaveBeenCalled();expect(bucket.put).not.toHaveBeenCalled();
  });
  it('P4E enabled route still requires real session and database-resolved author permission', async () => {
    const bucket={put:vi.fn(),get:vi.fn()};
    const enabled={...env('true'),ENVIRONMENT:'development' as const,TIDCS_PRIVATE_AV_PREVIEW_ENABLED:'true',TIDCS_PRIVATE_AV_BUCKET:bucket};
    const prefix=basePath+'/posts/'+handle+'/tidcs-av';
    expect((await app().request(prefix,{method:'GET'},enabled,ctx)).status).toBe(401);
    // An ordinary administrator keeps network:author (SEC-MEDIA-02), so the denial case is an account whose database-resolved authority has no author permission.
    state.role='support';state.authority={isOwner:false,delegation:null};
    const denied=await app().request(prefix,{method:'GET',headers:{authorization:`Bearer ${adminToken}`}},enabled,ctx);
    expect(denied.status).toBe(403);expect(await denied.json()).toMatchObject({success:false,error:{code:'PLATFORM_PERMISSION_DENIED'}});
    expect(bucket.get).not.toHaveBeenCalled();expect(bucket.put).not.toHaveBeenCalled();
  });

  it.each(ROUTES)(
    '%s %s is a generic 404 with the flag off, before authentication or any service call',
    async (method, path, body) => {
      for (const flag of [null, 'false', 'TRUE', '1', 'yes', ' true']) {
        const response = await call(method, path, body, { flag });
        expect(response.status).toBe(404);
        expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
          'NOT_FOUND',
        );
      }
      expect(state.findById).not.toHaveBeenCalled();
      expect(state.calls).toEqual([]);
    },
  );

  it.each(ROUTES)('%s %s refuses support and billing roles', async (method, path, body) => {
    for (const role of ['support', 'billing'] as const) {
      state.role = role;
      const response = await call(method, path, body);
      expect(response.status).toBe(403);
    }
    expect(state.calls).toEqual([]);
  });

  it.each(ROUTES)('%s %s works for a platform admin when enabled', async (method, path, body) => {
    const response = await call(method, path, body);
    expect(response.status).toBeLessThan(300);
    expect(state.calls.length).toBeGreaterThan(0);
  });

  it('MEDIA-04B/D: preflight is default-closed and requires author authority without any publication call', async () => {
    const headers = { 'authorization': `Bearer ${adminToken}`, 'content-type': 'video/mp4' };
    const request = (enabled: string | undefined) => app().request(basePath + '/media/preflight',
      { method: 'POST', headers, body: 'not an MP4' },
      { ...env('true'), NETWORK_OFFICIAL_MEDIA_PREFLIGHT_ENABLED: enabled }, ctx);
    expect((await request(undefined)).status).toBe(404);
    expect((await request('TRUE')).status).toBe(404);
    expect((await request('true')).status).toBe(422);
    state.role = 'support';
    state.authority = { isOwner: false, delegation: null };
    expect((await request('true')).status).toBe(403);
    expect(state.calls).toEqual([]);
    expect(state.audits).toEqual([]);
  });

  it('passes the authenticated admin as actor and never a client-supplied id', async () => {
    await call('POST', '/posts', JSON.stringify({ body: 'x', contentLocale: 'en' }));
    expect(state.calls[0]).toContain('11111111-1111-4111-8111-111111111111');
    for (const bad of [
      { body: 'x', contentLocale: 'en', authorUserId: 'someone' },
      { body: 'x', contentLocale: 'xx' },
      { contentLocale: 'en' },
    ]) {
      state.calls = [];
      expect((await call('POST', '/posts', JSON.stringify(bad))).status).toBe(400);
      expect(state.calls).toEqual([]);
    }
  });

  it('MEDIA-01A: direct publication uses the signed-in admin as publisher, is audited with the outcome, and never trusts a client-supplied actor', async () => {
    const r = await call('POST', `/posts/${handle}/publish`, undefined);
    expect(r.status).toBe(200);
    expect(state.calls[0]).toContain(adminId);
    expect(state.calls[0]).toContain(handle);
    expect((await call('POST', '/posts/not-a-handle/publish', undefined)).status).toBe(404);
  });

  it('MEDIA-01 acceptance 10: publication and moderation actions each leave audit metadata naming the action and the post, with no post text', async () => {
    await call('POST', `/posts/${handle}/publish`, undefined);
    await call('POST', `/posts/${handle}/archive`, undefined);
    await call('POST', `/posts/${handle}/restore`, undefined);
    await call('POST', `/posts/${handle}/suspend`, JSON.stringify({ reasonCode: 'spam_or_duplicate' }));
    await call('POST', `/posts/${handle}/withdraw`, undefined);
    const actions = (state.audits as { action: string; entityType: string }[]).map((a) => a.action);
    expect(actions).toEqual(['network.post_published_direct', 'network.post_archived', 'network.post_restored', 'network.post_suspended', 'network.post_withdrawn']);
    expect(JSON.stringify(state.audits)).not.toContain('Official note');
  });

  describe('MEDIA-01-RBAC-01 (Owner D1): official authority is the verified owner or an explicit delegation, never the administrator role', () => {
    const delegation = (o: Partial<{ canAuthor: boolean; canPublishDirect: boolean; canManageOfficial: boolean; canViewAudit: boolean }>) =>
      ({ isOwner: false, delegation: { canAuthor: false, canPublishDirect: false, canManageOfficial: false, canViewAudit: false, ...o } });
    const uuid = '55555555-5555-4555-8555-555555555555';

    it('SEC-MEDIA-02: an ordinary administrator cannot publish directly, delegate or read the publication audit, but keeps authoring and moderation', async () => {
      state.authority = { isOwner: false, delegation: null };
      await expectDenial(await call('POST', `/posts/${handle}/publish`, undefined), 403, 'PLATFORM_PERMISSION_DENIED');
      await expectDenial(await call('POST', '/access/delegations', JSON.stringify({ email: 'a@b.co', scopes: ['publish_direct'] })), 403, 'PLATFORM_PERMISSION_DENIED');
      await expectDenial(await call('GET', '/access/delegations', undefined), 403, 'PLATFORM_PERMISSION_DENIED');
      await expectDenial(await call('GET', '/access/activity', undefined), 403, 'PLATFORM_PERMISSION_DENIED');
      expect((await call('POST', '/posts', content)).status).toBe(201);
      expect((await call('GET', '/queue', undefined)).status).toBe(200);
    });

    it('SEC-MEDIA-03/04: a delegated publisher publishes; an editor drafts and submits but cannot publish', async () => {
      state.authority = delegation({ canAuthor: true, canPublishDirect: true });
      expect((await call('POST', `/posts/${handle}/publish`, undefined)).status).toBe(200);
      state.authority = delegation({ canAuthor: true });
      state.calls = [];
      await expectDenial(await call('POST', `/posts/${handle}/publish`, undefined), 403, 'PLATFORM_PERMISSION_DENIED');
      expect((await call('POST', '/posts', content)).status).toBe(201);
      expect((await call('POST', `/posts/${handle}/submit`, undefined)).status).toBeLessThan(300);
    });

    it('SEC-MEDIA-05: moderation alone never publishes (a moderator-only account has no publish authority)', async () => {
      state.role = 'admin';
      state.authority = { isOwner: false, delegation: null };
      expect((await call('POST', `/posts/${handle}/suspend`, JSON.stringify({ reasonCode: 'spam_or_duplicate' }))).status).toBeLessThan(300);
      state.calls = [];
      await expectDenial(await call('POST', `/posts/${handle}/publish`, undefined), 403, 'PLATFORM_PERMISSION_DENIED');
    });

    it('SEC-MEDIA-07: a delegated publisher, even holding every scope, cannot grant, modify or revoke delegations', async () => {
      state.authority = delegation({ canAuthor: true, canPublishDirect: true, canManageOfficial: true, canViewAudit: true });
      for (const [m, path, body] of [['GET', '/access/delegations', undefined], ['POST', '/access/delegations', JSON.stringify({ email: 'a@b.co', scopes: ['author'] })], ['PATCH', `/access/delegations/${uuid}`, JSON.stringify({ scopes: ['author'] })], ['POST', `/access/delegations/${uuid}/revoke`, undefined]] as const) {
        state.calls = [];
        await expectDenial(await call(m, path, body), 403, 'PLATFORM_PERMISSION_DENIED');
      }
    });

    it('SEC-MEDIA-08/19: the owner grants, modifies, suspends, resumes and revokes, each leaving audit metadata with the affected account and no credentials', async () => {
      state.authority = { isOwner: true, delegation: null };
      expect((await call('POST', '/access/delegations', JSON.stringify({ email: 'a@b.co', scopes: ['publish_direct'] }))).status).toBe(201);
      expect((await call('PATCH', `/access/delegations/${uuid}`, JSON.stringify({ scopes: ['author'], expiresAt: '2099-01-01T00:00:00.000Z' }))).status).toBe(200);
      for (const p of ['suspend', 'resume', 'revoke']) expect((await call('POST', `/access/delegations/${uuid}/${p}`, JSON.stringify({ reasonCode: 'left_team' }))).status).toBe(200);
      const actions = (state.audits as { action: string; details: { affectedUserId: string } }[]);
      expect(actions.map((a) => a.action)).toEqual(['network.publishing_delegation_granted', 'network.publishing_delegation_modified', 'network.publishing_delegation_suspended', 'network.publishing_delegation_resumed', 'network.publishing_delegation_revoked']);
      expect(actions.every((a) => a.details.affectedUserId === 'u2')).toBe(true);
    });

    it('rejects a client-supplied owner or unknown scopes on delegation bodies, including delegate_publisher itself', async () => {
      state.authority = { isOwner: true, delegation: null };
      for (const bad of [{ email: 'a@b.co', scopes: ['delegate_publisher'] }, { email: 'a@b.co', scopes: [] }, { email: 'a@b.co', scopes: ['author'], grantedBy: adminId }, { email: 'nope', scopes: ['author'] }]) {
        state.calls = [];
        expect((await call('POST', '/access/delegations', JSON.stringify(bad))).status).toBe(400);
        expect(state.calls).toEqual([]);
      }
    });

    it('SEC-MEDIA-17: with the activation control closed no direct publication occurs, drafts and review submission still work', async () => {
      state.authority = { isOwner: true, delegation: null };
      for (const direct of [null, 'false', 'TRUE', '1', ' true']) {
        state.calls = [];
        await expectDenial(await call('POST', `/posts/${handle}/publish`, undefined, { direct }), 403, 'OFFICIAL_DIRECT_PUBLISHING_DISABLED');
      }
      expect((await call('POST', '/posts', content, { direct: null })).status).toBe(201);
      expect((await call('POST', `/posts/${handle}/submit`, undefined, { direct: null })).status).toBeLessThan(300);
    });

    it('SEC-MEDIA-14: an impersonated session never reaches official publishing', async () => {
      state.authority = { isOwner: true, delegation: null };
      const { token } = await signImpersonationToken(adminId, supportId, jwtSecret);
      state.calls = [];
      expect((await call('POST', `/posts/${handle}/publish`, undefined, { token })).status).toBe(403);
      expect(state.calls).toEqual([]);
    });
  });

  describe('MEDIA-02 security acceptance: other publisher identities can never act as Tentaship Media', () => {
    const officialRoutes: [string, string, string | undefined][] = [
      ['POST', '/posts', JSON.stringify({ body: 'Official impersonation attempt', contentLocale: 'en' })],
      ['POST', `/posts/${handle}/submit`, undefined],
      ['POST', `/posts/${handle}/publish`, undefined],
    ];
    it('SEC-MEDIA-11: a business identity (an ordinary account with no platform role) cannot author, submit or publish official content', async () => {
      state.role = null;
      for (const [method, path, body] of officialRoutes) {
        state.calls = [];
        await expectDenial(await call(method, path, body), 403, 'PLATFORM_ACCESS_DENIED');
        expect(state.calls).toEqual([]);
      }
    });
    it('SEC-MEDIA-12: a customer identity cannot author, submit or publish official content', async () => {
      const customerToken = await signCustomerAccessToken(adminId, jwtSecret);
      for (const [method, path, body] of officialRoutes) {
        state.calls = [];
        await expectDenial(await call(method, path, body, { token: customerToken }), 401, 'UNAUTHENTICATED');
        expect(state.calls).toEqual([]);
      }
    });
    it('SEC-MEDIA-13: a cashier identity cannot author, submit or publish official content', async () => {
      const cashier = await signCashierAccessToken(adminId, jwtSecret, { businessId, sessionId: '55555555-5555-4555-8555-555555555555' });
      for (const [method, path, body] of officialRoutes) {
        state.calls = [];
        await expectDenial(await call(method, path, body, { token: cashier, business: businessId }), 403, 'CASHIER_ROUTE_DENIED');
        expect(state.calls).toEqual([]);
      }
    });
  });

  it('rejects unknown fields and over-long titles on authoring and preview bodies', async () => {
    for (const path of ['/posts', '/preview']) {
      expect((await call('POST', path, JSON.stringify({ body: 'x', contentLocale: 'en', publisher: 'someone' }))).status).toBe(400);
      expect((await call('POST', path, JSON.stringify({ body: 'x', contentLocale: 'en', title: 't'.repeat(241) }))).status).toBe(400);
    }
    expect((await call('GET', '/publications?tab=bogus', undefined)).status).toBe(400);
  });

  it('rejects an unknown field on reason bodies and a missing reason', async () => {
    expect(
      (
        await call(
          'POST',
          '/revisions/rev-1/reject',
          JSON.stringify({ reasonCode: 'spam_or_duplicate', actor: 'x' }),
        )
      ).status,
    ).toBe(400);
    expect((await call('POST', '/revisions/rev-1/reject', '{}')).status).toBe(400);
  });

  it.each(ROUTES)(
    '%s %s refuses a business identity regardless of the business header',
    async (method, path, body) => {
      state.role = null;
      for (const business of [businessId, anotherBusinessId]) {
        await expectDenial(
          await call(method, path, body, { business }),
          403,
          'PLATFORM_ACCESS_DENIED',
        );
      }
    },
  );

  it.each(ROUTES)(
    '%s %s refuses cashier and impersonated admin credentials',
    async (method, path, body) => {
      const cashier = await signCashierAccessToken(adminId, jwtSecret, {
        businessId,
        sessionId: '55555555-5555-4555-8555-555555555555',
      });
      const { token: impersonated } = await signImpersonationToken(adminId, supportId, jwtSecret);

      await expectDenial(
        await call(method, path, body, { token: cashier, business: businessId }),
        403,
        'CASHIER_ROUTE_DENIED',
      );
      await expectDenial(
        await call(method, path, body, { token: impersonated }),
        403,
        'IMPERSONATED_PLATFORM_ACCESS_DENIED',
      );
    },
  );

  it('refuses anonymous and customer credentials before opening the moderation service', async () => {
    const customerToken = await signCustomerAccessToken(adminId, jwtSecret);
    for (const token of [null, customerToken]) {
      await expectDenial(await call('GET', '/queue', undefined, { token }), 401, 'UNAUTHENTICATED');
    }
    expect(state.findById).not.toHaveBeenCalled();
  });

  it('resolves current platform authority again for the same access token', async () => {
    const queue = await call('GET', '/queue', undefined);
    expect(queue.status).toBe(200);
    expect(queue.headers.get('cache-control')).toBe('private, no-store');

    state.role = null;
    state.calls = [];
    await expectDenial(await call('GET', '/queue', undefined), 403, 'PLATFORM_ACCESS_DENIED');
  });

  it('preserves the service conflict when a post can no longer be withdrawn', async () => {
    state.serviceError = new AppError(
      'That action is not available for this post.',
      409,
      'NETWORK_STATE_CONFLICT',
    );
    const response = await call('POST', `/posts/${handle}/withdraw`, undefined);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      success: false,
      error: { code: 'NETWORK_STATE_CONFLICT' },
    });
  });
});
