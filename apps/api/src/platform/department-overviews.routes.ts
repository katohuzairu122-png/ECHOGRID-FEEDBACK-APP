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

export interface GovernanceOverview {
  generatedAt: string;
  cases: { open: number; escalated: number; underReview: number; decidedLast30Days: number };
  overrides: { requested: number; approved: number; executedLast30Days: number };
  customerSanctionsLast30Days: { warning: number; limit: number; suspend: number; ban: number; lift: number };
  legal: { documents: number };
}

export interface CommunicationsOverview {
  generatedAt: string;
  supportCases: { open: number; triaged: number; escalated: number; resolvedLast30Days: number };
  supportAppeals: { submitted: number; reviewRequired: number };
  messagingPolicy: { newConversationsPerStaffPerHour: number; newConversationsPerBusinessPerHour: number; version: number } | null;
}

export interface AccessOverview {
  generatedAt: string;
  staff: { admin: number; support: number; billing: number; suspended: number };
  ownerDesignated: boolean;
  activity: { auditEventsLast24Hours: number; auditEventsLast7Days: number; staffActionsLast7Days: number };
}

/**
 * Governance, communications and access overviews are ADMIN-ONLY, like the workspaces they summarise. Confidential complaints about platform staff are
 * deliberately NOT counted here: even a count would tell a complained-about administrator that a complaint exists (independent-governance design).
 */
