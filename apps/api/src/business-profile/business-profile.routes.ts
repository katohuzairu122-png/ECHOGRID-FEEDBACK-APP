import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { Bindings } from '../config/env';
import { createDb } from '../db/client';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { resolveTenantContext, type TenantVariables } from '../middleware/tenant-context';
import { requirePermission } from '../middleware/require-permission';
import { requireBusinessWideAccess } from '../middleware/require-business-wide-access';
import type { AuditVariables } from '../middleware/audit';
import { parseJsonBody } from '../lib/validate';
import { ok } from '../lib/response';
import { BusinessProfileService, type ProfileActor } from './business-profile.service';

type Env = { Bindings: Bindings; Variables: AuthVariables & TenantVariables & AuditVariables };

/**
 * A11: the business side of the EXISTING BDPN publication workflow. Business owners and managers (business-wide access plus `profile:edit` / `profile:submit`)
 * start or edit a draft, submit it (this is the explicit opt-in: nothing is public until a submitted revision is approved), withdraw a live profile and
 * re-publish a withdrawn one. The business id ALWAYS comes from the verified tenant context, never from the request. Branch-scoped staff, cashiers and
 * customers are denied by `requireBusinessWideAccess` / the permission check. The service records its own audit rows, so the generic audit is marked done.
 */
export const businessProfileRoutes = new Hono<Env>();
businessProfileRoutes.use('*', authenticate, resolveTenantContext, requireBusinessWideAccess);

const text = z.object({ locale: z.string().max(10), displayName: z.string().max(200), summary: z.string().max(400).nullish(), description: z.string().max(4000).nullish() }).strict();
const place = z.object({
  kind: z.string().max(20), label: z.string().max(300), countryCode: z.string().max(2).nullish(), city: z.string().max(200).nullish(),
  region: z.string().max(200).nullish(), streetAddress: z.string().max(400).nullish(),
}).strict();
const presentationSchema = z.object({
  logoAssetId: z.string().max(40).nullish(),
  coverAssetId: z.string().max(40).nullish(),
  hours: z.array(z.object({ day: z.string().max(3), closed: z.boolean().optional(), intervals: z.array(z.object({ open: z.string().max(5), close: z.string().max(5) }).strict()).max(2).optional() }).strict()).max(7).nullish(),
  social: z.array(z.object({ platform: z.string().max(20), url: z.string().max(2100) }).strict()).max(6).nullish(),
  contact: z.object({ email: z.string().max(320).nullish(), phone: z.string().max(40).nullish() }).strict().nullish(),
  publishProgramme: z.boolean().optional(),
}).strict();
const draftSchema = z.object({
  websiteUrl: z.string().max(2100).nullish(),
  translations: z.array(text).max(4),
  locations: z.array(place).max(10),
  streetAddressOptIn: z.boolean().optional(),
  presentation: presentationSchema.nullish(),
  expectedVersion: z.number().int().min(0).optional(),
}).strict();
const versionOnly = z.object({ expectedVersion: z.number().int().min(0).optional() }).strict();
const submitSchema = z.object({ revisionId: z.uuid(), expectedVersion: z.number().int().min(0).optional() }).strict();

const actorOf = (c: Context<Env>): ProfileActor => ({
  userId: c.get('userId') as string,
  role: 'business',
  ipAddress: c.req.header('cf-connecting-ip') ?? null,
  userAgent: c.req.header('user-agent') ?? null,
});

async function withService<T>(c: Context<Env>, fn: (s: BusinessProfileService) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    return await fn(new BusinessProfileService(db));
  } finally {
    c.executionCtx.waitUntil(close());
  }
}

businessProfileRoutes.get('/', requirePermission('profile:edit'), async (c) => {
  c.header('Cache-Control', 'no-store');
  return ok(c, await withService(c, (s) => s.getForBusiness(c.get('businessId'))));
});

businessProfileRoutes.put('/draft', requirePermission('profile:edit'), async (c) => {
  const { expectedVersion, ...input } = await parseJsonBody(c.req.raw, draftSchema);
  const result = await withService(c, (s) =>
    s.saveDraft(c.get('businessId'), actorOf(c), input, expectedVersion === undefined ? {} : { expectedVersion }),
  );
  c.set('auditAlreadyRecorded', true);
  return ok(c, result);
});

businessProfileRoutes.post('/submit', requirePermission('profile:submit'), async (c) => {
  const { revisionId, expectedVersion } = await parseJsonBody(c.req.raw, submitSchema);
  const result = await withService(c, (s) =>
    s.submit(c.get('businessId'), actorOf(c), revisionId, expectedVersion === undefined ? {} : { expectedVersion }),
  );
  c.set('auditAlreadyRecorded', true);
  return ok(c, result);
});

businessProfileRoutes.post('/withdraw', requirePermission('profile:submit'), async (c) => {
  const { expectedVersion } = await parseJsonBody(c.req.raw, versionOnly);
  const result = await withService(c, (s) => s.withdraw(c.get('businessId'), actorOf(c), expectedVersion === undefined ? {} : { expectedVersion }));
  c.set('auditAlreadyRecorded', true);
  return ok(c, result);
});

businessProfileRoutes.post('/republish', requirePermission('profile:submit'), async (c) => {
  const { expectedVersion } = await parseJsonBody(c.req.raw, versionOnly);
  const result = await withService(c, (s) => s.republish(c.get('businessId'), actorOf(c), expectedVersion === undefined ? {} : { expectedVersion }));
  c.set('auditAlreadyRecorded', true);
  return ok(c, result);
});
