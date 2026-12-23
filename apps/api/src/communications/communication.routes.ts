import { Hono, type Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import { z } from 'zod';
import type { Bindings } from '../config/env';
import { createDb, type Database } from '../db/client';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { resolveTenantContext, type TenantVariables } from '../middleware/tenant-context';
import { customerAuthenticate, type CustomerAuthVariables } from '../middleware/customer-authenticate';
import { requirePermission } from '../middleware/require-permission';
import { requireBusinessWideAccess } from '../middleware/require-business-wide-access';
import { rateLimitByCustomer } from '../middleware/rate-limit';
import type { AuditVariables } from '../middleware/audit';
import { parseJsonBody } from '../lib/validate';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { isCommunicationsEnabled } from './communication-flag';
import { CommunicationService } from './communication.service';
import { BusinessSegmentService } from './segment.service';
import { APPROVED_PLAN_ENTITLEMENTS } from './approved-plans';
import { CAMPAIGN_CHANNELS, CampaignInputError, parseAudience } from './campaign';
import { SyntheticMessageProvider } from './message-provider';

type Env = { Bindings: Bindings; Variables: AuthVariables & TenantVariables & AuditVariables };
type CustomerEnv = { Bindings: Bindings; Variables: CustomerAuthVariables };

const gate = createMiddleware<{ Bindings: Bindings }>(async (c, next) => {
  if (!isCommunicationsEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
  await next();
});

/**
 * CONT-12: business-facing campaign management. A generic 404 unless COMMUNICATIONS_ENABLED is exactly "true" (before authentication). Reading needs
 * `loyalty:accounts:view`; changing needs `rewards:manage`; both need business-wide access (no cashier). The only provider is SYNTHETIC: `dispatch` records what
 * would have been sent and contacts nobody. A customer is never addressed unless consent, suppression, frequency, plan and volume checks pass AT DELIVERY TIME.
 */
export const communicationRoutes = new Hono<Env>();
communicationRoutes.use('*', gate, authenticate, resolveTenantContext);

const policyBody = z.strictObject({ frequencyMax: z.number().int().min(1).max(50), frequencyWindowHours: z.number().int().min(1).max(720), enabledChannels: z.array(z.enum(CAMPAIGN_CHANNELS)).max(3) });
const campaignBody = z.strictObject({ name: z.string(), channel: z.string(), subject: z.string().nullish(), body: z.string(), audience: z.unknown() });
const scheduleBody = z.strictObject({ at: z.iso.datetime() });
const confirmBody = z.strictObject({ confirm: z.literal(true) });

async function withService<T>(c: Context<Env>, fn: (s: CommunicationService) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try { return await fn(new CommunicationService(db as Database, APPROVED_PLAN_ENTITLEMENTS)); } finally { c.executionCtx.waitUntil(close()); }
}
const idParam = (c: Context<Env>) => {
  const parsed = z.uuid().safeParse(c.req.param('id'));
  if (!parsed.success) throw new AppError('Not found.', 404, 'NOT_FOUND');
  return parsed.data;
};
const audit = (c: Context<Env>, action: string, entityId: string) => c.set('auditMetadata', { action, entityType: 'communication_campaign', entityId });

/** NGMP-04: the business's OWN saved segments (rules over its own members). Same gate, permissions and tenant rule as campaigns; the business id is always the session's. */
async function withSegments<T>(c: Context<Env>, fn: (s: BusinessSegmentService) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try { return await fn(new BusinessSegmentService(db as Database)); } finally { c.executionCtx.waitUntil(close()); }
}
const auditSegment = (c: Context<Env>, action: string, entityId: string) => c.set('auditMetadata', { action, entityType: 'business_segment', entityId });
communicationRoutes.get('/segments', requirePermission('loyalty:accounts:view'), requireBusinessWideAccess, async (c) => {
  c.header('Cache-Control', 'no-store');
  return withSegments(c, async (s) => ok(c, await s.list(c.get('businessId'))));
});
communicationRoutes.post('/segments/preview', requirePermission('loyalty:accounts:view'), requireBusinessWideAccess, async (c) => {
  const input = BusinessSegmentService.parse(await c.req.json().catch(() => null));
  c.header('Cache-Control', 'no-store');
  return withSegments(c, async (s) => ok(c, { count: await s.count(c.get('businessId'), input.rules) }));
});
communicationRoutes.post('/segments', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const input = BusinessSegmentService.parse(await c.req.json().catch(() => null));
  return withSegments(c, async (s) => { const row = await s.create(c.get('businessId'), c.get('userId'), input); auditSegment(c, 'communications.segment_created', row.id); return ok(c, row, 201); });
});
communicationRoutes.put('/segments/:id', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const id = idParam(c);
  const input = BusinessSegmentService.parse(await c.req.json().catch(() => null));
  return withSegments(c, async (s) => { const row = await s.update(c.get('businessId'), id, input); auditSegment(c, 'communications.segment_updated', row.id); return ok(c, row); });
});
communicationRoutes.post('/segments/:id/archive', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const id = idParam(c);
  return withSegments(c, async (s) => { const row = await s.archive(c.get('businessId'), id); auditSegment(c, 'communications.segment_archived', row.id); return ok(c, row); });
});

