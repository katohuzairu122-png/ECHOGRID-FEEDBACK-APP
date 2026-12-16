import { Hono } from 'hono';
import { z } from 'zod';
import type { Bindings } from '../config/env';
import { createDb } from '../db/client';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { resolveTenantContext, type TenantVariables } from '../middleware/tenant-context';
import { requirePermission } from '../middleware/require-permission';
import { requireBusinessWideAccess } from '../middleware/require-business-wide-access';
import { customerAuthenticate as defaultCustomerAuthenticate, type CustomerAuthVariables } from '../middleware/customer-authenticate';
import { rateLimitByCustomer } from '../middleware/rate-limit';
import type { AuditVariables } from '../middleware/audit';
import { parseJsonBody } from '../lib/validate';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { shuffleDiscoveryGate } from './discovery-flag';
import { DiscoveryService, normalizeLocale } from './discovery.service';
import { MAX_PAGE_SIZE } from './ranking';
import { normalizeDiscoveryRange, summarizeAdvanced, summarizeBasic } from './discovery-analytics';
import { requireEntitlement } from '../entitlements/entitlement-enforcement';
import { resolveMinimumGroupSize } from '../community/community-participation-aggregate';

const CUSTOMER_MODES = ['business', 'local', 'interest', 'network'] as const;

/** TSH-D04: country (ISO 3166-1 alpha-2), city and region as plain text. No coordinates, address or device location is accepted: unknown keys are rejected. */
export const preferencesSchema = z.object({
  countryCode: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/).nullable().default(null),
  city: z.string().trim().min(1).max(80).nullable().default(null),
  region: z.string().trim().min(1).max(80).nullable().default(null),
  interestCategoryIds: z.array(z.string().uuid()).max(12).default([]),
}).strict().superRefine((v, ctx) => {
  if ((v.city !== null || v.region !== null) && v.countryCode === null) ctx.addIssue({ code: 'custom', path: ['countryCode'], message: 'A country is required with a city or region.' });
});
const optInSchema = z.object({ acknowledgeDisclosure: z.literal(true) }).strict();

type CustomerEnv = { Bindings: Bindings; Variables: CustomerAuthVariables };
type BusinessEnv = { Bindings: Bindings; Variables: AuthVariables & TenantVariables & AuditVariables };

async function withService<T>(c: { env: Bindings; executionCtx: { waitUntil(p: Promise<unknown>): void } }, fn: (s: DiscoveryService) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try { return await fn(new DiscoveryService(db)); } finally { c.executionCtx.waitUntil(close()); }
}

/** Customer-facing discovery. Every route answers a generic 404 unless TENTASHIP_SHUFFLE_DISCOVERY_ENABLED is exactly "true". Only the caller's own rows are touched. */
export function createCustomerDiscoveryRoutes(customerAuthenticate = defaultCustomerAuthenticate) {
  const r = new Hono<CustomerEnv>();
  r.use('*', shuffleDiscoveryGate as never, customerAuthenticate, rateLimitByCustomer());

  r.get('/categories', async (c) => ok(c, { categories: await withService(c, (s) => s.listCategories(normalizeLocale(c.req.query('locale')))) }));
  r.get('/preferences', async (c) => ok(c, await withService(c, (s) => s.getPreferences(c.get('customerId')))));
  r.put('/preferences', async (c) => {
    const input = await parseJsonBody(c.req.raw, preferencesSchema);
    return ok(c, await withService(c, (s) => s.setPreferences(c.get('customerId'), input)));
  });
  r.delete('/preferences', async (c) => { await withService(c, (s) => s.clearAll(c.get('customerId'))); return ok(c, { removed: true }); });

  r.get('/feed', async (c) => {
    const mode = c.req.query('mode') ?? 'business';
    if (!(CUSTOMER_MODES as readonly string[]).includes(mode)) throw new AppError('Unknown discovery mode.', 400, 'INVALID_MODE');
    const limitRaw = Number(c.req.query('limit') ?? '12');
    const limit = Number.isFinite(limitRaw) ? Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(limitRaw))) : 12;
    const items = await withService(c, (s) => s.customerFeed(c.get('customerId'), mode as (typeof CUSTOMER_MODES)[number], normalizeLocale(c.req.query('locale')), new Date(), limit));
    return ok(c, { mode, items });
  });
  r.post('/exposures/:id/open', async (c) => {
    const id = c.req.param('id');
    if (!z.string().uuid().safeParse(id).success) throw new AppError('Not found.', 404, 'NOT_FOUND');
    const changed = await withService(c, (s) => s.markOpened(c.get('customerId'), id));
    return ok(c, { recorded: changed });
  });
  return r;
}

/** Business-facing: participation consent (opt-in and withdrawal) and the B2B discovery mode. Business-wide roles only. */
export function createBusinessDiscoveryRoutes() {
  const r = new Hono<BusinessEnv>();
  r.use('*', shuffleDiscoveryGate as never, authenticate, resolveTenantContext, requireBusinessWideAccess);

  r.get('/participation', requirePermission('profile:edit'), async (c) => ok(c, await withService(c, (s) => s.getParticipation(c.get('businessId')))));
  r.put('/participation', requirePermission('profile:edit'), async (c) => {
    await parseJsonBody(c.req.raw, optInSchema);
    await withService(c, (s) => s.optIn(c.get('businessId'), c.get('userId')));
    c.set('auditMetadata', { action: 'discovery.participation_opted_in', entityType: 'discovery_business_participation', entityId: c.get('businessId') });
    return ok(c, await withService(c, (s) => s.getParticipation(c.get('businessId'))));
  });
  r.delete('/participation', requirePermission('profile:edit'), async (c) => {
    const changed = await withService(c, (s) => s.withdraw(c.get('businessId'), c.get('userId')));
    c.set('auditMetadata', { action: 'discovery.participation_withdrawn', entityType: 'discovery_business_participation', entityId: c.get('businessId') });
    return ok(c, { withdrawn: changed });
  });
  r.get('/b2b', requirePermission('b2b:view'), async (c) => {
    const items = await withService(c, (s) => s.b2bFeed(c.get('businessId'), normalizeLocale(c.req.query('locale')), new Date()));
    return ok(c, { mode: 'b2b', items });
  });
  /**
   * R08 / R07. Basic reach and impressions are part of free participation (no entitlement). The advanced view (opened, follow conversion, per-mode reach)
   * reuses the existing `analytics_advanced` entitlement; no new price, plan or product exists. Aggregates only, with small-group suppression.
   */
  r.get('/analytics', requirePermission('analytics:view'), async (c) => {
    const range = normalizeDiscoveryRange(c.req.query('range'));
    const counts = await withService(c, (s) => s.analyticsCounts(c.get('businessId'), range, new Date()));
    return ok(c, summarizeBasic(counts, range, resolveMinimumGroupSize(c.env.COMMUNITY_AGGREGATE_MIN_GROUP_SIZE)));
  });
  r.get('/analytics/advanced', requirePermission('analytics:view'), requireEntitlement('analytics_advanced'), async (c) => {
    const range = normalizeDiscoveryRange(c.req.query('range'));
    const counts = await withService(c, (s) => s.analyticsCounts(c.get('businessId'), range, new Date()));
    return ok(c, summarizeAdvanced(counts, range, resolveMinimumGroupSize(c.env.COMMUNITY_AGGREGATE_MIN_GROUP_SIZE)));
  });
  return r;
}

export const customerDiscoveryRoutes = createCustomerDiscoveryRoutes();
export const businessDiscoveryRoutes = createBusinessDiscoveryRoutes();
