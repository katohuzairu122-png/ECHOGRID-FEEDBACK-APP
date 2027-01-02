import { createMiddleware } from 'hono/factory';
import { and, eq, inArray, or } from 'drizzle-orm';
import type { Bindings } from '../config/env';
import { createDb, type Database } from '../db/client';
import { b2bPartnerships, businessSubscriptions, subscriptionPlans } from '../db/schema';
import { AppError } from '../lib/errors';
import type { TenantVariables } from '../middleware/tenant-context';
import { APPROVED_PLAN_ENTITLEMENTS } from '../communications/approved-plans';
import type { GatedFeature, PlanEntitlements } from '../entitlements/entitlement-gate';
import { decideEntitlement } from '../entitlements/entitlement-enforcement';

/**
 * ENT-B2B-01: permanent paid-access boundary. The generic entitlement rollout
 * flag must not make B2B commercial detail or private engagement public.
 * Discovery, participation, generic notices and relationship exits stay separate.
 */
type Ctx = { Bindings: Bindings; Variables: TenantVariables };

export const COUNTERPARTY_NOT_ENTITLED = 'B2B_COUNTERPARTY_NOT_ENTITLED';

type CommercialSubscription = {
  status: string | null;
  planKey: string | null;
  trialEndsAt: Date | null;
  currentPeriodEnd: Date | null;
};

export function allowsCommercialSubscription(
  subscription: CommercialSubscription,
  now: Date,
  plans: readonly PlanEntitlements[] = APPROVED_PLAN_ENTITLEMENTS,
): boolean {
  return allowsFeatureSubscription('b2b_commercial', subscription, now, plans);
}

/** The shared paid-access rule for one gated feature (also used by Community self-service): a stale `active` mirror past its recorded paid period never confers access. */
export function allowsFeatureSubscription(
  feature: GatedFeature,
  subscription: CommercialSubscription,
  now: Date,
  plans: readonly PlanEntitlements[] = APPROVED_PLAN_ENTITLEMENTS,
): boolean {
  if (!Number.isFinite(now.getTime())) return false;
  // A stale active mirror must not confer access beyond a recorded paid period.
  // Older active rows without a period retain the existing status-based rule.
  const end = subscription.currentPeriodEnd;
  if (subscription.status === 'active' && end !== null &&
      (!Number.isFinite(end.getTime()) || end.getTime() <= now.getTime())) return false;
  return decideEntitlement(feature, subscription, plans, now).allowed;
}

export async function isCommercialEntitled(db: Pick<Database, 'select'>, businessId: string, plans: readonly PlanEntitlements[] = APPROVED_PLAN_ENTITLEMENTS, now: Date = new Date()): Promise<boolean> {
  return (await entitledCommercialBusinesses(db, [businessId], now, plans)).has(businessId);
}

/** Batch relationship entitlement checks without exposing plans, periods or trials to callers. */
export async function entitledCommercialBusinesses(
  db: Pick<Database, 'select'>,
  businessIds: readonly string[],
  now = new Date(),
  plans: readonly PlanEntitlements[] = APPROVED_PLAN_ENTITLEMENTS,
  lock = false,
): Promise<Set<string>> {
  const ids = [...new Set(businessIds)];
  if (ids.length === 0) return new Set();
  const query = db.select({
    id: businessSubscriptions.businessId,
    status: businessSubscriptions.status,
    planKey: subscriptionPlans.key,
    trialEndsAt: businessSubscriptions.trialEndsAt,
    currentPeriodEnd: businessSubscriptions.currentPeriodEnd,
  }).from(businessSubscriptions)
    .innerJoin(subscriptionPlans, eq(subscriptionPlans.id, businessSubscriptions.planId))
    .where(inArray(businessSubscriptions.businessId, ids));
  const rows = lock
    ? await query.orderBy(businessSubscriptions.businessId).for('share', { of: businessSubscriptions })
    : await query;
  return new Set(rows.filter((row) => allowsCommercialSubscription(row, now, plans)).map((row) => row.id));
}

/** Use inside the same transaction as the authorized private read or write. */
export async function requireCommercialPair(tx: Parameters<Parameters<Database['transaction']>[0]>[0], me: string, other: string, now = new Date()): Promise<void> {
  const allowed = await entitledCommercialBusinesses(tx, [me, other], now, APPROVED_PLAN_ENTITLEMENTS, true);
  if (!allowed.has(me)) throw new AppError('Your plan does not include this feature.', 403, 'ENTITLEMENT_REQUIRED');
  if (!allowed.has(other)) throw new AppError('This business cannot take part in private commercial engagement right now.', 409, COUNTERPARTY_NOT_ENTITLED);
}

/** Caller must be entitled (use after `resolveTenantContext`). */
export const requireCommercialCaller = (plans: readonly PlanEntitlements[] = APPROVED_PLAN_ENTITLEMENTS) =>
  createMiddleware<Ctx>(async (c, next) => {
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    try {
      if (!(await isCommercialEntitled(db as Database, c.get('businessId'), plans))) throw new AppError('Your plan does not include this feature.', 403, 'ENTITLEMENT_REQUIRED');
    } finally { c.executionCtx.waitUntil(close()); }
    return next();
  });

/** For `/partnerships/:id/...` write routes: the caller AND the other partner must both be entitled. A missing or foreign partnership falls through to the service's own 404. */
export const requireCommercialPartnership = (plans: readonly PlanEntitlements[] = APPROVED_PLAN_ENTITLEMENTS) =>
  createMiddleware<Ctx>(async (c, next) => {
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    try {
      const me = c.get('businessId');
      if (!(await isCommercialEntitled(db as Database, me, plans))) throw new AppError('Your plan does not include this feature.', 403, 'ENTITLEMENT_REQUIRED');
      const id = c.req.param('id');
      if (id && /^[0-9a-f-]{36}$/i.test(id)) {
        const [row] = await (db as Database).select({ a: b2bPartnerships.businessAId, b: b2bPartnerships.businessBId }).from(b2bPartnerships).where(and(eq(b2bPartnerships.id, id), or(eq(b2bPartnerships.businessAId, me), eq(b2bPartnerships.businessBId, me)))).limit(1);
        if (row && (row.a === me || row.b === me)) {
          const other = row.a === me ? row.b : row.a;
          if (!(await isCommercialEntitled(db as Database, other, plans))) throw new AppError('This business cannot take part in private commercial engagement right now.', 409, COUNTERPARTY_NOT_ENTITLED);
        }
      }
    } finally { c.executionCtx.waitUntil(close()); }
    return next();
  });

/** For partnership-request creation: the target (resolved by the route) must be entitled too. Same generic answer as above. */
export async function assertCounterpartyEntitled(_env: Bindings, db: Database, targetBusinessId: string, plans: readonly PlanEntitlements[] = APPROVED_PLAN_ENTITLEMENTS): Promise<void> {
  if (!(await isCommercialEntitled(db, targetBusinessId, plans))) throw new AppError('This business cannot take part in private commercial engagement right now.', 409, COUNTERPARTY_NOT_ENTITLED);
}

/** Directory projections never fall back to full detail when rollout controls are off. */
export async function hasFullDirectoryAccess(_env: Bindings, db: Database, businessId: string, plans: readonly PlanEntitlements[] = APPROVED_PLAN_ENTITLEMENTS): Promise<boolean> {
  return isCommercialEntitled(db, businessId, plans);
}
