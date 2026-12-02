import { Hono } from 'hono';
import { createMiddleware } from 'hono/factory';
import { z } from 'zod';
import type { Bindings } from '../../config/env';
import { authenticate, type AuthVariables } from '../../middleware/authenticate';
import { resolveTenantContext, type TenantVariables } from '../../middleware/tenant-context';
import { requirePermission } from '../../middleware/require-permission';
import { requireBusinessWideAccess } from '../../middleware/require-business-wide-access';
import { parseJsonBody } from '../../lib/validate';
import { ok } from '../../lib/response';
import { AppError } from '../../lib/errors';
import { isPromotionsEnabled } from './promotion-flag';
import { parsePromotion, simulatePromotion, UNAPPROVED_POLICY } from './promotion';

type Env = { Bindings: Bindings; Variables: AuthVariables & TenantVariables };

/**
 * CONT-05: promotion PREVIEW. A calculation of what a promotion would add to a sample purchase, plus the overlay engine's live verdict (always a
 * refusal until the Owner approves an overlay policy). Stateless: nothing is stored or awarded, so no migration. `rewards:manage` and business-wide
 * access (no cashier). A generic 404 unless LOYALTY_PROMOTIONS_ENABLED is exactly "true", before authentication.
 */
export const promotionRoutes = new Hono<Env>();
const gate = createMiddleware<{ Bindings: Bindings }>(async (c, next) => {
  if (!isPromotionsEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
  await next();
});
promotionRoutes.use('*', gate, authenticate, resolveTenantContext);

const bodySchema = z.strictObject({
  definition: z.record(z.string(), z.unknown()),
  sample: z.strictObject({
    purchaseAmount: z.string().regex(/^\d{1,12}(\.\d{1,3})?$/),
    basePoints: z.number().int().min(0).max(1_000_000_000),
    customerAwardsInPeriod: z.number().int().min(0).max(1_000_000).default(0),
    spentPoints: z.number().int().min(0).max(1_000_000_000).default(0),
    at: z.string().optional(),
  }),
});

promotionRoutes.post('/preview', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const body = await parseJsonBody(c.req.raw, bodySchema);
  const parsed = parsePromotion(body.definition);
  if (!parsed.ok) throw new AppError(parsed.errors.join(' '), 422, 'PROMOTION_INVALID');
  const at = body.sample.at === undefined ? new Date() : new Date(body.sample.at);
  if (Number.isNaN(at.getTime())) throw new AppError('sample.at must be an ISO date-time.', 400, 'VALIDATION_ERROR');
  const result = simulatePromotion(parsed.definition, {
    businessId: c.get('businessId'),
    now: at,
    purchaseAmount: body.sample.purchaseAmount,
    basePoints: body.sample.basePoints,
    customerAwardsInPeriod: body.sample.customerAwardsInPeriod,
    spentPoints: body.sample.spentPoints,
    existingAwardKeys: new Set(),
    awardKey: 'preview',
  }, UNAPPROVED_POLICY);
  c.header('Cache-Control', 'no-store');
  return ok(c, { ...result, awarded: false, policy: { version: UNAPPROVED_POLICY.version, status: UNAPPROVED_POLICY.status } });
});
