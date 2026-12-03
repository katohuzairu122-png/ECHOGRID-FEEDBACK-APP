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
import { PromotionService } from './promotion.service';
import { createDb } from '../../db/client';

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

/**
 * CCP-FINAL-02 persistence (migration 0131, not applied anywhere). Definitions are stored as drafts and moved through draft/active/paused/ended; the award attribution
 * records for a promotion are listed read-only. Awarding is never triggered from here and no policy is approved, so no attribution is created by these routes.
 */
const uuidParam = z.string().uuid();
async function withService<T>(c: { env: Bindings; executionCtx: { waitUntil(p: Promise<unknown>): void } }, fn: (s: PromotionService) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  c.executionCtx.waitUntil(close());
  return fn(new PromotionService(db));
}
const idOf = (raw: string): string => { const r = uuidParam.safeParse(raw); if (!r.success) throw new AppError('Not found.', 404, 'NOT_FOUND'); return r.data; };

promotionRoutes.post('/', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const body = await parseJsonBody(c.req.raw, z.strictObject({ definition: z.record(z.string(), z.unknown()) }));
  const row = await withService(c, (s) => s.create(c.get('businessId'), c.get('userId'), body.definition));
  c.header('Cache-Control', 'no-store');
  return ok(c, { promotion: row }, 201);
});
promotionRoutes.get('/', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  c.header('Cache-Control', 'no-store');
  return ok(c, { promotions: await withService(c, (s) => s.list(c.get('businessId'))) });
});
promotionRoutes.get('/:id', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  c.header('Cache-Control', 'no-store');
  return ok(c, { promotion: await withService(c, (s) => s.get(c.get('businessId'), idOf(c.req.param('id')))) });
});
for (const [path, to] of [['activate', 'active'], ['pause', 'paused'], ['end', 'ended']] as const) {
  promotionRoutes.post(`/:id/${path}`, requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
    c.header('Cache-Control', 'no-store');
    return ok(c, { promotion: await withService(c, (s) => s.transition(c.get('businessId'), idOf(c.req.param('id')), to, new Date())) });
  });
}
promotionRoutes.get('/:id/awards', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  c.header('Cache-Control', 'no-store');
  return ok(c, { awards: await withService(c, (s) => s.listAwards(c.get('businessId'), idOf(c.req.param('id')))), policy: { version: UNAPPROVED_POLICY.version, status: UNAPPROVED_POLICY.status } });
});
