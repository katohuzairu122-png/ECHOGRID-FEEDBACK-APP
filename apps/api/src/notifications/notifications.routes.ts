import { Hono } from 'hono';
import { z } from 'zod';
import { MAX_POINTS_ADJUSTMENT } from '@echo-grid-feedback/shared-types';
import { LoyaltyAccountService } from '../loyalty/loyalty-account.service';
import { resolveActiveProgramme } from '../loyalty/programs/program.service';
import { welcomeGiftLedgerId, WELCOME_GIFT_NOTE } from '../loyalty/welcome-gift-ledger';
import { syncRewardNotifications } from '../loyalty/reward-notifications.service';
import { and, desc, eq, gte, isNull, lte, sql } from 'drizzle-orm';
import { businessCustomerMemberships, customerOnboardingEvents, customers, loyaltyAccounts, loyaltyTransactions } from '../db/schema';
import { AppError } from '../lib/errors';
import {
  updateNotificationPreferencesSchema,
  updateBusinessNotificationSettingsSchema,
  STAFF_NOTIFICATION_EVENT_TYPES,
} from '@echo-grid-feedback/shared-types';
import type { Bindings } from '../config/env';
import { createDb } from '../db/client';
import { createRepositories } from '../repositories';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { resolveTenantContext, type TenantVariables } from '../middleware/tenant-context';
import { requirePermission } from '../middleware/require-permission';
import { requireBusinessWideAccess } from '../middleware/require-business-wide-access';
import type { AuditVariables } from '../middleware/audit';
import { parseJsonBody } from '../lib/validate';
import { parseListPagination } from '../lib/list-pagination';
import { ok } from '../lib/response';
import { NotificationService } from './notification.service';

type Env = {
  Bindings: Bindings;
  Variables: AuthVariables & TenantVariables & AuditVariables;
};

/**
 * Staff-facing notification surface (Notifications Block 4). Every route
 * needs tenant context, same shape as feedbackRoutes/loyaltyRoutes. Two
 * distinct trust levels live in this one file, on purpose -- both are
 * "notifications," but they're genuinely different capabilities:
 *
 * - /preferences: SELF-service, no permission required beyond being an
 *   active member (resolveTenantContext already enforces that). Any staff
 *   member can control their own notifications, same reasoning as a
 *   customer managing their own loyalty account needing no special grant.
 * - /settings, and the send log below: business-WIDE configuration and
 *   visibility, gated by notifications:view/:manage (Owner/Admin/Manager
 *   only) -- these affect every recipient at the business and have real
 *   cost implications (the SMS cap), not just the caller's own experience.
 */
export const notificationsRoutes = new Hono<Env>();

notificationsRoutes.use('*', authenticate, resolveTenantContext);

async function assertCurrentOwner(repos: ReturnType<typeof createRepositories>, actorId: string, businessId: string) {
  for (const grant of await repos.userBusinessRoles.listForUserAtBusiness(actorId, businessId)) {
    if (grant.branchId === null && (await repos.roles.findById(grant.roleId, businessId))?.name === 'Owner') return;
  }
  throw new AppError('Business owner access required.', 403, 'OWNER_ACCESS_REQUIRED');
}

/** NOTIFY-01D: explicitly confirmed points gift, using the points service and the real first-join event. */
notificationsRoutes.post('/member-enrollments/:eventId/welcome-gift', requireBusinessWideAccess,
  requirePermission('notifications:view'), requirePermission('loyalty:accounts:view'),
  requirePermission('loyalty:adjust'), requirePermission('rewards:manage'), async (c) => {
    if (c.get('impersonatedBy') || c.get('cashier') || c.get('branchId')) {
      throw new AppError('Business owner access required.', 403, 'OWNER_ACCESS_REQUIRED');
    }
    const parsed = z.uuid().safeParse(c.req.param('eventId'));
    if (!parsed.success) throw new AppError('Enrollment not found.', 404, 'NOT_FOUND');
    const body = await parseJsonBody(c.req.raw, z.strictObject({
      points: z.number().int().min(1).max(MAX_POINTS_ADJUSTMENT), confirm: z.literal(true),
    }));
    const businessId = c.get('businessId');
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    try {
      await assertCurrentOwner(createRepositories(db), c.get('userId'), businessId);
      const gift = await new LoyaltyAccountService(db).grantWelcomePoints({
        businessId, eventId: parsed.data, points: body.points, actorUserId: c.get('userId'),
      });
      await syncRewardNotifications(db, { customerId: gift.customerId, businessId });
      if (!gift.replayed) c.set('auditMetadata', { action: 'loyalty.welcome_gift_granted',
        entityType: 'loyalty_account', entityId: gift.accountId, details: { points: gift.points } });
      c.header('Cache-Control', 'private, no-store');
      return ok(c, { points: gift.points, replayed: gift.replayed });
    } finally {
      c.executionCtx.waitUntil(close());
    }
  });

/** NOTIFY-01C.1: recent first joins, read from committed, non-erased onboarding history.
 * Only a current business-wide Owner with both viewing permissions may see this feed.
 * No recipient contact details, external deliveries, awards or personal copies of the history. */
