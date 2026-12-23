import { Hono, type Context } from 'hono';
import type { Bindings } from '../../config/env';
import { createDb } from '../../db/client';
import { authenticate, type AuthVariables } from '../../middleware/authenticate';
import { resolveTenantContext, type TenantVariables } from '../../middleware/tenant-context';
import { requireBusinessWideAccess } from '../../middleware/require-business-wide-access';
import { requirePermission } from '../../middleware/require-permission';
import { requirePlatformRole, type PlatformVariables } from '../../middleware/require-platform-role';
import type { AuditVariables } from '../../middleware/audit';
import { isOfficialDirectPublishingEnabled } from '../../network/network-flag';
import { AppError } from '../../lib/errors';
import { ok } from '../../lib/response';
import { PlatformAnnouncementService } from './announcement.service';

type PlatformEnv = { Bindings: Bindings; Variables: AuthVariables & PlatformVariables & AuditVariables };
type BusinessEnv = { Bindings: Bindings; Variables: AuthVariables & TenantVariables };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const idOf = (raw: string): string => { if (!UUID_RE.test(raw)) throw new AppError('Invalid announcement id.', 400, 'VALIDATION_ERROR'); return raw; };
async function withService<T>(c: { env: Bindings; executionCtx: { waitUntil(p: Promise<unknown>): void } }, fn: (s: PlatformAnnouncementService) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try { return await fn(new PlatformAnnouncementService(db)); } finally { c.executionCtx.waitUntil(close()); }
}

/**
 * NGMP-03 platform announcements (communications department). Drafting and audience preview: platform administrators. Publishing and withdrawing:
 * official authority only (verified owner or Owner-delegated publisher, re-resolved under row locks), and only while the official direct-publishing
 * control is open. Administrator, support, billing and moderation roles never confer publication.
 */
export const platformAnnouncementRoutes = new Hono<PlatformEnv>();
platformAnnouncementRoutes.use('*', authenticate, requirePlatformRole(['admin']));
platformAnnouncementRoutes.use('*', async (c, next) => { c.header('Cache-Control', 'private, no-store'); await next(); });

platformAnnouncementRoutes.get('/', async (c) => ok(c, await withService(c, (s) => s.list())));

platformAnnouncementRoutes.post('/', async (c) => {
  const input = PlatformAnnouncementService.parse(await c.req.json().catch(() => null));
  const row = await withService(c, (s) => s.create(c.get('userId') as string, input));
  c.set('auditMetadata', { action: 'platform.announcement_drafted', entityType: 'platform_announcement', entityId: row.id, details: { segmentId: row.segmentId } });
  return ok(c, row, 201);
});

platformAnnouncementRoutes.put('/:id', async (c) => {
  const id = idOf(c.req.param('id'));
  const input = PlatformAnnouncementService.parse(await c.req.json().catch(() => null));
  const row = await withService(c, (s) => s.update(id, input));
  c.set('auditMetadata', { action: 'platform.announcement_edited', entityType: 'platform_announcement', entityId: row.id, details: { version: row.version } });
  return ok(c, row);
});

platformAnnouncementRoutes.get('/:id/audience', async (c) => ok(c, await withService(c, (s) => s.previewAudience(idOf(c.req.param('id'))))));

platformAnnouncementRoutes.post('/:id/publish', async (c) => {
  const id = idOf(c.req.param('id'));
  if (!isOfficialDirectPublishingEnabled(c.env)) throw new AppError('Official publishing is not enabled.', 403, 'OFFICIAL_DIRECT_PUBLISHING_DISABLED');
  const row = await withService(c, (s) => s.publish(id, c.get('userId') as string, c.get('platformRole')));
  c.set('auditMetadata', { action: 'platform.announcement_published', entityType: 'platform_announcement', entityId: row.id, details: { recipients: row.recipientCount, segmentId: row.segmentId, segmentVersion: row.segmentVersion } });
  return ok(c, row);
});

platformAnnouncementRoutes.post('/:id/withdraw', async (c) => {
  const id = idOf(c.req.param('id'));
  const row = await withService(c, (s) => s.withdraw(id, c.get('userId') as string, c.get('platformRole')));
  c.set('auditMetadata', { action: 'platform.announcement_withdrawn', entityType: 'platform_announcement', entityId: row.id, details: {} });
  return ok(c, row);
});

/** Business side: a business sees only announcements delivered to it. Tenant id comes from the verified session, never from the request. */
export const businessAnnouncementRoutes = new Hono<BusinessEnv>();
businessAnnouncementRoutes.use('*', authenticate, resolveTenantContext, requireBusinessWideAccess, requirePermission('notifications:view'));
async function asBusiness<T>(c: Context<BusinessEnv>, fn: (s: PlatformAnnouncementService, businessId: string) => Promise<T>): Promise<T> {
  if (c.get('impersonatedBy') || c.get('cashier') || c.get('branchId')) throw new AppError('Business access required.', 403, 'BUSINESS_ACCESS_REQUIRED');
  c.header('Cache-Control', 'private, no-store');
  return withService(c, (s) => fn(s, c.get('businessId')));
}
businessAnnouncementRoutes.get('/', async (c) => ok(c, await asBusiness(c, (s, businessId) => s.listForBusiness(businessId))));
businessAnnouncementRoutes.patch('/:id/read', async (c) => { const id = idOf(c.req.param('id')); return ok(c, await asBusiness(c, (s, businessId) => s.markRead(businessId, id))); });
