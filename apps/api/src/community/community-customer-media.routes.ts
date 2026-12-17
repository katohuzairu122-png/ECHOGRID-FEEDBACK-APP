import { Hono, type Context } from 'hono';
import type { Bindings } from '../config/env';
import { customerAuthenticate, type CustomerAuthVariables } from '../middleware/customer-authenticate';
import { rateLimitByCustomer } from '../middleware/rate-limit';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { assertCommunityTermsCurrentForRequest } from './community-terms-pause';
import { createDb } from '../db/client';
import { assertVerifiedPhone } from '../lib/customer-verification';
import { createRepositories } from '../repositories';
import { R2AssetStore } from '../assets/r2-asset-store';
import { AssetStoreError, type AssetStore } from '../assets/asset-store';
import { isCommunitySocialEnabled } from './community-social-controls';
import { CommunityCustomerMediaService, maxCustomerMediaBytes } from './community-customer-media.service';

type Env = { Bindings: Bindings; Variables: CustomerAuthVariables };

export type MediaRouteOptions = {
  isEnabled: (env: Bindings) => boolean;
  assertVerifiedPhone: (c: Context<Env>, customerId: string) => Promise<void>;
  /** D5: refuses NEW activity from a member who has not accepted a material terms version. Optional so test doubles are unaffected. */
  assertTermsCurrent?: (c: Context<Env>, customerId: string) => Promise<void>;
  open: (c: Context<Env>) => Promise<{ service: CommunityCustomerMediaService; release?: () => void }>;
};

export const storageFailure = (e: unknown): never => {
  if (e instanceof AssetStoreError) throw new AppError('Image storage failed.', e.code === 'INTEGRITY' ? 500 : 503, 'STORAGE_FAILED');
  throw e;
};
export function customerMediaStore(env: Bindings): AssetStore {
  if (!env.CUSTOMER_MEDIA_BUCKET) throw new AppError('Image storage is not configured.', 503, 'STORAGE_NOT_CONFIGURED');
  return new R2AssetStore(env.CUSTOMER_MEDIA_BUCKET);
}
export const IMAGE_RESPONSE_HEADERS = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Content-Disposition': 'inline' } as const;

/**
 * COM-LIVE-09, mounted at /community/media behind COMMUNITY_CUSTOMER_MEDIA_ENABLED (its own control; also needs the Feed). Raw image bytes in the body with the real
 * Content-Type: PUT /posts/:handle (one image per own post, replaces), DELETE /posts/:handle, GET /:handle/content (served only where the post is visible).
 */
export function createCustomerMediaRoutes(options: MediaRouteOptions) {
  const routes = new Hono<Env>();
  routes.use('*', customerAuthenticate, rateLimitByCustomer());
  routes.use('*', async (c, next) => {
    if (!options.isEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
    await options.assertVerifiedPhone(c, c.get('customerId'));
    await options.assertTermsCurrent?.(c, c.get('customerId'));
    await next();
  });
  const withSvc = async <T>(c: Context<Env>, fn: (s: CommunityCustomerMediaService, me: string) => Promise<T>) => {
    const h = await options.open(c);
    try { return await fn(h.service, c.get('customerId')); } catch (e) { return storageFailure(e); } finally { h.release?.(); }
  };
  routes.get('/mine', async (c) => {
    c.header('Cache-Control', 'private, no-store');
    return ok(c, await withSvc(c, (s, me) => s.listOwn(me)));
  });
  routes.put('/posts/:handle', async (c) => {
    c.header('Cache-Control', 'private, no-store');
    const declared = (c.req.header('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
    const length = Number(c.req.header('content-length'));
    if (!Number.isFinite(length) || length < 1) throw new AppError('A Content-Length is required.', 422, 'LENGTH_REQUIRED');
    if (length > maxCustomerMediaBytes()) throw new AppError('This image is too large.', 422, 'MEDIA_TOO_LARGE');
    const bytes = new Uint8Array(await c.req.raw.arrayBuffer());
    const handle = c.req.param('handle');
    return ok(c, await withSvc(c, (s, me) => s.upload(me, handle, bytes, declared)), 201);
  });
  routes.delete('/posts/:handle', async (c) => {
    c.header('Cache-Control', 'private, no-store');
    const handle = c.req.param('handle');
    return ok(c, await withSvc(c, (s, me) => s.removeOwn(me, handle)));
  });
  routes.get('/:handle/content', async (c) => {
    const handle = c.req.param('handle');
    const img = await withSvc(c, (s, me) => s.content(me, handle));
    return c.body(img.bytes as unknown as ArrayBuffer, 200, { 'Content-Type': img.contentType, ...IMAGE_RESPONSE_HEADERS });
  });
  return routes;
}

export const communityCustomerMediaRoutes = createCustomerMediaRoutes({
  isEnabled: (env) => isCommunitySocialEnabled(env, 'customer_media'),
  assertTermsCurrent: assertCommunityTermsCurrentForRequest,
  assertVerifiedPhone: async (c, customerId) => {
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    try { await assertVerifiedPhone(createRepositories(db), customerId, 'network'); } finally { c.executionCtx.waitUntil(close()); }
  },
  open: async (c) => {
    const store = customerMediaStore(c.env);
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    return { service: new CommunityCustomerMediaService(db as never, store), release: () => c.executionCtx.waitUntil(close()) };
  },
});
