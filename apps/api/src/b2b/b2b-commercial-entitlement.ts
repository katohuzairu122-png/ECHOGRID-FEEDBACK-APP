import { createMiddleware } from 'hono/factory';
import { eq } from 'drizzle-orm';
import type { Bindings } from '../config/env';
import { createDb, type Database } from '../db/client';
import { b2bPartnerships } from '../db/schema';
import { AppError } from '../lib/errors';
import type { TenantVariables } from '../middleware/tenant-context';
import { APPROVED_PLAN_ENTITLEMENTS } from '../communications/approved-plans';
import type { PlanEntitlements } from '../entitlements/entitlement-gate';
import { decideEntitlement, isEntitlementEnforcementOn, lookupSubscription } from '../entitlements/entitlement-enforcement';

/**
 * ENT-B2B-01: paid B2B commercial engagement (Growth or higher; the `b2b_commercial` feature).
 *
 * What this gates (NEW commercial engagement only): sending a partnership request, accepting one, sending a private message, creating or accepting a proposal.
 * What it never gates: B2B discoverability, basic directory search, participation and terms, research, notifications, reading existing history, and every way OUT of
 * an engagement (reject, cancel, withdraw, decline, terminate). A downgrade therefore never deletes or hides a historical conversation and never traps a business.
 *
 * Both parties must be entitled to start or continue a private exchange. A business that is not entitled is told only that its plan does not include the feature; the
 * counterparty's plan is never revealed (the counterparty answer is deliberately generic and identical for every non-entitled case).
 * Like every route-level entitlement it is a no-op while `ENTITLEMENT_ENFORCEMENT_ENABLED` is not exactly "true".
 */
type Ctx = { Bindings: Bindings; Variables: TenantVariables };

export const COUNTERPARTY_NOT_ENTITLED = 'B2B_COUNTERPARTY_NOT_ENTITLED';

export async function isCommercialEntitled(db: Database, businessId: string, plans: readonly PlanEntitlements[], now: Date = new Date()): Promise<boolean> {
  return decideEntitlement('b2b_commercial', await lookupSubscription(db, businessId), plans, now).allowed;
}

/** Caller must be entitled (use after `resolveTenantContext`). */
export const requireCommercialCaller = (plans: readonly PlanEntitlements[] = APPROVED_PLAN_ENTITLEMENTS) =>
  createMiddleware<Ctx>(async (c, next) => {
    if (!isEntitlementEnforcementOn(c.env)) return next();
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    try {
      if (!(await isCommercialEntitled(db as Database, c.get('businessId'), plans))) throw new AppError('Your plan does not include this feature.', 403, 'ENTITLEMENT_REQUIRED');
    } finally { c.executionCtx.waitUntil(close()); }
    return next();
  });

/** For `/partnerships/:id/...` write routes: the caller AND the other partner must both be entitled. A missing or foreign partnership falls through to the service's own 404. */
export const requireCommercialPartnership = (plans: readonly PlanEntitlements[] = APPROVED_PLAN_ENTITLEMENTS) =>
  createMiddleware<Ctx>(async (c, next) => {
    if (!isEntitlementEnforcementOn(c.env)) return next();
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    try {
      const me = c.get('businessId');
      if (!(await isCommercialEntitled(db as Database, me, plans))) throw new AppError('Your plan does not include this feature.', 403, 'ENTITLEMENT_REQUIRED');
      const id = c.req.param('id');
      if (id && /^[0-9a-f-]{36}$/i.test(id)) {
        const [row] = await (db as Database).select({ a: b2bPartnerships.businessAId, b: b2bPartnerships.businessBId }).from(b2bPartnerships).where(eq(b2bPartnerships.id, id)).limit(1);
        if (row && (row.a === me || row.b === me)) {
          const other = row.a === me ? row.b : row.a;
          if (!(await isCommercialEntitled(db as Database, other, plans))) throw new AppError('This business cannot take part in private commercial engagement right now.', 409, COUNTERPARTY_NOT_ENTITLED);
        }
      }
    } finally { c.executionCtx.waitUntil(close()); }
    return next();
  });

/** For partnership-request creation: the target (resolved by the route) must be entitled too. Same generic answer as above. */
export async function assertCounterpartyEntitled(env: Bindings, db: Database, targetBusinessId: string, plans: readonly PlanEntitlements[] = APPROVED_PLAN_ENTITLEMENTS): Promise<void> {
  if (!isEntitlementEnforcementOn(env)) return;
  if (!(await isCommercialEntitled(db, targetBusinessId, plans))) throw new AppError('This business cannot take part in private commercial engagement right now.', 409, COUNTERPARTY_NOT_ENTITLED);
}

/**
 * B2B-EXT-05A: whether this caller receives FULL commercial directory information. True while enforcement is off (nothing changes) or when the caller's plan includes
 * `b2b_commercial`; false means the caller gets only the free preview allowlist (b2b-preview-allowlist.ts). Discoverability itself is never refused.
 */
export async function hasFullDirectoryAccess(env: Bindings, db: Database, businessId: string, plans: readonly PlanEntitlements[] = APPROVED_PLAN_ENTITLEMENTS): Promise<boolean> {
  if (!isEntitlementEnforcementOn(env)) return true;
  return isCommercialEntitled(db, businessId, plans);
}
