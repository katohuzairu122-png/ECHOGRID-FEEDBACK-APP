import { Hono, type Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import { z } from 'zod';
import type { Bindings } from '../../config/env';
import { createDb, type Database } from '../../db/client';
import { authenticate, type AuthVariables } from '../../middleware/authenticate';
import { resolveTenantContext, type TenantVariables } from '../../middleware/tenant-context';
import { requirePermission } from '../../middleware/require-permission';
import { requireBusinessWideAccess } from '../../middleware/require-business-wide-access';
import { customerAuthenticate, type CustomerAuthVariables } from '../../middleware/customer-authenticate';
import { rateLimitByCustomer } from '../../middleware/rate-limit';
import type { AuditVariables } from '../../middleware/audit';
import { parseJsonBody } from '../../lib/validate';
import { ok } from '../../lib/response';
import { AppError } from '../../lib/errors';
import { isTcsaEnabled, isExtendedAudiencesEnabled } from './tcsa.flag';
import { publishBody, TcsaService } from './tcsa.service';
import { templates } from './policy';
import { requirePlatformRole, type PlatformVariables } from '../../middleware/require-platform-role';
import { requireNetworkPlatformPermission } from '../../platform/network-permissions';
import { decidePublication, reviewQueue } from './tcsa-audience';
import { buildJoinDisclosure, buildMembershipService } from '../../customer-relationships/customer-membership.routes';
import { toJoinMembershipResultDto } from '../../customer-relationships/membership-dto';
import { JOIN_LOYALTY_CONSENT_VERSIONS, CURRENT_JOIN_LOYALTY_CONSENT_VERSION } from '@echo-grid-feedback/shared-types';

const flagGate = createMiddleware<{ Bindings: Bindings }>(async (c, next) => {
  if (!isTcsaEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
  await next();
});
const uuidParam = (v: string): string => { if (!z.uuid().safeParse(v).success) throw new AppError('Invalid identifier.', 400, 'VALIDATION_ERROR'); return v; };

type StaffEnv = { Bindings: Bindings; Variables: AuthVariables & TenantVariables & AuditVariables };
async function withService<T, E extends { Bindings: Bindings }>(c: Context<E>, fn: (s: TcsaService) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try { return await fn(new TcsaService(db as Database, undefined, undefined, isExtendedAudiencesEnabled(c.env))); } finally { c.executionCtx.waitUntil(close()); }
}

/**
 * TCSA staff routes. A generic 404 unless TCSA_COMMERCIAL_ENABLED is exactly "true" (before authentication). Business-wide access only (a cashier token is on no
 * allow-list for these paths, so cashier responsibilities are unchanged). Publishing needs `survey:manage`; redemption needs `loyalty:serve`.
 */
export const tcsaRoutes = new Hono<StaffEnv>();
tcsaRoutes.use('*', flagGate, authenticate, resolveTenantContext, requireBusinessWideAccess);

tcsaRoutes.get('/templates', requirePermission('survey:view'), (c) => {
  c.header('Cache-Control', 'no-store');
  return ok(c, Object.entries(templates).map(([id, kinds]) => ({ id, requiredRules: kinds })));
});
tcsaRoutes.get('/publications', requirePermission('survey:view'), async (c) => {
  c.header('Cache-Control', 'no-store');
  return withService(c, async (s) => ok(c, await s.listForBusiness(c.get('businessId'))));
});
tcsaRoutes.post('/publications', requirePermission('survey:manage'), async (c) => {
  const body = await parseJsonBody(c.req.raw, publishBody);
  const result = await withService(c, (s) => s.publish(c.get('businessId'), c.get('userId'), body));
  c.set('auditMetadata', { action: 'tcsa.publication_created', entityType: 'tcsa_publication', entityId: result.id });
  return ok(c, result, 201);
});
const redeemBody = z.strictObject({ purchaseId: z.uuid() });
tcsaRoutes.get('/usage', requirePermission('survey:view'), async (c) => { c.header('Cache-Control', 'no-store'); return withService(c, async (s) => ok(c, await s.usageSummary(c.get('businessId')))); });
tcsaRoutes.post('/publications/:id/screen', requirePermission('survey:manage'), async (c) => ok(c, await withService(c, (s) => s.rescreen(c.get('businessId'), uuidParam(c.req.param('id'))))));
tcsaRoutes.post('/tickets/:id/redeem', requirePermission('loyalty:serve'), async (c) => {
  const ticketId = uuidParam(c.req.param('id'));
  const { purchaseId } = await parseJsonBody(c.req.raw, redeemBody);
  const result = await withService(c, (s) => s.redeem(c.get('businessId'), ticketId, purchaseId));
  c.set('auditMetadata', { action: 'tcsa.ticket_redeemed', entityType: 'tcsa_ticket', entityId: ticketId });
  return ok(c, result);
});

const reverseBody = z.strictObject({ reason: z.string().trim().min(1).max(300) });
tcsaRoutes.post('/product-sales/:id/reverse', requirePermission('loyalty:serve'), async (c) => {
  const saleId = uuidParam(c.req.param('id'));
  const { reason } = await parseJsonBody(c.req.raw, reverseBody);
  const result = await withService(c, (s) => s.reverseProductSale(c.get('businessId'), c.get('userId'), saleId, reason));
  c.set('auditMetadata', { action: 'tcsa.product_sale_reversed', entityType: 'tcsa_product_sale', entityId: saleId });
  return ok(c, result);
});

type CustomerEnv = { Bindings: Bindings; Variables: CustomerAuthVariables };
/** Customer routes: signed-in customer only; the customer id comes from the session, never from the request. */
export const tcsaCustomerRoutes = new Hono<CustomerEnv>();
tcsaCustomerRoutes.use('*', flagGate, customerAuthenticate, rateLimitByCustomer());
tcsaCustomerRoutes.get('/publications', async (c) => { c.header('Cache-Control', 'no-store'); return withService(c, async (s) => ok(c, await s.visibleToCustomer(c.get('customerId')))); });
tcsaCustomerRoutes.get('/tickets', async (c) => { c.header('Cache-Control', 'no-store'); return withService(c, async (s) => ok(c, await s.myTickets(c.get('customerId')))); });
tcsaCustomerRoutes.get('/discovery', async (c) => { c.header('Cache-Control', 'no-store'); return withService(c, async (s) => ok(c, await s.discoverOffers(c.get('customerId')))); });
tcsaCustomerRoutes.get('/discovery-preferences', async (c) => { c.header('Cache-Control', 'no-store'); return withService(c, async (s) => ok(c, await s.getDiscoveryPreferences(c.get('customerId')))); });
tcsaCustomerRoutes.put('/discovery-preferences', async (c) => {
  const body = await parseJsonBody(c.req.raw, z.strictObject({ discoverCommunity: z.boolean(), discoverNetwork: z.boolean() }));
  return ok(c, await withService(c, (s) => s.setDiscoveryPreferences(c.get('customerId'), body)));
});
/** TCSA-10: the programme disclosure for the business behind a discovered offer, read BEFORE the customer consents. `active:false` while the disclosure control is off. */
tcsaCustomerRoutes.get('/offers/:id/join-disclosure', async (c) => {
  c.header('Cache-Control', 'no-store');
  const id = uuidParam(c.req.param('id'));
  const locale = z.enum(['en', 'fr', 'es', 'ar']).default('en').parse(c.req.query('locale') ?? 'en');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const businessId = await new TcsaService(db as Database, undefined, undefined, isExtendedAudiencesEnabled(c.env)).offerBusiness(c.get('customerId'), id);
    const built = await buildJoinDisclosure(c.env, db as Database).build(businessId, locale);
    return ok(c, built ? { active: true, ...built.disclosure } : { active: false });
  } finally { c.executionCtx.waitUntil(close()); }
});
/**
 * TCSA-10: the customer joins the business behind a discovered offer. This is the SAME consented, disclosed, serialised join as every other path (explicit
 * consent literal, programme disclosure digest while that control is on, capacity control), recorded with the `network_offer` source and no branch. It claims
 * nothing: the customer claims through the ordinary claim route afterwards, so joining and claiming are two explicit customer actions.
 */
tcsaCustomerRoutes.post('/offers/:id/join', async (c) => {
  const id = uuidParam(c.req.param('id'));
  const body = await parseJsonBody(c.req.raw, z.strictObject({
    consentAccepted: z.literal(true),
    consentVersion: z.enum(JOIN_LOYALTY_CONSENT_VERSIONS).default(CURRENT_JOIN_LOYALTY_CONSENT_VERSION),
    idempotencyKey: z.string().trim().min(8).max(200).optional(),
    disclosureDigest: z.string().regex(/^[0-9a-f]{64}$/).optional(),
    locale: z.enum(['en', 'fr', 'es', 'ar']).optional(),
  }));
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const businessId = await new TcsaService(db as Database, undefined, undefined, isExtendedAudiencesEnabled(c.env)).offerBusiness(c.get('customerId'), id);
    const result = await buildMembershipService(c.env, db as Database).join({
      customerId: c.get('customerId'), businessId,
      onboardingSource: 'network_offer', onboardingReference: id,
      attribution: { source: 'network_offer', branchId: null, reference: id },
      consentVersion: body.consentVersion,
      ...(body.disclosureDigest !== undefined ? { disclosureDigest: body.disclosureDigest } : {}),
      ...(body.locale !== undefined ? { locale: body.locale } : {}),
      ...(body.idempotencyKey !== undefined ? { idempotencyKey: body.idempotencyKey } : {}),
    });
    return ok(c, toJoinMembershipResultDto(result), 201);
  } finally { c.executionCtx.waitUntil(close()); }
});
tcsaCustomerRoutes.post('/publications/:id/claim', async (c) => ok(c, await withService(c, (s) => s.claim(c.get('customerId'), uuidParam(c.req.param('id')))), 201));
tcsaCustomerRoutes.post('/tickets/:id/activate', async (c) => ok(c, await withService(c, (s) => s.activate(c.get('customerId'), uuidParam(c.req.param('id'))))));

