import { Hono } from 'hono';
import { sql } from 'drizzle-orm';
import type { Bindings } from '../config/env';
import { createDb } from '../db/client';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { requirePlatformRole, type PlatformVariables } from '../middleware/require-platform-role';
import { ok } from '../lib/response';

type Env = { Bindings: Bindings; Variables: AuthVariables & PlatformVariables };

/**
 * PCC-07/08/09: department overviews. Like the Command Centre summary these are COUNTS and SUMS computed from the authoritative tables on every request:
 * no names, contact details, content bodies or per-person rows, and no derived revenue or forecast figures. The feature controls are reported exactly as
 * configured ("true" means enabled) so staff see which independent switches are on; nothing here changes a control. Each overview keeps the role set of the
 * workspaces it summarises: moderation figures are admin-only, billing figures are billing/admin, loyalty and B2B counts are open to every platform role.
 */
export const platformDepartmentOverviewRoutes = new Hono<Env>();
platformDepartmentOverviewRoutes.use('*', authenticate);

const n = (rows: { rows: Array<Record<string, unknown>> }, key: string) => Number(rows.rows[0]?.[key] ?? 0);
const flag = (value: unknown) => value === 'true';

export interface LoyaltyOverview {
  generatedAt: string;
  controls: { badges: boolean; shuffle: boolean; drops: boolean };
  communityPoints: { accountsActive: number; accountsSuspended: number; rulesActive: number; rulesDraftOrPaused: number; issuedLast30Days: number; redeemedLast30Days: number; adjustmentsLast30Days: number };
  b2b: { participationsActive: number; participationsSuspended: number; partnershipsActive: number; partnershipsSuspended: number; openInquiries: number; openAbuseReports: number };
}

export interface PublishingOverview {
  generatedAt: string;
  networkPosts: { published: number; awaitingReview: number };
  customerPosts: { published: number; pending: number; removed: number };
  customerMedia: { pending: number; approved: number };
  reports: { openCommunity: number; openBusinessPosts: number };
  delegations: { active: number; suspended: number };
}

export interface CommercialOverview {
  generatedAt: string;
  plans: { active: number; inactive: number };
  subscriptions: { active: number; trialing: number; attention: number; canceled: number; cancelingAtPeriodEnd: number };
  byPlan: Array<{ key: string; name: string; subscriptions: number }>;
}

