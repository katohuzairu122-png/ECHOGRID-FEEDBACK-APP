import { Hono } from 'hono';
import { createMiddleware } from 'hono/factory';
import { z } from 'zod';
import type { Bindings } from '../config/env';
import { createDb, type Database } from '../db/client';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { resolveTenantContext, type TenantVariables } from '../middleware/tenant-context';
import { requireEntitlement } from '../entitlements/entitlement-enforcement';
import { requirePermission } from '../middleware/require-permission';
import { authorizedBranchId } from '../rbac/branch-access';
import { AppError } from '../lib/errors';
import { ok } from '../lib/response';
import { fromMilli, moneyScaleFor } from '../loyalty/money-storage';
import { isLoyaltyAnalyticsEnabled } from './loyalty-analytics-flag';
import { summariseLoyaltyAnalytics, type LoyaltyAnalytics } from './loyalty-analytics';
import { MAX_PERIOD_DAYS, loadInputs, resolveWindow } from './loyalty-analytics.data';
import { MAX_TOP_CONTRIBUTOR_SHARE_PERCENT, minCellSizeFor } from './privacy-policy';

type Env = { Bindings: Bindings; Variables: AuthVariables & TenantVariables };

/** Privacy policy for these internal aggregates (CCP-OD-07): minimum distinct customers per cell and the single-customer dominance limit. Fixed server-side; never client-supplied. */
const MIN_CELL_SIZE = minCellSizeFor('internal');
const DAY_MS = 86_400_000;

const gate = createMiddleware<{ Bindings: Bindings }>(async (c, next) => {
  if (!isLoyaltyAnalyticsEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
  await next();
});

/** Either an explicit UTC interval, or an inclusive range of LOCAL calendar days in the business's (or the branch's) time zone. Never both. */
const query = z.union([
  z.strictObject({ from: z.iso.datetime(), to: z.iso.datetime(), branchId: z.uuid().optional() }),
  z.strictObject({ fromDate: z.string(), toDate: z.string(), branchId: z.uuid().optional() }),
]);

/** BigInt-safe JSON: money leaves as decimal text at the business's storage scale, never as a float. */
function render(a: LoyaltyAnalytics, scale: number) {
  const money = (m: bigint) => fromMilli(m, scale);
  const est = (e: LoyaltyAnalytics['estimates']['averageConfirmedPerCustomer']) => (e ? { basis: e.basis, value: money(e.valueMilli), assumption: e.assumption } : null);
  const cells = (b: LoyaltyAnalytics['byBranch']) => ({ basis: b.basis, withheld: b.withheld, cells: b.cells.map((x) => ({ key: x.key, customers: x.customers, total: money(x.totalMilli) })) });
  const v = a.verified;
  return {
    verified: {
      basis: v.basis, confirmedPurchases: v.confirmedPurchases, confirmedCustomers: v.confirmedCustomers, confirmedTotal: money(v.confirmedTotalMilli),
      excludedRefunded: { purchases: v.excludedRefunded.purchases, total: money(v.excludedRefunded.totalMilli) },
      excludedReversed: { purchases: v.excludedReversed.purchases, total: money(v.excludedReversed.totalMilli) },
    },
    estimates: { averageConfirmedPerCustomer: est(a.estimates.averageConfirmedPerCustomer), projectedPeriodConfirmedTotal: est(a.estimates.projectedPeriodConfirmedTotal) },
    engagement: a.engagement,
    byBranch: cells(a.byBranch),
    byChannel: cells(a.byChannel),
  };
}

/**
 * CONT-18: read-only loyalty analytics. Generic 404 unless LOYALTY_ANALYTICS_ENABLED is exactly "true" (before authentication). Needs `analytics:view`; a branch
 * role is locked to its own branch. Figures come ONLY from recorded purchase events; verified and estimated values are labelled apart and a QR scan or check-in
 * is never counted as a sale. No customer identifier is returned; responses are not cacheable.
 */
export const loyaltyAnalyticsRoutes = new Hono<Env>();
loyaltyAnalyticsRoutes.use('*', gate, authenticate, resolveTenantContext, requireEntitlement('analytics_advanced'));

loyaltyAnalyticsRoutes.get('/summary', requirePermission('analytics:view'), async (c) => {
  const parsed = query.safeParse(c.req.query());
  if (!parsed.success) throw new AppError('Invalid query.', 400, 'VALIDATION_ERROR');
  const branchId = authorizedBranchId(c.var, parsed.data.branchId);
  const businessId = c.get('businessId');

  c.header('Cache-Control', 'no-store');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const win = await resolveWindow(db as Database, businessId, branchId, parsed.data);
    const { from, to, days, timezone } = win;
    const { facts, checkIns } = await loadInputs(db as Database, businessId, branchId, from, to);
    // Elapsed days are bounded by the request window: a window wholly in the past is complete, so no projection is offered for it.
    const nowMs = Date.now();
    const periodDays = days ?? Math.max(1, Math.ceil((to.getTime() - from.getTime()) / DAY_MS));
    const elapsedDays = Math.min(periodDays, Math.floor((nowMs - from.getTime()) / DAY_MS));
    const inProgress = nowMs < to.getTime() && elapsedDays >= 1;
    const scale = await moneyScaleFor(db as Database, businessId);
    const result = summariseLoyaltyAnalytics(facts, { minCellSize: MIN_CELL_SIZE, maxTopSharePercent: MAX_TOP_CONTRIBUTOR_SHARE_PERCENT, engagement: { qrScans: null, checkIns }, ...(inProgress ? { period: { elapsedDays, periodDays } } : {}) });
    return ok(c, { period: { from: from.toISOString(), to: to.toISOString(), inProgress, timezone, localDays: days }, scope: branchId ? 'branch' : 'business', ...render(result, scale) });
  } finally { c.executionCtx.waitUntil(close()); }
});
