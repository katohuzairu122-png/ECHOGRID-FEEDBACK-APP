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
import { isCommunitySocialEnabled } from './community-social-controls';
import { isTentashipBadgesEnabled } from '../tentaship-badges/badge-flag';
import { CommunityJourneysService } from './community-journeys.service';

type Env = { Bindings: Bindings; Variables: CustomerAuthVariables };
export type JourneyRouteOptions = {
  isEnabled: (env: Bindings) => boolean;
  assertVerifiedPhone: (c: Context<Env>, customerId: string) => Promise<void>;
  open: (c: Context<Env>) => Promise<{ service: CommunityJourneysService; release?: () => void }>;
};
const localeQuery = z.object({ locale: z.enum(['en', 'es', 'fr', 'ar']).optional() }).strict();

/**
 * COM-LIVE-13, mounted at /community/journeys. Needs BOTH the Community profiles control and the independent Tentaship Badges control (each fails closed to a generic
 * 404). Sharing is the customer's explicit choice, per award, and revocable. No route creates or changes an award.
 */
export function createJourneyRoutes(options: JourneyRouteOptions) {
  const routes = new Hono<Env>();
  routes.use('*', customerAuthenticate, rateLimitByCustomer());
  routes.use('*', async (c, next) => {
    if (!options.isEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
    await options.assertVerifiedPhone(c, c.get('customerId'));
    c.header('Cache-Control', 'private, no-store');
    await next();
  });
  const withSvc = async <T>(c: Context<Env>, fn: (s: CommunityJourneysService, me: string) => Promise<T>) => {
    const h = await options.open(c);
    try { return await fn(h.service, c.get('customerId')); } finally { h.release?.(); }
  };
  const locale = (c: Context<Env>) => {
    const q = localeQuery.safeParse(c.req.query());
    if (!q.success) throw new AppError('Invalid query.', 400, 'VALIDATION_ERROR');
    return q.data.locale;
  };
  routes.get('/mine', async (c) => { const l = locale(c); return ok(c, await withSvc(c, (s, me) => s.listOwn(me, l))); });
  routes.put('/awards/:id/share', async (c) => { const id = c.req.param('id'); return ok(c, await withSvc(c, (s, me) => s.share(me, id))); });
  routes.delete('/awards/:id/share', async (c) => { const id = c.req.param('id'); return ok(c, await withSvc(c, (s, me) => s.withdraw(me, id))); });
  routes.get('/customers/:id', async (c) => { const l = locale(c); const id = c.req.param('id'); return ok(c, await withSvc(c, (s, me) => s.listForProfile(me, id, l))); });
  return routes;
}

export const communityJourneyRoutes = createJourneyRoutes({
  isEnabled: (env) => isCommunitySocialEnabled(env, 'profiles_discovery') && isTentashipBadgesEnabled(env),
  assertVerifiedPhone: async (c, customerId) => {
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    try { await assertVerifiedPhone(createRepositories(db), customerId, 'network'); } finally { c.executionCtx.waitUntil(close()); }
  },
  open: async (c) => {
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    return { service: new CommunityJourneysService(db as never), release: () => c.executionCtx.waitUntil(close()) };
  },
});