/**
 * TCSA-09D platform review (separate from the official publishing routes). Closed (generic 404) unless TCSA_COMMERCIAL_ENABLED and TCSA_EXTENDED_AUDIENCES_ENABLED are
 * both "true". Needs the platform `admin` role AND the code-owned `network:moderate` permission, re-resolved per request; support and billing hold neither. Decisions are
 * append-only evidence; two distinct approvers (never the publisher) release a network publication. It confers NO official publishing authority.
 */
const extendedGate = createMiddleware<{ Bindings: Bindings }>(async (c, next) => {
  if (!isTcsaEnabled(c.env) || !isExtendedAudiencesEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
  await next();
});
type ReviewEnv = { Bindings: Bindings; Variables: AuthVariables & PlatformVariables & AuditVariables };
export const tcsaReviewRoutes = new Hono<ReviewEnv>();
tcsaReviewRoutes.use('*', extendedGate, authenticate, requirePlatformRole(['admin']), requireNetworkPlatformPermission('network:moderate'));
async function withDb<T>(c: Context<ReviewEnv>, fn: (db: Database) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try { return await fn(db as Database); } finally { c.executionCtx.waitUntil(close()); }
}
tcsaReviewRoutes.get('/queue', async (c) => { c.header('Cache-Control', 'no-store'); return ok(c, await withDb(c, (db) => reviewQueue(db))); });
const decisionBody = z.strictObject({ decision: z.enum(['approve', 'reject', 'suspend']), reasonCode: z.string().regex(/^[a-z0-9_]{1,64}$/) });
tcsaReviewRoutes.post('/:id/decision', async (c) => {
  const id = uuidParam(c.req.param('id'));
  const body = await parseJsonBody(c.req.raw, decisionBody);
  return ok(c, await withDb(c, (db) => decidePublication(db, id, c.get('userId'), body.decision, body.reasonCode)));
});
