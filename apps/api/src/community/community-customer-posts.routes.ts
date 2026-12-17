import { Hono, type Context } from 'hono';
import type { Bindings } from '../config/env';
import { customerAuthenticate, type CustomerAuthVariables } from '../middleware/customer-authenticate';
import { rateLimitByCustomer } from '../middleware/rate-limit';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { parseJsonBody } from '../lib/validate';
import { assertCommunityTermsCurrentForRequest } from './community-terms-pause';
import { createDb } from '../db/client';
import { assertVerifiedPhone } from '../lib/customer-verification';
import { createRepositories } from '../repositories';
import { isCommunitySocialEnabled, isCustomerDirectPublicationEnabled } from './community-social-controls';
import { CommunityCustomerPostsService, createPostSchema, editPostSchema } from './community-customer-posts.service';

type Env = { Bindings: Bindings; Variables: CustomerAuthVariables };

export type CustomerPostRouteOptions = {
  isEnabled: (env: Bindings) => boolean;
  assertVerifiedPhone: (c: Context<Env>, customerId: string) => Promise<void>;
  /** D5: refuses NEW activity from a member who has not accepted a material terms version. Optional so test doubles are unaffected. */
  assertTermsCurrent?: (c: Context<Env>, customerId: string) => Promise<void>;
  open: (c: Context<Env>) => Promise<{ service: CommunityCustomerPostsService; release?: () => void }>;
};

/**
 * COM-LIVE-02/03/04/07 customer routes, mounted at /community/posts. Generic 404 while COMMUNITY_CUSTOMER_POSTS_ENABLED is off. The author is
 * always the session customer; a client-supplied customer id is rejected by the strict schemas. Every new or edited text is pre-moderated.
 */
export function createCustomerPostRoutes(options: CustomerPostRouteOptions) {
  const routes = new Hono<Env>();
  routes.use('*', customerAuthenticate, rateLimitByCustomer());
  routes.use('*', async (c, next) => {
    if (!options.isEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
    await options.assertVerifiedPhone(c, c.get('customerId'));
    await options.assertTermsCurrent?.(c, c.get('customerId'));
    c.header('Cache-Control', 'private, no-store');
    await next();
  });
  const withService = async <T>(c: Context<Env>, fn: (s: CommunityCustomerPostsService, me: string) => Promise<T>) => {
    const handle = await options.open(c);
    try {
      return await fn(handle.service, c.get('customerId'));
    } finally {
      handle.release?.();
    }
  };

  routes.post('/', async (c) => {
    const body = await parseJsonBody(c.req.raw, createPostSchema);
    return ok(c, await withService(c, (s, me) => s.create(me, body)), 201);
  });
  routes.get('/mine', async (c) => ok(c, await withService(c, (s, me) => s.listOwn(me))));
  routes.patch('/:handle', async (c) => {
    const body = await parseJsonBody(c.req.raw, editPostSchema);
    const handle = c.req.param('handle');
    return ok(c, await withService(c, (s, me) => s.edit(me, handle, body)));
  });
  routes.delete('/:handle', async (c) => {
    const handle = c.req.param('handle');
    return ok(c, await withService(c, (s, me) => s.withdraw(me, handle)));
  });
  return routes;
}

export const communityCustomerPostRoutes = createCustomerPostRoutes({
  isEnabled: (env) => isCommunitySocialEnabled(env, 'customer_posts'),
  assertTermsCurrent: assertCommunityTermsCurrentForRequest,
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
    return { service: new CommunityCustomerPostsService(db as never, { direct: isCustomerDirectPublicationEnabled(c.env) }), release: () => c.executionCtx.waitUntil(close()) };
  },
});
