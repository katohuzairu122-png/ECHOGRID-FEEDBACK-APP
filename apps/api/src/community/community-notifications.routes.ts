import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { Bindings } from '../config/env';
import { customerAuthenticate, type CustomerAuthVariables } from '../middleware/customer-authenticate';
import { rateLimitByCustomer } from '../middleware/rate-limit';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { createDb } from '../db/client';
import { assertVerifiedPhone } from '../lib/customer-verification';
import { createRepositories } from '../repositories';
import { parseJsonBody } from '../lib/validate';
import { isCommunitySocialEnabled, type CommunitySocialArea } from './community-social-controls';
import { CommunityNotificationsService, preferenceSchema } from './community-notifications.service';

type Env = { Bindings: Bindings; Variables: CustomerAuthVariables };

export type NotificationRouteOptions = {
  isEnabled: (env: Bindings) => boolean;
  assertVerifiedPhone: (c: Context<Env>, customerId: string) => Promise<void>;
  open: (c: Context<Env>) => Promise<{ service: CommunityNotificationsService; release?: () => void }>;
};

/** The inbox is open while at least one customer-facing social control is on; each notification source is still gated by its own control. */
const SOCIAL_AREAS: CommunitySocialArea[] = ['profiles_discovery', 'customer_following', 'customer_posts', 'interactions', 'reviews', 'customer_media'];

/** COM-LIVE-24 in-app social notifications, mounted at /community/notifications. In-app only; no email, SMS or push is sent from here. */
export function createNotificationRoutes(options: NotificationRouteOptions) {
  const routes = new Hono<Env>();
  routes.use('*', customerAuthenticate, rateLimitByCustomer());
  routes.use('*', async (c, next) => {
    if (!options.isEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
    await options.assertVerifiedPhone(c, c.get('customerId'));
    c.header('Cache-Control', 'private, no-store');
    await next();
  });
  const withService = async <T>(c: Context<Env>, fn: (s: CommunityNotificationsService, me: string) => Promise<T>) => {
    const h = await options.open(c);
    try { return await fn(h.service, c.get('customerId')); } finally { h.release?.(); }
  };
  const query = z.object({
    limit: z.coerce.number().int().min(1).max(50).optional(),
    cursor: z.string().min(1).max(300).regex(/^[A-Za-z0-9_-]+$/).optional(),
    unread: z.enum(['true', 'false']).optional(),
  }).strict();
  routes.get('/', async (c) => {
    const q = query.safeParse(c.req.query());
    if (!q.success) throw new AppError('Invalid query.', 400, 'VALIDATION_ERROR');
    return ok(c, await withService(c, (s, me) => s.list(me, { limit: q.data.limit, cursor: q.data.cursor, unreadOnly: q.data.unread === 'true' })));
  });
  routes.get('/unread-count', async (c) => ok(c, await withService(c, (s, me) => s.unreadCount(me))));
  routes.post('/read-all', async (c) => ok(c, await withService(c, (s, me) => s.markAllRead(me))));
  routes.get('/preferences', async (c) => ok(c, await withService(c, (s, me) => s.preferences(me))));
  routes.put('/preferences/:kind', async (c) => {
    const body = await parseJsonBody(c.req.raw, preferenceSchema);
    const kind = c.req.param('kind');
    return ok(c, await withService(c, (s, me) => s.setPreference(me, kind, body)));
  });
  routes.post('/:id/read', async (c) => {
    const id = c.req.param('id');
    return ok(c, await withService(c, (s, me) => s.markRead(me, id)));
  });
  return routes;
}

export const communityNotificationRoutes = createNotificationRoutes({
  isEnabled: (env) => SOCIAL_AREAS.some((a) => isCommunitySocialEnabled(env, a)),
  assertVerifiedPhone: async (c, customerId) => {
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    try { await assertVerifiedPhone(createRepositories(db), customerId, 'network'); } finally { c.executionCtx.waitUntil(close()); }
  },
  open: async (c) => {
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    return { service: new CommunityNotificationsService(db as never), release: () => c.executionCtx.waitUntil(close()) };
  },
});
