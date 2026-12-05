import { Hono } from 'hono';
import type { Bindings } from '../config/env';
import { createDb } from '../db/client';
import { createRepositories } from '../repositories';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { resolveTenantContext, type TenantVariables } from '../middleware/tenant-context';
import { requirePermission } from '../middleware/require-permission';
import { requireBusinessWideAccess } from '../middleware/require-business-wide-access';
import type { AuditVariables } from '../middleware/audit';
import { parseJsonBody } from '../lib/validate';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { createCheckoutSessionSchema, createPortalSessionSchema } from '@echo-grid-feedback/shared-types';
import { createStripeClient } from './stripe-client';
import { parseAllowedOrigins } from '../lib/allowed-origins';
import { BillingService } from './billing.service';
import { lookupSubscription } from '../entitlements/entitlement-enforcement';
import { buildEntitlementView, inactiveControlsFromEnv } from '../entitlements/entitlement-view';
import { countCapacityHolders, isStarterCapacityEnforced } from '../entitlements/customer-capacity';
import type { Database } from '../db/client';

type Env = {
  Bindings: Bindings;
  Variables: AuthVariables & TenantVariables & AuditVariables;
};

export const billingRoutes = new Hono<Env>();

/** Every billing route is business-scoped, same mounting pattern as
 * branchRoutes -- there is no "bootstrapping" billing action analogous to
 * POST /businesses, since a business (and its trial subscription) already
 * exists by the time any of these routes can be reached. */
billingRoutes.use('*', authenticate, resolveTenantContext, requireBusinessWideAccess);

billingRoutes.get('/plans', requirePermission('billing:view'), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const service = new BillingService(createRepositories(db), createStripeClient(c.env.STRIPE_SECRET_KEY));
    const plans = await service.listPlans();
    return ok(c, plans);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

/**
 * ENT-UX-01 / CAP-UX-01: presentation read model (which capabilities the current plan includes, the lowest approved plan for the rest, and the customer
 * capacity figures). Requires billing:view and business-wide access; read-only; carries no price, payment detail or other business's data. Every
 * capability is still enforced server-side on its own routes.
 */
billingRoutes.get('/entitlements', requirePermission('billing:view'), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const businessId = c.get('businessId');
    const subscription = await lookupSubscription(db as Database, businessId);
    const customerCount = await countCapacityHolders(db as Database, businessId);
    return ok(c, buildEntitlementView({
      ...subscription, now: new Date(), customerCount,
      capacityEnforced: isStarterCapacityEnforced(c.env),
      inactiveControls: inactiveControlsFromEnv(c.env as unknown as Record<string, unknown>),
    }));
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

billingRoutes.get('/subscription', requirePermission('billing:view'), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const service = new BillingService(createRepositories(db), createStripeClient(c.env.STRIPE_SECRET_KEY));
    const subscription = await service.getSubscription(c.get('businessId'));
    return ok(c, subscription ?? null);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

billingRoutes.get('/usage', requirePermission('billing:view'), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const usage = await createRepositories(db).feedback.getResponseUsage(c.get('businessId'));
    return ok(c, usage);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

billingRoutes.post('/checkout', requirePermission('billing:manage'), async (c) => {
  const body = await parseJsonBody(c.req.raw, createCheckoutSessionSchema);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const repos = createRepositories(db);
    const user = await repos.users.findById(c.get('userId'));
    if (!user || user.email === null) {
      // CASHIER-AUTH-02A: a managed cashier identity has no email and is never a billing contact.
      throw new AppError('User not found.', 404, 'USER_NOT_FOUND');
    }

    const service = new BillingService(repos, createStripeClient(c.env.STRIPE_SECRET_KEY));
    const result = await service.createCheckoutSession(
      c.get('businessId'),
      user.email,
      body,
      parseAllowedOrigins(c.env.ALLOWED_ORIGINS),
    );

    c.set('auditMetadata', {
      action: 'subscription.checkout_started',
      entityType: 'business_subscription',
      details: { planId: body.planId, interval: body.interval },
    });

    return ok(c, result);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

billingRoutes.post('/portal', requirePermission('billing:manage'), async (c) => {
  const body = await parseJsonBody(c.req.raw, createPortalSessionSchema);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const service = new BillingService(createRepositories(db), createStripeClient(c.env.STRIPE_SECRET_KEY));
    const result = await service.createPortalSession(
      c.get('businessId'),
      body,
      parseAllowedOrigins(c.env.ALLOWED_ORIGINS),
    );
    return ok(c, result);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});