platformDepartmentOverviewRoutes.get('/governance', requirePlatformRole(['admin']), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const r = await db.execute(sql`select
      (select count(*) from governance_cases where status = 'open')::int as c_open,
      (select count(*) from governance_cases where status = 'escalated')::int as c_escalated,
      (select count(*) from governance_cases where status = 'under_review')::int as c_review,
      (select count(*) from governance_cases where status = 'decided' and decided_at > now() - interval '30 days')::int as c_decided,
      (select count(*) from governance_overrides where status = 'requested')::int as o_requested,
      (select count(*) from governance_overrides where status = 'approved')::int as o_approved,
      (select count(*) from governance_overrides where status = 'executed' and status_changed_at > now() - interval '30 days')::int as o_executed,
      (select count(*) from customer_sanctions where action = 'warning' and created_at > now() - interval '30 days')::int as s_warning,
      (select count(*) from customer_sanctions where action = 'limit' and created_at > now() - interval '30 days')::int as s_limit,
      (select count(*) from customer_sanctions where action = 'suspend' and created_at > now() - interval '30 days')::int as s_suspend,
      (select count(*) from customer_sanctions where action = 'ban' and created_at > now() - interval '30 days')::int as s_ban,
      (select count(*) from customer_sanctions where action = 'lift' and created_at > now() - interval '30 days')::int as s_lift,
      (select count(*) from legal_documents)::int as docs`);
    const body: GovernanceOverview = {
      generatedAt: new Date().toISOString(),
      cases: { open: n(r, 'c_open'), escalated: n(r, 'c_escalated'), underReview: n(r, 'c_review'), decidedLast30Days: n(r, 'c_decided') },
      overrides: { requested: n(r, 'o_requested'), approved: n(r, 'o_approved'), executedLast30Days: n(r, 'o_executed') },
      customerSanctionsLast30Days: { warning: n(r, 's_warning'), limit: n(r, 's_limit'), suspend: n(r, 's_suspend'), ban: n(r, 's_ban'), lift: n(r, 's_lift') },
      legal: { documents: n(r, 'docs') },
    };
    c.header('Cache-Control', 'no-store');
    return ok(c, body);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

platformDepartmentOverviewRoutes.get('/communications', requirePlatformRole(['admin']), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const r = await db.execute(sql`select
      (select count(*) from gov_eng_support_cases where status = 'open')::int as s_open,
      (select count(*) from gov_eng_support_cases where status = 'triaged')::int as s_triaged,
      (select count(*) from gov_eng_support_cases where status = 'escalated')::int as s_escalated,
      (select count(*) from gov_eng_support_cases where status = 'resolved' and updated_at > now() - interval '30 days')::int as s_resolved,
      (select count(*) from gov_eng_support_appeals where status = 'submitted')::int as a_submitted,
      (select count(*) from gov_eng_support_appeals where status = 'review_required')::int as a_review`);
    const policy = (await db.execute(sql`select new_conversations_per_staff_per_hour as staff, new_conversations_per_business_per_hour as business, version
      from platform_messaging_policy order by updated_at desc limit 1`)).rows[0] as { staff: number; business: number; version: number } | undefined;
    const body: CommunicationsOverview = {
      generatedAt: new Date().toISOString(),
      supportCases: { open: n(r, 's_open'), triaged: n(r, 's_triaged'), escalated: n(r, 's_escalated'), resolvedLast30Days: n(r, 's_resolved') },
      supportAppeals: { submitted: n(r, 'a_submitted'), reviewRequired: n(r, 'a_review') },
      messagingPolicy: policy ? { newConversationsPerStaffPerHour: Number(policy.staff), newConversationsPerBusinessPerHour: Number(policy.business), version: Number(policy.version) } : null,
    };
    c.header('Cache-Control', 'no-store');
    return ok(c, body);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

platformDepartmentOverviewRoutes.get('/access', requirePlatformRole(['admin']), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const r = await db.execute(sql`select
      (select count(*) from users where platform_role = 'admin' and status = 'active')::int as admins,
      (select count(*) from users where platform_role = 'support' and status = 'active')::int as support,
      (select count(*) from users where platform_role = 'billing' and status = 'active')::int as billing,
      (select count(*) from users where platform_role is not null and status <> 'active')::int as suspended,
      exists (select 1 from platform_owner_designations where ended_at is null) as owner_designated,
      (select count(*) from audit_log where created_at > now() - interval '24 hours')::int as a24,
      (select count(*) from audit_log where created_at > now() - interval '7 days')::int as a7,
      (select count(*) from audit_log a join users u on u.id = a.actor_user_id where u.platform_role is not null and a.created_at > now() - interval '7 days')::int as staff7`);
    const body: AccessOverview = {
      generatedAt: new Date().toISOString(),
      staff: { admin: n(r, 'admins'), support: n(r, 'support'), billing: n(r, 'billing'), suspended: n(r, 'suspended') },
      ownerDesignated: r.rows[0]?.owner_designated === true,
      activity: { auditEventsLast24Hours: n(r, 'a24'), auditEventsLast7Days: n(r, 'a7'), staffActionsLast7Days: n(r, 'staff7') },
    };
    c.header('Cache-Control', 'no-store');
    return ok(c, body);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

export interface OperationsOverview {
  generatedAt: string;
  environment: string;
  release: string | null;
  database: 'reachable';
  alertDeliveryConfigured: boolean;
  jobs: { mediaFailedLast7Days: number; mediaStalled: number; shuffleDeliveriesFailedLast24Hours: number };
  payments: { providerEventConflicts: number; providerEventConflictsLast7Days: number };
}

export interface ConfigurationOverview {
  generatedAt: string;
  environment: string;
  controls: Array<{ key: string; enabled: boolean }>;
}

/**
 * PCC-13: read-only operations signals, admin-only. `database` is "reachable" because this very response was produced by a successful query; there is no
 * synthetic health probe and no uptime figure (none is recorded). Queue dead letters raise an operator alert at the time they happen and are not stored, so
 * they are not counted here. Nothing here triggers an action: the existing test-alert route stays the only way to exercise alert delivery.
 */
platformDepartmentOverviewRoutes.get('/operations', requirePlatformRole(['admin']), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const r = await db.execute(sql`select
      (select count(*) from network_official_media_jobs where state = 'FAILED' and updated_at > now() - interval '7 days')::int as media_failed,
      (select count(*) from network_official_media_jobs where state in ('PROCESSING','MODERATION_PENDING') and lease_until < now())::int as media_stalled,
      (select count(*) from shuffle_notification_deliveries where state = 'failed' and created_at > now() - interval '24 hours')::int as deliveries_failed,
      (select count(*) from stripe_provider_event_conflicts)::int as conflicts,
      (select count(*) from stripe_provider_event_conflicts where detected_at > now() - interval '7 days')::int as conflicts7`);
    const body: OperationsOverview = {
      generatedAt: new Date().toISOString(),
      environment: String(c.env.ENVIRONMENT ?? 'unknown'),
      release: c.env.GOV_ENG_RELEASE_SHA ? String(c.env.GOV_ENG_RELEASE_SHA).slice(0, 12) : null,
      database: 'reachable',
      alertDeliveryConfigured: Boolean(c.env.OPS_ALERT_WEBHOOK_URL),
      jobs: { mediaFailedLast7Days: n(r, 'media_failed'), mediaStalled: n(r, 'media_stalled'), shuffleDeliveriesFailedLast24Hours: n(r, 'deliveries_failed') },
      payments: { providerEventConflicts: n(r, 'conflicts'), providerEventConflictsLast7Days: n(r, 'conflicts7') },
    };
    c.header('Cache-Control', 'no-store');
    return ok(c, body);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

/**
 * PCC-14: the feature controls exactly as deployed, read-only, admin-only. Only variables named `*_ENABLED` whose value is the literal "true" or "false" are
 * listed, so no secret, URL or free-text setting can appear. Runtime changes are NOT offered: controls change only through governed deployments until the
 * Owner decides which keys may be runtime-changeable and under which approval.
 */
platformDepartmentOverviewRoutes.get('/configuration', requirePlatformRole(['admin']), async (c) => {
  const controls = Object.entries(c.env as unknown as Record<string, unknown>)
    .filter(([key, value]) => /^[A-Z][A-Z0-9_]*_ENABLED$/.test(key) && (value === 'true' || value === 'false'))
    .map(([key, value]) => ({ key, enabled: value === 'true' }))
    .sort((a, b) => a.key.localeCompare(b.key));
  const body: ConfigurationOverview = { generatedAt: new Date().toISOString(), environment: String(c.env.ENVIRONMENT ?? 'unknown'), controls };
  c.header('Cache-Control', 'no-store');
  return ok(c, body);
});