notificationsRoutes.get('/member-enrollments', requireBusinessWideAccess, requirePermission('notifications:view'), requirePermission('loyalty:accounts:view'), async (c) => {
  if (c.get('impersonatedBy') || c.get('cashier') || c.get('branchId')) {
    throw new AppError('Business owner access required.', 403, 'OWNER_ACCESS_REQUIRED');
  }
  const businessId = c.get('businessId');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const repos = createRepositories(db);
    await assertCurrentOwner(repos, c.get('userId'), businessId);
    const canAdjust = c.get('permissions').has('loyalty:adjust') && c.get('permissions').has('rewards:manage');
    const programme = canAdjust ? await resolveActiveProgramme(db, businessId) : null;
    const canGift = programme?.kind === 'programme' && (programme.type === 'LP-02' || programme.type === 'LP-03');
    const until = new Date();
    const since = new Date(until.getTime() - 86_400_000);
    const e = customerOnboardingEvents;
    const m = businessCustomerMemberships;
    const rows = await db.select({
      id: e.id, customerId: customers.id, name: sql<string | null>`coalesce(${customers.displayName}, ${customers.fullName})`,
      occurredAt: e.occurredAt, giftPoints: loyaltyTransactions.points, total: sql<number>`count(*) over()::int`,
    }).from(e)
      .innerJoin(m, and(eq(m.id, e.membershipId), eq(m.businessId, e.businessId), eq(m.customerId, e.customerId)))
      .innerJoin(customers, eq(customers.id, m.customerId))
      .leftJoin(loyaltyAccounts, and(eq(loyaltyAccounts.membershipId, m.id), eq(loyaltyAccounts.businessId, e.businessId), eq(loyaltyAccounts.customerId, m.customerId)))
      .leftJoin(loyaltyTransactions, and(eq(loyaltyTransactions.id, welcomeGiftLedgerId(loyaltyAccounts.id)), eq(loyaltyTransactions.loyaltyAccountId, loyaltyAccounts.id), eq(loyaltyTransactions.type, 'adjustment'), eq(loyaltyTransactions.notes, WELCOME_GIFT_NOTE)))
      .where(and(eq(e.businessId, businessId), eq(e.isRejoin, false), isNull(e.erasedAt),
        eq(m.status, 'active'), eq(m.isDeleted, false), eq(customers.isDeleted, false),
        eq(customers.status, 'active'), gte(e.occurredAt, since), lte(e.occurredAt, until)))
      .orderBy(desc(e.occurredAt), desc(e.id)).limit(20);
    c.header('Cache-Control', 'private, no-store');
    return ok(c, { businessId, since: since.toISOString(), until: until.toISOString(),
      total: rows[0]?.total ?? 0, canGift, canMessage: c.get('permissions').has('messages:send'),
      members: rows.map(({ id, customerId, name, occurredAt, giftPoints }) => ({ id, customerId, name, giftPoints, occurredAt: occurredAt.toISOString() })) });
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

notificationsRoutes.get('/preferences', async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const repos = createRepositories(db);
    const service = new NotificationService(repos, c.env.JOBS);
    const preferences = await service.listMaterializedPreferences(
      c.get('businessId'),
      { userId: c.get('userId') },
      STAFF_NOTIFICATION_EVENT_TYPES,
    );
    return ok(c, preferences);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

notificationsRoutes.patch('/preferences', async (c) => {
  const body = await parseJsonBody(c.req.raw, updateNotificationPreferencesSchema);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const repos = createRepositories(db);
    const businessId = c.get('businessId');
    const recipient = { userId: c.get('userId') };

    for (const pref of body.preferences) {
      await repos.notificationPreferences.setPreference(
        businessId,
        recipient,
        pref.eventType,
        pref.channel,
        pref.enabled,
      );
    }

    const service = new NotificationService(repos, c.env.JOBS);
    const preferences = await service.listMaterializedPreferences(
      businessId,
      recipient,
      STAFF_NOTIFICATION_EVENT_TYPES,
    );
    return ok(c, preferences);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

notificationsRoutes.get('/settings', requireBusinessWideAccess, requirePermission('notifications:view'), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const settings = await createRepositories(db).businessNotificationSettings.getOrCreateDefaults(
      c.get('businessId'),
    );
    return ok(c, settings);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

notificationsRoutes.patch('/settings', requireBusinessWideAccess, requirePermission('notifications:manage'), async (c) => {
  const body = await parseJsonBody(c.req.raw, updateBusinessNotificationSettingsSchema);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const settings = await createRepositories(db).businessNotificationSettings.update(
      c.get('businessId'),
      body,
      c.get('userId'),
    );
    c.set('auditMetadata', {
      action: 'notifications.settings_updated',
      entityType: 'business_notification_settings',
      entityId: settings.id,
    });
    return ok(c, settings);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

/** Send log -- what has actually gone out, for support/debugging. Requires
 * notifications:view since entries can include a recipient's email/phone
 * (recipientAddress), not just aggregate counts. */
notificationsRoutes.get('/', requireBusinessWideAccess, requirePermission('notifications:view'), async (c) => {
  const url = new URL(c.req.url);
  const { limit, offset } = parseListPagination(url.searchParams, 200);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const items = await createRepositories(db).notifications.listForBusiness(c.get('businessId'), {
      limit,
      offset,
    });
    return ok(c, items);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});
