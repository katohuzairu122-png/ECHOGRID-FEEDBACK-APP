import { Hono, type Context } from 'hono';
import type { Bindings } from '../config/env';
import { createDb } from '../db/client';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { requirePlatformRole, type PlatformVariables } from '../middleware/require-platform-role';
import type { AuditVariables } from '../middleware/audit';
import { parseJsonBody } from '../lib/validate';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { isCommunitySocialEnabled } from '../community/community-social-controls';
import { CommunityCustomerMediaService, decisionSchema } from '../community/community-customer-media.service';
import { customerMediaStore, IMAGE_RESPONSE_HEADERS, storageFailure } from '../community/community-customer-media.routes';
import { requireNetworkPlatformPermission } from './network-permissions';

type Env = { Bindings: Bindings; Variables: AuthVariables & PlatformVariables & AuditVariables };

/** COM-LIVE-09 platform moderation of customer images at /platform/community-media: queue, authorised preview, audited approve/reject. Own generic-404 control. */
export const platformCommunityCustomerMediaRoutes = new Hono<Env>();
platformCommunityCustomerMediaRoutes.use('*', async (c, next) => {
  if (!isCommunitySocialEnabled(c.env, 'customer_media')) throw new AppError('Not found.', 404, 'NOT_FOUND');
  await next();
});
platformCommunityCustomerMediaRoutes.use('*', authenticate, requirePlatformRole(['support', 'billing', 'admin']), requireNetworkPlatformPermission('network:moderate'));
const run = async <T>(c: Context<Env>, fn: (s: CommunityCustomerMediaService) => Promise<T>) => {
  const store = customerMediaStore(c.env);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try { return await fn(new CommunityCustomerMediaService(db as never, store)); } catch (e) { return storageFailure(e); } finally { c.executionCtx.waitUntil(close()); }
};
platformCommunityCustomerMediaRoutes.get('/queue', async (c) => { c.header('Cache-Control', 'private, no-store'); return run(c, async (s) => ok(c, await s.queue())); });
platformCommunityCustomerMediaRoutes.get('/:handle/content', async (c) => {
  const handle = c.req.param('handle');
  const img = await run(c, (s) => s.moderatorContent(handle));
  return c.body(img.bytes as unknown as ArrayBuffer, 200, { 'Content-Type': img.contentType, ...IMAGE_RESPONSE_HEADERS });
});
platformCommunityCustomerMediaRoutes.post('/:id/decision', async (c) => {
  const body = await parseJsonBody(c.req.raw, decisionSchema);
  const id = c.req.param('id');
  return run(c, async (s) => {
    const result = await s.decide(c.get('userId') as string, id, body);
    c.set('auditMetadata', { action: body.approve ? 'community_media.approved' : 'community_media.rejected', entityType: 'community_customer_media', entityId: id, ...(body.approve ? {} : { details: { reasonCode: body.reasonCode } }) });
    return ok(c, result);
  });
});
