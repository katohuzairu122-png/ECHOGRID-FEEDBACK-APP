import { Hono } from 'hono';
import { platformSegmentPreviewSchema } from '@echo-grid-feedback/shared-types';
import type { Bindings } from '../../config/env';
import { createDb } from '../../db/client';
import { authenticate, type AuthVariables } from '../../middleware/authenticate';
import { requirePlatformRole, type PlatformVariables } from '../../middleware/require-platform-role';
import type { AuditVariables } from '../../middleware/audit';
import { AppError } from '../../lib/errors';
import { ok } from '../../lib/response';
import { PlatformSegmentService } from './segment.service';

type Env = { Bindings: Bindings; Variables: AuthVariables & PlatformVariables & AuditVariables };

/**
 * NGMP-02: platform segments (participants department). Platform administrators only; the role is re-resolved from the database on every request.
 * Counts are the only population data returned. Business-owned (RFM) segmentation is a different scope and is not reachable here.
 */
export const platformSegmentRoutes = new Hono<Env>();
platformSegmentRoutes.use('*', authenticate, requirePlatformRole(['admin']));

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const idOf = (raw: string): string => { if (!UUID_RE.test(raw)) throw new AppError('Invalid segment id.', 400, 'VALIDATION_ERROR'); return raw; };
async function withService<T>(c: { env: Bindings; executionCtx: { waitUntil(p: Promise<unknown>): void } }, fn: (s: PlatformSegmentService) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try { return await fn(new PlatformSegmentService(db)); } finally { c.executionCtx.waitUntil(close()); }
}

platformSegmentRoutes.get('/', async (c) => ok(c, await withService(c, (s) => s.list())));

platformSegmentRoutes.post('/preview', async (c) => {
  const body = platformSegmentPreviewSchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) throw new AppError('The segment rules are not valid.', 400, 'VALIDATION_ERROR');
  const input = PlatformSegmentService.parse({ ...body.data, name: 'preview' });
  return ok(c, await withService(c, (s) => s.count(input.audience, input.rules)));
});

platformSegmentRoutes.post('/', async (c) => {
  const input = PlatformSegmentService.parse(await c.req.json().catch(() => null));
  const row = await withService(c, (s) => s.create(c.get('userId') as string, input));
  c.set('auditMetadata', { action: 'platform.segment_created', entityType: 'platform_segment', entityId: row.id, details: { audience: row.audience, version: row.version } });
  return ok(c, row, 201);
});

platformSegmentRoutes.put('/:id', async (c) => {
  const id = idOf(c.req.param('id'));
  const input = PlatformSegmentService.parse(await c.req.json().catch(() => null));
  const row = await withService(c, (s) => s.update(c.get('userId') as string, id, input));
  c.set('auditMetadata', { action: 'platform.segment_updated', entityType: 'platform_segment', entityId: row.id, details: { audience: row.audience, version: row.version } });
  return ok(c, row);
});

platformSegmentRoutes.post('/:id/archive', async (c) => {
  const id = idOf(c.req.param('id'));
  const row = await withService(c, (s) => s.archive(id));
  c.set('auditMetadata', { action: 'platform.segment_archived', entityType: 'platform_segment', entityId: row.id });
  return ok(c, row);
});

platformSegmentRoutes.get('/:id/count', async (c) => {
  const id = idOf(c.req.param('id'));
  return ok(c, await withService(c, (s) => s.countOf(id)));
});
