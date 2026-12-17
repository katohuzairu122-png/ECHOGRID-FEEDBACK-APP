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
import { isCommunitySocialEnabled } from './community-social-controls';
import { CommunityLikesService } from './community-likes.service';
import { CommunityResharesService } from './community-reshares.service';
import { CommunityReportsService, reportSchema } from './community-reports.service';
import { CommunityCommentsService, createCommentSchema, editCommentSchema } from './community-comments.service';
import { parseJsonBody } from '../lib/validate';
import { z } from 'zod';

type Env = { Bindings: Bindings; Variables: CustomerAuthVariables };

export type InteractionRouteOptions = {
  isEnabled: (env: Bindings) => boolean;
  assertVerifiedPhone: (c: Context<Env>, customerId: string) => Promise<void>;
  /** D5: refuses NEW activity from a member who has not accepted a material terms version. Optional so test doubles are unaffected. */
  assertTermsCurrent?: (c: Context<Env>, customerId: string) => Promise<void>;
  open: (c: Context<Env>) => Promise<{ likes: CommunityLikesService; comments: CommunityCommentsService; reports: CommunityReportsService; shares: CommunityResharesService; release?: () => void }>;
};

/**
 * COM-LIVE-05/06/07 customer interactions, mounted at /community/interactions behind COMMUNITY_INTERACTIONS_ENABLED (its own control).
 * Public, post-attached interactions only: like, unlike, comment, reply, edit and delete own comments; reshares follow. There is no private channel of any kind.
 */
export function createInteractionRoutes(options: InteractionRouteOptions) {
  const routes = new Hono<Env>();
  routes.use('*', customerAuthenticate, rateLimitByCustomer());
  routes.use('*', async (c, next) => {
    if (!options.isEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
    await options.assertVerifiedPhone(c, c.get('customerId'));
    await options.assertTermsCurrent?.(c, c.get('customerId'));
    c.header('Cache-Control', 'private, no-store');
    await next();
  });
  const withLikes = async <T>(c: Context<Env>, fn: (s: CommunityLikesService, me: string) => Promise<T>) => {
    const h = await options.open(c);
    try { return await fn(h.likes, c.get('customerId')); } finally { h.release?.(); }
  };
  const withComments = async <T>(c: Context<Env>, fn: (s: CommunityCommentsService, me: string) => Promise<T>) => {
    const h = await options.open(c);
    try { return await fn(h.comments, c.get('customerId')); } finally { h.release?.(); }
  };
  const pageQuery = z.object({ limit: z.coerce.number().int().min(1).max(50).optional(), cursor: z.string().min(1).max(300).regex(/^[A-Za-z0-9_-]+$/).optional() }).strict();
  const page = (c: Context<Env>) => {
    const q = pageQuery.safeParse(c.req.query());
    if (!q.success) throw new AppError('Invalid query.', 400, 'VALIDATION_ERROR');
    return q.data;
  };
  routes.post('/posts/:handle/comments', async (c) => {
    const body = await parseJsonBody(c.req.raw, createCommentSchema);
    const handle = c.req.param('handle');
    return ok(c, await withComments(c, (s, me) => s.create(me, handle, body)), 201);
  });
  routes.get('/posts/:handle/comments', async (c) => {
    const q = page(c); const handle = c.req.param('handle');
    return ok(c, await withComments(c, (s, me) => s.list(me, handle, q)));
  });
  routes.get('/comments/:handle/replies', async (c) => {
    const q = page(c); const handle = c.req.param('handle');
    return ok(c, await withComments(c, (s, me) => s.listReplies(me, handle, q)));
  });
  routes.patch('/comments/:handle', async (c) => {
    const body = await parseJsonBody(c.req.raw, editCommentSchema);
    const handle = c.req.param('handle');
    return ok(c, await withComments(c, (s, me) => s.edit(me, handle, body)));
  });
  routes.delete('/comments/:handle', async (c) => {
    const handle = c.req.param('handle');
    return ok(c, await withComments(c, (s, me) => s.withdraw(me, handle)));
  });
  routes.post('/reports', async (c) => {
    const body = await parseJsonBody(c.req.raw, reportSchema);
    // Review reports belong to the reviews surface and its own control; this route never reaches them.
    if (body.kind === 'review' || body.kind === 'response') throw new AppError('Not found.', 404, 'NOT_FOUND');
    const h = await options.open(c);
    try { return ok(c, await h.reports.report(c.get('customerId'), body), 201); } finally { h.release?.(); }
  });
  routes.put('/posts/:handle/share', async (c) => {
    const handle = c.req.param('handle'); const h = await options.open(c);
    try { return ok(c, await h.shares.share(c.get('customerId'), handle)); } finally { h.release?.(); }
  });
  routes.delete('/posts/:handle/share', async (c) => {
    const handle = c.req.param('handle'); const h = await options.open(c);
    try { return ok(c, await h.shares.unshare(c.get('customerId'), handle)); } finally { h.release?.(); }
  });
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
    return { likes: new CommunityLikesService(db as never), comments: new CommunityCommentsService(db as never), reports: new CommunityReportsService(db as never), shares: new CommunityResharesService(db as never), release: () => c.executionCtx.waitUntil(close()) };
  },
});
