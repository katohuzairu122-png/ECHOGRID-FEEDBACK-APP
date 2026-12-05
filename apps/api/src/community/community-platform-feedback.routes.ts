import { Hono, type Context } from 'hono';
import { sql } from 'drizzle-orm';
import type { Bindings } from '../config/env';
import { customerAuthenticate, type CustomerAuthVariables } from '../middleware/customer-authenticate';
import { rateLimitByCustomer } from '../middleware/rate-limit';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { createDb, type Database } from '../db/client';
import { isCommunitySocialEnabled } from './community-social-controls';

type Env = { Bindings: Bindings; Variables: CustomerAuthVariables };
export type PlatformFeedbackOptions = {
  isEnabled: (env: Bindings) => boolean;
  open: (c: Context<Env>) => Promise<{ db: Pick<Database, 'execute'>; release?: () => void }>;
};

/**
 * COM-LIVE-12: platform satisfaction through the EXISTING survey engine. This route only lists the active, platform-owned campaigns a customer may take
 * (customer or general-authenticated audience, inside its window, not already completed by them); starting and submitting stay on the existing
 * /surveys/me routes, so there is no second engine. Responses stay private to the platform by construction: this surface returns campaign titles only,
 * never any answer, and no route here publishes a response. Public sharing of satisfaction is NOT built (it would need an explicit opt-in design).
 * Behind COMMUNITY_PLATFORM_FEEDBACK_ENABLED (generic 404 while off).
 */
export function createPlatformFeedbackRoutes(options: PlatformFeedbackOptions) {
  const routes = new Hono<Env>();
  routes.use('*', customerAuthenticate, rateLimitByCustomer());
  routes.use('*', async (c, next) => {
    if (!options.isEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
    c.header('Cache-Control', 'private, no-store');
    await next();
  });
  routes.get('/campaigns', async (c) => {
    const h = await options.open(c);
    try {
      const me = c.get('customerId');
      const r = await h.db.execute(sql`
        select sc.id as campaign_id, sv.title, sv.description, sc.repeat_policy, sc.ends_at
          from survey_campaigns sc
          join surveys s on s.id = sc.survey_id and s.owner_type = 'platform'
          join survey_versions sv on sv.id = sc.survey_version_id and sv.status = 'published'
         where sc.status = 'active' and sc.business_id is null and sc.audience_class in ('customer','general_authenticated_participant')
           and (sc.starts_at is null or sc.starts_at <= now()) and (sc.ends_at is null or sc.ends_at > now())
           and not (sc.repeat_policy in ('once','once_per_campaign') and exists (
                 select 1 from survey_participations sp where sp.campaign_id = sc.id and sp.participant_customer_id = ${me}::uuid and sp.status in ('submitted','completed')))
         order by sc.created_at desc limit 20`);
      return ok(c, (r.rows as Array<Record<string, unknown>>).map((x) => ({
        campaignId: x.campaign_id as string, title: x.title as string, description: (x.description as string | null) ?? null,
        repeatPolicy: x.repeat_policy as string, endsAt: x.ends_at ? new Date(x.ends_at as string).toISOString() : null,
      })));
    } finally { h.release?.(); }
  });
  return routes;
}

export const communityPlatformFeedbackRoutes = createPlatformFeedbackRoutes({
  isEnabled: (env) => isCommunitySocialEnabled(env, 'platform_feedback'),
  open: async (c) => {
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    return { db: db as never, release: () => c.executionCtx.waitUntil(close()) };
  },
});
