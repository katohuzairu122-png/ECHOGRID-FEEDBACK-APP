import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import type { Bindings } from '../config/env';
import { createDb } from '../db/client';
import { businessVerifications, partnerProgramEnrollments } from '../db/schema';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { resolveTenantContext, type TenantVariables } from '../middleware/tenant-context';
import { requireBusinessWideAccess } from '../middleware/require-business-wide-access';
import { requirePermission } from '../middleware/require-permission';
import { AppError } from '../lib/errors';
import { ok } from '../lib/response';
import { buildCapabilityReadiness } from './capability-readiness';

type Env = { Bindings: Bindings; Variables: AuthVariables & TenantVariables };
export const partnerContinuityRoutes = new Hono<Env>();
partnerContinuityRoutes.use('*', authenticate, resolveTenantContext, requireBusinessWideAccess, requirePermission('billing:manage'));

/** PCA-03: informational projection of actual own-business records only.
 * No terms publication, capability grant, offers, customer cohort or money. */
partnerContinuityRoutes.get('/readiness', async c => {
  if (c.get('cashier') || c.get('branchId') || c.get('impersonatedBy')) {
    throw new AppError('Direct business-wide authority required.', 403, 'PARTNER_CONTINUITY_ACCESS_DENIED');
  }
  const businessId = c.get('businessId');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const [enrollment, verification] = await Promise.all([
      db.query.partnerProgramEnrollments.findFirst({
        where: eq(partnerProgramEnrollments.businessId, businessId),
        columns: { status: true, policyVersion: true, effectiveAt: true },
      }),
      db.query.businessVerifications.findFirst({
        where: eq(businessVerifications.businessId, businessId),
        columns: { state: true, verifiedAt: true, expiresAt: true },
      }),
    ]);
    c.header('Cache-Control', 'private, no-store');
    return ok(c, { businessId, ...buildCapabilityReadiness({ enrollment: enrollment ?? null, verification: verification ?? null, now: new Date() }) });
  } finally {
    c.executionCtx.waitUntil(close());
  }
});
