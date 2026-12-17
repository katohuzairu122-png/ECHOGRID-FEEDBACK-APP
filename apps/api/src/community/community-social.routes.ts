import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { Bindings } from '../config/env';
import { customerAuthenticate, type CustomerAuthVariables } from '../middleware/customer-authenticate';
import { rateLimitByCustomer } from '../middleware/rate-limit';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { assertCommunityTermsCurrentForRequest } from './community-terms-pause';
import { createDb } from '../db/client';
import { assertVerifiedPhone } from '../lib/customer-verification';
import { createRepositories } from '../repositories';
import { isCommunitySocialEnabled, type CommunitySocialArea } from './community-social-controls';
import { CommunityProfilesService, profileInputSchema } from './community-profiles.service';

type Env = { Bindings: Bindings; Variables: CustomerAuthVariables };

const uuid = z.string().uuid();
const pageQuery = z
  .object({
    q: z.string().max(60).optional(),
    limit: z.coerce.number().int().min(1).max(30).optional(),
    cursor: z.string().min(1).max(300).regex(/^[A-Za-z0-9_-]+$/).optional(),
  })
  .strict();

export type SocialRouteOptions = {
  isEnabled: (env: Bindings, area: CommunitySocialArea) => boolean;
  assertVerifiedPhone: (c: Context<Env>, customerId: string) => Promise<void>;
  /** D5: refuses NEW activity from a member who has not accepted a material terms version. Optional so test doubles are unaffected. */
  assertTermsCurrent?: (c: Context<Env>, customerId: string) => Promise<void>;
  open: (c: Context<Env>) => Promise<{ service: CommunityProfilesService; release?: () => void }>;
};

/**
 * COM-LIVE-15/16/17/21 customer routes, mounted at /community/social. Each capability answers the same generic 404 as an
 * unmounted path while its own control is off. Customer identity comes only from the session. There is no message route.
 */
export function createCommunitySocialRoutes(options: SocialRouteOptions) {
  const routes = new Hono<Env>();
  routes.use('*', customerAuthenticate, rateLimitByCustomer());

  const guard = (area: CommunitySocialArea) => async (c: Context<Env>, next: () => Promise<void>) => {
    if (!options.isEnabled(c.env, area)) throw new AppError('Not found.', 404, 'NOT_FOUND');
    await options.assertVerifiedPhone(c, c.get('customerId'));
    await options.assertTermsCurrent?.(c, c.get('customerId'));
    c.header('Cache-Control', 'private, no-store');
    await next();
  };
  const withService = async <T>(c: Context<Env>, fn: (s: CommunityProfilesService, me: string) => Promise<T>) => {
    const handle = await options.open(c);
    try {
      return await fn(handle.service, c.get('customerId'));
    } finally {
      handle.release?.();
    }
  };
  const target = (c: Context<Env>) => {
    const p = uuid.safeParse(c.req.param('id'));
    if (!p.success) throw new AppError('Not found.', 404, 'COMMUNITY_NOT_FOUND');
    return p.data;
  };
  const query = (c: Context<Env>) => {
    const p = pageQuery.safeParse(c.req.query());
    if (!p.success) throw new AppError('Invalid query.', 400, 'VALIDATION_ERROR');
    return p.data;
  };

  const discovery = guard('profiles_discovery');
  routes.get('/profile', discovery, async (c) => ok(c, await withService(c, (s, me) => s.getOwn(me))));
  routes.put('/profile', discovery, async (c) => {
    const body = profileInputSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) throw new AppError('Invalid profile.', 400, 'VALIDATION_ERROR');
    return ok(c, await withService(c, (s, me) => s.upsertOwn(me, body.data)));
  });
  routes.get('/search', discovery, async (c) => {
    const q = query(c);
    return ok(c, await withService(c, (s, me) => s.search(me, q.q ?? '', { limit: q.limit, cursor: q.cursor })));
  });
  routes.get('/suggestions', discovery, async (c) => {
    const q = query(c);
    return ok(c, await withService(c, (s, me) => s.suggestions(me, { limit: q.limit, cursor: q.cursor })));
  });
  routes.get('/profiles/:id', discovery, async (c) => {
    const id = target(c);
    return ok(c, await withService(c, (s, me) => s.getProfile(me, id)));
  });

  const following = guard('customer_following');
  routes.get('/following', following, async (c) => {
    const q = query(c);
    return ok(c, await withService(c, (s, me) => s.listFollowing(me, { limit: q.limit, cursor: q.cursor })));
  });
  routes.put('/follows/:id', following, async (c) => {
    const id = target(c);
    return ok(c, await withService(c, (s, me) => s.follow(me, id)));
  });
  routes.delete('/follows/:id', following, async (c) => {
    const id = target(c);
    return ok(c, await withService(c, (s, me) => s.unfollow(me, id)));
  });

  // Blocking is a safety control: available whenever any social capability is on.
  const anySocial = async (c: Context<Env>, next: () => Promise<void>) => {
    const open = (['profiles_discovery', 'customer_following', 'customer_posts', 'interactions'] as const).some((a) => options.isEnabled(c.env, a));
    if (!open) throw new AppError('Not found.', 404, 'NOT_FOUND');
    await options.assertVerifiedPhone(c, c.get('customerId'));
    c.header('Cache-Control', 'private, no-store');
    await next();
  };
  routes.get('/blocks', anySocial, async (c) => {
    const q = query(c);
    return ok(c, await withService(c, (s, me) => s.listBlocked(me, { limit: q.limit, cursor: q.cursor })));
  });
  routes.put('/blocks/:id', anySocial, async (c) => {
    const id = target(c);
    return ok(c, await withService(c, (s, me) => s.block(me, id)));
  });
  routes.delete('/blocks/:id', anySocial, async (c) => {
    const id = target(c);
    return ok(c, await withService(c, (s, me) => s.unblock(me, id)));
  });

  return routes;
}

export const communitySocialRoutes = createCommunitySocialRoutes({
  isEnabled: isCommunitySocialEnabled,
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
    return { service: new CommunityProfilesService(db as never), release: () => c.executionCtx.waitUntil(close()) };
  },
});
