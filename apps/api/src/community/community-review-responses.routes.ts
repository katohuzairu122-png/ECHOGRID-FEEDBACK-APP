import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { Bindings } from '../config/env';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { resolveTenantContext, type TenantVariables } from '../middleware/tenant-context';
import { requireBusinessWideAccess } from '../middleware/require-business-wide-access';
import { requireAnyPermission } from '../middleware/require-permission';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { parseJsonBody } from '../lib/validate';
import { createDb } from '../db/client';
import { isCommunitySocialEnabled } from './community-social-controls';
import { CommunityReviewResponsesService, respondSchema, editResponseSchema } from './community-review-responses.service';

type Env = { Bindings: Bindings; Variables: AuthVariables & TenantVariables };

/** Existing permission only (no new key): anyone who manages feedback for the business. Business-wide access is required, so branch-scoped staff are refused. */
export const REVIEW_RESPONSE_PERMISSIONS = ['feedback:manage'] as const;

export type ResponseRouteOptions = {
  isEnabled: (env: Bindings) => boolean;
  open: (c: Context<Env>) => Promise<{ service: CommunityReviewResponsesService; release?: () => void }>;
};

const pageQuery = z.object({
  limit: z.coerce.number().int().min(1).max(50).optional(),
  cursor: z.string().min(1).max(300).regex(/^[A-Za-z0-9_-]+$/).optional(),
  unanswered: z.enum(['true', 'false']).optional(),
}).strict();

/**
 * COM-LIVE-11, mounted at /community/business-reviews behind COMMUNITY_REVIEWS_ENABLED (generic 404 while off, before authentication). The business id comes from the
 * authenticated tenant context only. Routes list reviews and write, edit or withdraw the business's OWN responses; none can alter a review.
 */
export function createReviewResponseRoutes(options: ResponseRouteOptions) {
  const routes = new Hono<Env>();
  routes.use('*', async (c, next) => {
    if (!options.isEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
    await next();
  });
  routes.use('*', authenticate, resolveTenantContext, requireBusinessWideAccess, requireAnyPermission(REVIEW_RESPONSE_PERMISSIONS));
  routes.use('*', async (c, next) => { c.header('Cache-Control', 'private, no-store'); await next(); });
  const withSvc = async <T>(c: Context<Env>, fn: (s: CommunityReviewResponsesService, businessId: string, userId: string) => Promise<T>) => {
    const h = await options.open(c);
    try { return await fn(h.service, c.get('businessId'), c.get('userId')); } finally { h.release?.(); }
  };
  routes.get('/', async (c) => {
    const q = pageQuery.safeParse(c.req.query());
    if (!q.success) throw new AppError('Invalid query.', 400, 'VALIDATION_ERROR');
    const { unanswered, ...rest } = q.data;
    return ok(c, await withSvc(c, (s, b) => s.list(b, { ...rest, unanswered: unanswered === 'true' })));
  });
  routes.post('/:handle/response', async (c) => {
    const body = await parseJsonBody(c.req.raw, respondSchema);
    const handle = c.req.param('handle');
    return ok(c, await withSvc(c, (s, b, u) => s.respond(b, u, handle, body)), 201);
  });
  routes.patch('/responses/:handle', async (c) => {
    const body = await parseJsonBody(c.req.raw, editResponseSchema);
    const handle = c.req.param('handle');
    return ok(c, await withSvc(c, (s, b) => s.edit(b, handle, body)));
  });
  routes.delete('/responses/:handle', async (c) => {
    const handle = c.req.param('handle');
    return ok(c, await withSvc(c, (s, b) => s.withdraw(b, handle)));
  });
  return routes;
}

export const communityReviewResponseRoutes = createReviewResponseRoutes({
  isEnabled: (env) => isCommunitySocialEnabled(env, 'reviews'),
  open: async (c) => {
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    return { service: new CommunityReviewResponsesService(db as never), release: () => c.executionCtx.waitUntil(close()) };
  },
});
