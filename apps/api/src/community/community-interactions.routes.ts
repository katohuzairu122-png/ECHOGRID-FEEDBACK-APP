import { Hono, type Context } from 'hono';
import type { Bindings } from '../config/env';
import { customerAuthenticate, type CustomerAuthVariables } from '../middleware/customer-authenticate';
import { rateLimitByCustomer } from '../middleware/rate-limit';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { createDb } from '../db/client';
import { assertVerifiedPhone } from '../lib/customer-verification';
import { createRepositories } from '../repositories';
import { isCommunitySocialEnabled } from './community-social-controls';
import { CommunityLikesService } from './community-likes.service';

type Env = { Bindings: Bindings; Variables: CustomerAuthVariables };

export type InteractionRouteOptions = {
  isEnabled: (env: Bindings) => boolean;
  assertVerifiedPhone: (c: Context<Env>, customerId: string) => Promise<void>;
  open: (c: Context<Env>) => Promise<{ likes: CommunityLikesService; release?: () => void }>;
};

/**
 * COM-LIVE-05/06/07 customer interactions, mounted at /community/interactions behind COMMUNITY_INTERACTIONS_ENABLED (its own control).
 * Public, post-attached interactions only: like and unlike now; comments and reshares follow. There is no private channel of any kind.
 */
export function createInteractionRoutes(options: InteractionRouteOptions) {
  const routes = new Hono<Env>();
  routes.use('*', customerAuthenticate, rateLimitByCustomer());
  routes.use('*', async (c, next) => {
    if (!options.isEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
    await options.assertVerifiedPhone(c, c.get('customerId'));
    c.header('Cache-Control', 'private, no-store');
    await next();
  });
  const withLikes = async <T>(c: Context<Env>, fn: (s: CommunityLikesService, me: string) => Promise<T>) => {
    const h = await options.open(c);
    try { return await fn(h.likes, c.get('customerId')); } finally { h.release?.(); }
  };
  routes.put('/posts/:handle/like', async (c) => {
    const handle = c.req.param('handle');
    return ok(c, await withLikes(c, (s, me) => s.like(me, handle)));
  });
  routes.delete('/posts/:handle/like', async (c) => {
    const handle = c.req.param('handle');
    return ok(c, await withLikes(c, (s, me) => s.unlike(me, handle)));
  });
  return routes;
}

export const communityInteractionRoutes = createInteractionRoutes({
  isEnabled: (env) => isCommunitySocialEnabled(env, 'interactions'),
  assertVerifiedPhone: async (c, customerId) => {
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    try {
      await assertVerifiedPhone(createRepositories(db), customerId, 'network');
    } finally {
      c.executionCtx.waitUntil(close());
    }
  },
  open: async (c) => {
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    return { likes: new CommunityLikesService(db as never), release: () => c.executionCtx.waitUntil(close()) };
  },
});
