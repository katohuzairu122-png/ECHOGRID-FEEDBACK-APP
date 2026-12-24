import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { Bindings } from '../config/env';
import { createDb } from '../db/client';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { requirePlatformRole, type PlatformVariables } from '../middleware/require-platform-role';
import type { AuditVariables } from '../middleware/audit';
import { parseJsonBody } from '../lib/validate';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { NETWORK_REASON_CODES } from '../db/schema/network-posts';
import { CommunityCustomerPostsService } from '../community/community-customer-posts.service';
import { CommunityReportsService, resolutionSchema } from '../community/community-reports.service';
import { isCommunitySocialEnabled } from '../community/community-social-controls';
import { requireNetworkPlatformPermission } from './network-permissions';

type Env = { Bindings: Bindings; Variables: AuthVariables & PlatformVariables & AuditVariables };

const pageQuery = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(25),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});
const queueQuery = pageQuery.extend({ locale: z.string().regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/).optional() });
const reportsQuery = pageQuery.extend({ kind: z.enum(['post', 'comment', 'review', 'response']).optional() });
const query = <T extends z.ZodType>(c: Context<Env>, schema: T): z.output<T> => {
  const parsed = schema.safeParse(c.req.query());
  if (!parsed.success) throw new AppError('Invalid query.', 400, 'VALIDATION_ERROR');
  return parsed.data;
};

const decisionSchema = z.union([
  z.object({ approve: z.literal(true) }).strict(),
  z.object({ approve: z.literal(false), reasonCode: z.enum(NETWORK_REASON_CODES) }).strict(),
]);

/**
 * COM-LIVE-02/08 platform moderation of customer posts, at /platform/community-posts. Same authority as official moderation (platform admin
 * with network:moderate, re-resolved per request) and its own generic-404 control. Every decision is audited with actor, action and entity.
 */
export function createCustomerPostModerationRoutes(options: { open?: (c: Context<Env>) => Promise<{ service: CommunityCustomerPostsService; reports: CommunityReportsService; release: () => void }> } = {}) {
  const routes = new Hono<Env>();
  const open = options.open ?? (async (c: Context<Env>) => {
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    return { service: new CommunityCustomerPostsService(db as never), reports: new CommunityReportsService(db as never), release: () => c.executionCtx.waitUntil(close()) };
  });
  routes.use('*', async (c, next) => {
    if (!isCommunitySocialEnabled(c.env, 'customer_posts')) throw new AppError('Not found.', 404, 'NOT_FOUND');
    await next();
  });
  routes.use('*', authenticate, requirePlatformRole(['support', 'billing', 'admin']), requireNetworkPlatformPermission('network:moderate'));
  const audit = (c: Context<Env>, action: string, entityId: string, details?: unknown) =>
    c.set('auditMetadata', { action, entityType: 'community_customer_post', entityId, ...(details !== undefined ? { details } : {}) });
  const run = async <T>(c: Context<Env>, work: (s: CommunityCustomerPostsService, r: CommunityReportsService) => Promise<T>) => {
    const h = await open(c);
    try { return await work(h.service, h.reports); } finally { h.release(); }
  };

  routes.get('/queue', async (c) => {
    c.header('Cache-Control', 'private, no-store');
    const q = query(c, queueQuery);
    return run(c, async (s) => ok(c, await s.queue({ limit: q.limit, offset: q.offset, ...(q.locale ? { locale: q.locale } : {}) })));
  });
  routes.get('/posts', async (c) => {
    c.header('Cache-Control', 'private, no-store');
    const q = query(c, queueQuery);
    return run(c, async (s) => ok(c, await s.published({ limit: q.limit, offset: q.offset, ...(q.locale ? { locale: q.locale } : {}) })));
  });
  routes.post('/revisions/:id/decision', async (c) => {
    const body = await parseJsonBody(c.req.raw, decisionSchema);
    const id = c.req.param('id');
    return run(c, async (s) => {
      const result = await s.decide(c.get('userId') as string, id, body);
      audit(c, body.approve ? 'community_post.approved' : 'community_post.rejected', id, body.approve ? undefined : { reasonCode: body.reasonCode });
      return ok(c, result);
    });
  });
  routes.get('/reports', async (c) => {
    c.header('Cache-Control', 'private, no-store');
    const q = query(c, reportsQuery);
    return run(c, async (_s, r) => ok(c, await r.queue({ limit: q.limit, offset: q.offset, ...(q.kind ? { kind: q.kind } : {}) })));
  });
  routes.post('/reports/:id/resolution', async (c) => {
    const body = await parseJsonBody(c.req.raw, resolutionSchema);
    const id = c.req.param('id');
    return run(c, async (_s, r) => {
      const result = await r.resolve(c.get('userId') as string, id, body.action);
      audit(c, body.action === 'remove' ? 'community_report.content_removed' : 'community_report.dismissed', id);
      return ok(c, result);
    });
  });
  routes.post('/posts/:handle/remove', async (c) => {
    const handle = c.req.param('handle');
    return run(c, async (s) => {
      const result = await s.remove(handle);
      audit(c, 'community_post.removed', handle);
      return ok(c, result);
    });
  });
  return routes;
}

export const platformCommunityCustomerPostRoutes = createCustomerPostModerationRoutes();