platformDepartmentOverviewRoutes.get('/loyalty', requirePlatformRole(['support', 'billing', 'admin']), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const points = await db.execute(sql`select
      (select count(*) from community_point_accounts where status = 'active')::int as accounts_active,
      (select count(*) from community_point_accounts where status = 'suspended')::int as accounts_suspended,
      (select count(*) from community_point_rules where status = 'active')::int as rules_active,
      (select count(*) from community_point_rules where status in ('draft','paused'))::int as rules_other,
      coalesce((select sum(points) from community_point_transactions where type = 'earn' and created_at > now() - interval '30 days'), 0)::int as issued,
      coalesce((select -sum(points) from community_point_transactions where type = 'redeem' and created_at > now() - interval '30 days'), 0)::int as redeemed,
      (select count(*) from community_point_transactions where type = 'admin_adjustment' and created_at > now() - interval '30 days')::int as adjustments`);
    const b2b = await db.execute(sql`select
      (select count(*) from b2b_participations where status = 'active')::int as part_active,
      (select count(*) from b2b_participations where status = 'suspended')::int as part_suspended,
      (select count(*) from b2b_partnerships where status = 'active')::int as ship_active,
      (select count(*) from b2b_partnerships where status = 'suspended')::int as ship_suspended,
      (select count(*) from b2b_inquiries where status = 'open')::int as inquiries,
      (select count(*) from b2b_abuse_reports where status in ('open','reviewing'))::int as abuse`);
    const body: LoyaltyOverview = {
      generatedAt: new Date().toISOString(),
      controls: { badges: flag(c.env.TENTASHIP_BADGES_ENABLED), shuffle: flag(c.env.TENTASHIP_SHUFFLE_ENABLED), drops: flag(c.env.TENTASHIP_DROPS_ENABLED) },
      communityPoints: {
        accountsActive: n(points, 'accounts_active'), accountsSuspended: n(points, 'accounts_suspended'), rulesActive: n(points, 'rules_active'),
        rulesDraftOrPaused: n(points, 'rules_other'), issuedLast30Days: n(points, 'issued'), redeemedLast30Days: n(points, 'redeemed'), adjustmentsLast30Days: n(points, 'adjustments'),
      },
      b2b: {
        participationsActive: n(b2b, 'part_active'), participationsSuspended: n(b2b, 'part_suspended'), partnershipsActive: n(b2b, 'ship_active'),
        partnershipsSuspended: n(b2b, 'ship_suspended'), openInquiries: n(b2b, 'inquiries'), openAbuseReports: n(b2b, 'abuse'),
      },
    };
    c.header('Cache-Control', 'no-store');
    return ok(c, body);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

platformDepartmentOverviewRoutes.get('/publishing', requirePlatformRole(['admin']), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const r = await db.execute(sql`select
      (select count(*) from network_posts where state = 'published')::int as net_published,
      (select count(*) from network_post_revisions where status = 'submitted')::int as net_review,
      (select count(*) from community_customer_posts where state = 'published')::int as cust_published,
      (select count(*) from community_customer_posts where state = 'pending')::int as cust_pending,
      (select count(*) from community_customer_posts where state = 'removed')::int as cust_removed,
      (select count(*) from community_customer_media where state = 'pending')::int as media_pending,
      (select count(*) from community_customer_media where state = 'approved')::int as media_approved,
      (select count(*) from community_content_reports where status = 'open')::int as rep_community,
      (select count(*) from business_post_reports where status = 'open')::int as rep_business,
      (select count(*) from network_publishing_delegations where status = 'active')::int as deleg_active,
      (select count(*) from network_publishing_delegations where status = 'suspended')::int as deleg_suspended`);
    const body: PublishingOverview = {
      generatedAt: new Date().toISOString(),
      networkPosts: { published: n(r, 'net_published'), awaitingReview: n(r, 'net_review') },
      customerPosts: { published: n(r, 'cust_published'), pending: n(r, 'cust_pending'), removed: n(r, 'cust_removed') },
      customerMedia: { pending: n(r, 'media_pending'), approved: n(r, 'media_approved') },
      reports: { openCommunity: n(r, 'rep_community'), openBusinessPosts: n(r, 'rep_business') },
      delegations: { active: n(r, 'deleg_active'), suspended: n(r, 'deleg_suspended') },
    };
    c.header('Cache-Control', 'no-store');
    return ok(c, body);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

platformDepartmentOverviewRoutes.get('/commercial', requirePlatformRole(['billing', 'admin']), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const r = await db.execute(sql`select
      (select count(*) from subscription_plans where is_active)::int as plans_active,
      (select count(*) from subscription_plans where not is_active)::int as plans_inactive,
      (select count(*) from business_subscriptions where status = 'active')::int as active,
      (select count(*) from business_subscriptions where status = 'trialing')::int as trialing,
      (select count(*) from business_subscriptions where status in ('past_due','unpaid','incomplete'))::int as attention,
      (select count(*) from business_subscriptions where status = 'canceled')::int as canceled,
      (select count(*) from business_subscriptions where cancel_at_period_end and status in ('active','trialing'))::int as canceling`);
    const byPlan = await db.execute(sql`select p.key, p.name, count(s.id)::int as subscriptions
      from subscription_plans p left join business_subscriptions s on s.plan_id = p.id and s.status in ('active','trialing')
      group by p.id, p.key, p.name, p.sort_order order by p.sort_order, p.key`);
    const body: CommercialOverview = {
      generatedAt: new Date().toISOString(),
      plans: { active: n(r, 'plans_active'), inactive: n(r, 'plans_inactive') },
      subscriptions: { active: n(r, 'active'), trialing: n(r, 'trialing'), attention: n(r, 'attention'), canceled: n(r, 'canceled'), cancelingAtPeriodEnd: n(r, 'canceling') },
      byPlan: (byPlan.rows as Array<{ key: string; name: string; subscriptions: number }>).map((p) => ({ key: p.key, name: p.name, subscriptions: Number(p.subscriptions) })),
    };
    c.header('Cache-Control', 'no-store');
    return ok(c, body);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});
