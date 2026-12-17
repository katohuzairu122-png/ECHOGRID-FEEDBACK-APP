import { Hono, type Context } from 'hono';
import { z } from 'zod';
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
import { NETWORK_REASON_CODES } from '../db/schema/network-posts';
import { REPORT_NOTE_MAX } from '../db/schema/community-reports';
import { isCommunitySocialEnabled } from './community-social-controls';
import { CommunityReviewsService, createReviewSchema, editReviewSchema } from './community-reviews.service';
import { CommunityReportsService } from './community-reports.service';

type Env = { Bindings: Bindings; Variables: CustomerAuthVariables };

export type ReviewRouteOptions = {
  isEnabled: (env: Bindings) => boolean;
  assertVerifiedPhone: (c: Context<Env>, customerId: string) => Promise<void>;
  /** D5: refuses NEW activity from a member who has not accepted a material terms version. Optional so test doubles are unaffected. */
  assertTermsCurrent?: (c: Context<Env>, customerId: string) => Promise<void>;
  open: (c: Context<Env>) => Promise<{ reviews: CommunityReviewsService; reports: CommunityReportsService; release?: () => void }>;
};

const pageQuery = z.object({ limit: z.coerce.number().int().min(1).max(50).optional(), cursor: z.string().min(1).max(300).regex(/^[A-Za-z0-9_-]+$/).optional() }).strict();
const reportBody = z.object({ reasonCode: z.enum(NETWORK_REASON_CODES), note: z.string().trim().max(REPORT_NOTE_MAX).optional() }).strict();

/**
 * COM-LIVE-10 verified-purchase reviews, mounted at /community/reviews behind COMMUNITY_REVIEWS_ENABLED (its own control; not a feed surface).
 * Customers review only their own confirmed purchases. Businesses have no route here that can create, edit, hide or delete a review.
 */
export function createReviewRoutes(options: ReviewRouteOptions) {
  const routes = new Hono<Env>();
  routes.use('*', customerAuthenticate, rateLimitByCustomer());
  routes.use('*', async (c, next) => {
    if (!options.isEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
    await options.assertVerifiedPhone(c, c.get('customerId'));
    await options.assertTermsCurrent?.(c, c.get('customerId'));
    c.header('Cache-Control', 'private, no-store');
    await next();
  });
  const withSvc = async <T>(c: Context<Env>, fn: (h: { reviews: CommunityReviewsService; reports: CommunityReportsService }, me: string) => Promise<T>) => {
    const h = await options.open(c);
    try { return await fn(h, c.get('customerId')); } finally { h.release?.(); }
  };
  const page = (c: Context<Env>) => {
    const q = pageQuery.safeParse(c.req.query());
    if (!q.success) throw new AppError('Invalid query.', 400, 'VALIDATION_ERROR');
    return q.data;
  };
  routes.get('/eligible', async (c) => ok(c, await withSvc(c, (h, me) => h.reviews.eligiblePurchases(me))));
  routes.post('/', async (c) => {
    const body = await parseJsonBody(c.req.raw, createReviewSchema);
    return ok(c, await withSvc(c, (h, me) => h.reviews.create(me, body)), 201);
  });
  routes.get('/businesses/:handle', async (c) => {
    const q = page(c); const handle = c.req.param('handle');
    return ok(c, await withSvc(c, (h, me) => h.reviews.listForBusiness(me, handle, q)));
  });
  routes.get('/customers/:id', async (c) => {
    const q = page(c); const id = c.req.param('id');
    return ok(c, await withSvc(c, (h, me) => h.reviews.listForCustomer(me, id, q)));
  });
  routes.patch('/:handle', async (c) => {
    const body = await parseJsonBody(c.req.raw, editReviewSchema);
    const handle = c.req.param('handle');
    return ok(c, await withSvc(c, (h, me) => h.reviews.edit(me, handle, body)));
  });
  routes.delete('/:handle', async (c) => {
    const handle = c.req.param('handle');
    return ok(c, await withSvc(c, (h, me) => h.reviews.withdraw(me, handle)));
  });
  routes.post('/responses/:handle/reports', async (c) => {
    const body = await parseJsonBody(c.req.raw, reportBody);
    const handle = c.req.param('handle');
    return ok(c, await withSvc(c, (h, me) => h.reports.report(me, { kind: 'response', handle, ...body })), 201);
  });
  routes.post('/:handle/reports', async (c) => {
    const body = await parseJsonBody(c.req.raw, reportBody);
    const handle = c.req.param('handle');
    return ok(c, await withSvc(c, (h, me) => h.reports.report(me, { kind: 'review', handle, ...body })), 201);
  });
  return routes;
}

export const communityReviewRoutes = createReviewRoutes({
  isEnabled: (env) => isCommunitySocialEnabled(env, 'reviews'),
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
    return { reviews: new CommunityReviewsService(db as never), reports: new CommunityReportsService(db as never), release: () => c.executionCtx.waitUntil(close()) };
  },
});
