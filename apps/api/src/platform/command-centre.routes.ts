import { Hono } from 'hono';
import { sql } from 'drizzle-orm';
import type { Bindings } from '../config/env';
import { createDb } from '../db/client';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { requirePlatformRole, type PlatformVariables } from '../middleware/require-platform-role';
import { ok } from '../lib/response';

type Env = { Bindings: Bindings; Variables: AuthVariables & PlatformVariables };

/**
 * PCC-04: aggregate counts for the Platform Command Centre. COUNTS ONLY, computed from the authoritative tables on every request (never cached or invented):
 * no names, contact details, content or per-person rows leave this route, so it stays inside the "present, not exposed" customer rule. Each role receives only
 * the groups its other platform routes already allow (billing never sees customer or moderation figures; moderation queues are admin-only like their pages).
 */
export const platformCommandCentreRoutes = new Hono<Env>();
platformCommandCentreRoutes.use('*', authenticate, requirePlatformRole(['support', 'billing', 'admin']));

export interface CommandCentreSummary {
  generatedAt: string;
  businesses: { total: number; active: number; suspended: number; archived: number };
  subscriptions?: { active: number; trialing: number; attention: number };
  customers?: { total: number; restricted: number };
  attention?: { openAccountReports: number; businessVerificationsToReview: number; networkPostsAwaitingReview: number; openContentReports: number };
}

platformCommandCentreRoutes.get('/summary', async (c) => {
  const role = c.get('platformRole');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const n = (rows: { rows: Array<Record<string, unknown>> }, key: string) => Number(rows.rows[0]?.[key] ?? 0);
    const businesses = await db.execute(sql`select
      count(*) filter (where true)::int as total,
      count(*) filter (where status = 'active')::int as active,
      count(*) filter (where status = 'suspended')::int as suspended,
      count(*) filter (where status = 'archived')::int as archived from businesses`);
    const body: CommandCentreSummary = {
      generatedAt: new Date().toISOString(),
      businesses: { total: n(businesses, 'total'), active: n(businesses, 'active'), suspended: n(businesses, 'suspended'), archived: n(businesses, 'archived') },
    };
    const subs = await db.execute(sql`select
      count(*) filter (where status = 'active')::int as active,
      count(*) filter (where status = 'trialing')::int as trialing,
      count(*) filter (where status in ('past_due','unpaid','incomplete'))::int as attention from business_subscriptions`);
    body.subscriptions = { active: n(subs, 'active'), trialing: n(subs, 'trialing'), attention: n(subs, 'attention') };
    if (role !== 'billing') {
      const customers = await db.execute(sql`select count(*)::int as total, count(*) filter (where status <> 'active' or (limited_until is not null and limited_until > now()))::int as restricted from customers`);
      body.customers = { total: n(customers, 'total'), restricted: n(customers, 'restricted') };
    }
    if (role === 'admin') {
      const a = await db.execute(sql`select
        (select count(*) from loyalty_account_reports where status = 'open')::int as account_reports,
        (select count(*) from business_verifications where state in ('pending','under_review'))::int as verifications,
        (select count(*) from network_post_revisions where status = 'submitted')::int as posts,
        ((select count(*) from community_content_reports where status = 'open') + (select count(*) from business_post_reports where status = 'open'))::int as content_reports`);
      body.attention = { openAccountReports: n(a, 'account_reports'), businessVerificationsToReview: n(a, 'verifications'), networkPostsAwaitingReview: n(a, 'posts'), openContentReports: n(a, 'content_reports') };
    }
    c.header('Cache-Control', 'no-store');
    return ok(c, body);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});