communicationRoutes.get('/policy', requirePermission('loyalty:accounts:view'), requireBusinessWideAccess, async (c) => {
  c.header('Cache-Control', 'no-store');
  return withService(c, async (s) => ok(c, await s.getPolicy(c.get('businessId'))));
});
communicationRoutes.put('/policy', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const body = await parseJsonBody(c.req.raw, policyBody);
  return withService(c, async (s) => {
    const row = await s.setPolicy(c.get('businessId'), c.get('userId'), body);
    audit(c, 'communications.policy_set', c.get('businessId'));
    return ok(c, row);
  });
});

communicationRoutes.get('/campaigns', requirePermission('loyalty:accounts:view'), requireBusinessWideAccess, async (c) => {
  c.header('Cache-Control', 'no-store');
  return withService(c, async (s) => ok(c, await s.listCampaigns(c.get('businessId'))));
});
communicationRoutes.post('/campaigns', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const body = await parseJsonBody(c.req.raw, campaignBody);
  return withService(c, async (s) => {
    const row = await s.createCampaign(c.get('businessId'), c.get('userId'), body);
    audit(c, 'communications.campaign_created', row.id);
    return ok(c, row, 201);
  });
});
/** Draft helpers (read-only, nothing stored or sent): a synthetic preview and a gate-based recipient estimate. Declared before `/campaigns/:id` so they are never read as ids. */
communicationRoutes.post('/campaigns/preview', requirePermission('loyalty:accounts:view'), requireBusinessWideAccess, async (c) => {
  const body = await parseJsonBody(c.req.raw, campaignBody);
  c.header('Cache-Control', 'no-store');
  return withService(c, async (s) => ok(c, s.previewDraft(body)));
});
communicationRoutes.post('/campaigns/estimate', requirePermission('loyalty:accounts:view'), requireBusinessWideAccess, async (c) => {
  const body = await parseJsonBody(c.req.raw, z.strictObject({ channel: z.enum(CAMPAIGN_CHANNELS), audience: z.unknown() }));
  c.header('Cache-Control', 'no-store');
  return withService(c, async (s) => {
    let audience;
    try { audience = parseAudience(body.audience); } catch (e) { if (e instanceof CampaignInputError) throw new AppError(e.message, 422, 'CAMPAIGN_INVALID'); throw e; }
    return ok(c, await s.estimate(c.get('businessId'), { channel: body.channel, audience }, new Date()));
  });
});
communicationRoutes.get('/campaigns/:id', requirePermission('loyalty:accounts:view'), requireBusinessWideAccess, async (c) => {
  const id = idParam(c);
  c.header('Cache-Control', 'no-store');
  return withService(c, async (s) => ok(c, { campaign: await s.getCampaign(c.get('businessId'), id), deliveries: await s.deliveries(c.get('businessId'), id) }));
});
communicationRoutes.post('/campaigns/:id/schedule', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const id = idParam(c);
  const body = await parseJsonBody(c.req.raw, scheduleBody);
  return withService(c, async (s) => {
    const row = await s.schedule(c.get('businessId'), id, new Date(body.at));
    audit(c, 'communications.campaign_scheduled', id);
    return ok(c, row);
  });
});
communicationRoutes.post('/campaigns/:id/cancel', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const id = idParam(c);
  await parseJsonBody(c.req.raw, confirmBody);
  return withService(c, async (s) => {
    const row = await s.cancel(c.get('businessId'), id, new Date());
    audit(c, 'communications.campaign_cancelled', id);
    return ok(c, row);
  });
});
/** Runs one batch through the SYNTHETIC provider. Idempotent and resumable; a real provider is a separate authorisation. */
communicationRoutes.post('/campaigns/:id/dispatch', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const id = idParam(c);
  await parseJsonBody(c.req.raw, confirmBody);
  return withService(c, async (s) => {
    const summary = await s.dispatch(c.get('businessId'), id, new Date(), new SyntheticMessageProvider());
    audit(c, 'communications.campaign_dispatched', id);
    return ok(c, { ...summary, provider: 'synthetic' });
  });
});

/**
 * CONT-12: the CUSTOMER's own marketing consent, per business and channel. Same flag. A customer can only act for themselves; consent is granted only for a
 * business they are an active member of, and withdrawal is honoured at the next delivery decision.
 */
export const customerCommunicationRoutes = new Hono<CustomerEnv>();
customerCommunicationRoutes.use('*', gate, customerAuthenticate, rateLimitByCustomer());
const consentBody = z.strictObject({ businessId: z.uuid(), channel: z.enum(CAMPAIGN_CHANNELS) });
async function withCustomerService<T>(c: Context<CustomerEnv>, fn: (s: CommunicationService) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try { return await fn(new CommunicationService(db as Database, APPROVED_PLAN_ENTITLEMENTS)); } finally { c.executionCtx.waitUntil(close()); }
}
customerCommunicationRoutes.post('/consent', async (c) => {
  const body = await parseJsonBody(c.req.raw, consentBody);
  return withCustomerService(c, async (s) => { await s.grantConsent(c.get('customerId'), body.businessId, body.channel); return ok(c, { granted: true }, 201); });
});
customerCommunicationRoutes.post('/consent/withdraw', async (c) => {
  const body = await parseJsonBody(c.req.raw, consentBody);
  return withCustomerService(c, async (s) => { await s.withdrawConsent(c.get('customerId'), body.businessId, body.channel); return ok(c, { withdrawn: true }); });
});
