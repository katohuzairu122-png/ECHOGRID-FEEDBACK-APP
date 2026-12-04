import { Hono, type Context } from 'hono';
import { createMiddleware } from 'hono/factory';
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
import { AppError } from '../lib/errors';
import { isBusinessAssetsEnabled } from './business-asset-flag';
import { BusinessAssetService } from './business-asset.service';
import { ASSET_KINDS, maxBytesFor } from './image-validation';
import { prepareImageUpload } from './image-prepare';
import { AssetStoreError, sha256Hex, type AssetStore } from './asset-store';
import { R2AssetStore } from './r2-asset-store';

type Env = { Bindings: Bindings; Variables: AuthVariables & TenantVariables & AuditVariables };

/**
 * CONT-20: business image upload, authorised retrieval and controlled removal. A generic 404 unless BUSINESS_ASSETS_ENABLED is exactly "true" (before
 * authentication). Needs `rewards:manage` to change and `loyalty:view` to read, business-wide access (no cashier). Uploads are validated from their BYTES (type
 * sniffed, dimensions read, size capped) before anything is registered; with no ASSET_BUCKET binding every write is refused (503), never stored somewhere else.
 * Retrieval is tenant-scoped, served private/no-store with nosniff. The registry row is never deleted: removal marks it removed and deletes the BYTES.
 */
export const businessAssetRoutes = new Hono<Env>();
const gate = createMiddleware<{ Bindings: Bindings }>(async (c, next) => {
  if (!isBusinessAssetsEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
  await next();
});
businessAssetRoutes.use('*', gate, authenticate, resolveTenantContext);

const confirmBody = z.strictObject({ confirm: z.literal(true) });
const idParam = (c: Context<Env>) => {
  const parsed = z.uuid().safeParse(c.req.param('id'));
  if (!parsed.success) throw new AppError('Not found.', 404, 'NOT_FOUND');
  return parsed.data;
};
const audit = (c: Context<Env>, action: string, entityId: string) => c.set('auditMetadata', { action, entityType: 'business_asset', entityId });

function storeOf(c: Context<Env>): AssetStore {
  if (!c.env.ASSET_BUCKET) throw new AppError('Image storage is not configured.', 503, 'STORAGE_NOT_CONFIGURED');
  return new R2AssetStore(c.env.ASSET_BUCKET);
}
async function withService<T>(c: Context<Env>, fn: (s: BusinessAssetService) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try { return await fn(new BusinessAssetService(db)); } finally { c.executionCtx.waitUntil(close()); }
}
const storageFailure = (e: unknown): never => {
  if (e instanceof AssetStoreError) throw new AppError('Image storage failed.', e.code === 'INTEGRITY' ? 500 : 503, 'STORAGE_FAILED');
  throw e;
};

businessAssetRoutes.get('/', requirePermission('loyalty:view'), requireBusinessWideAccess, async (c) => {
  const kind = c.req.query('kind');
  if (kind !== undefined && !(ASSET_KINDS as readonly string[]).includes(kind)) throw new AppError('Unknown asset kind.', 400, 'VALIDATION_ERROR');
  c.header('Cache-Control', 'no-store');
  return withService(c, async (s) => ok(c, await s.list(c.get('businessId'), kind as (typeof ASSET_KINDS)[number] | undefined)));
});

/** POST /business-assets?kind=card_logo with the raw image bytes as the body and the real image Content-Type. */
businessAssetRoutes.post('/', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const store = storeOf(c);
  const kind = c.req.query('kind') ?? '';
  const declared = (c.req.header('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  const length = Number(c.req.header('content-length'));
  if (!Number.isFinite(length) || length < 1) throw new AppError('A Content-Length is required.', 422, 'LENGTH_REQUIRED');
  if (!(ASSET_KINDS as readonly string[]).includes(kind)) throw new AppError('Unknown asset kind.', 422, 'ASSET_KIND_INVALID');
  if (length > maxBytesFor(kind)) throw new AppError('This image is too large.', 422, 'ASSET_TOO_LARGE');
  const rawBytes = new Uint8Array(await c.req.raw.arrayBuffer());
  const prepared = prepareImageUpload(rawBytes, declared, kind); // validate, strip metadata, re-validate: what is hashed and stored is the cleaned image
  if (!prepared.ok) throw new AppError('This image cannot be accepted.', 422, 'ASSET_INVALID', { problem: prepared.problem });
  const { bytes, verdict } = prepared;
  const sha256 = await sha256Hex(bytes);
  return withService(c, async (s) => {
    // The same picture uploaded again for the same purpose is the same library item: return it rather than storing or failing.
    const existing = await s.findLive(c.get('businessId'), kind, sha256);
    if (existing?.status === 'ready') return ok(c, existing, 200);
    const row = await s.registerPending(c.get('businessId'), c.get('userId'), { kind, sha256, verdict });
    try {
      await store.put({ businessId: row.businessId, assetId: row.id }, bytes, verdict.contentType);
    } catch (e) {
      await s.remove(row.businessId, row.id).catch(() => undefined); // never leave a pending row with no bytes behind it
      return storageFailure(e);
    }
    const ready = await s.markReady(row.businessId, row.id);
    audit(c, 'business_asset.uploaded', ready.id);
    return ok(c, ready, 201);
  });
});

businessAssetRoutes.get('/:id/content', requirePermission('loyalty:view'), requireBusinessWideAccess, async (c) => {
  const id = idParam(c);
  const store = storeOf(c);
  const row = await withService(c, (s) => s.get(c.get('businessId'), id));
  if (row.status !== 'ready') throw new AppError('Asset not found.', 404, 'ASSET_NOT_FOUND');
  const object = await store.get({ businessId: row.businessId, assetId: row.id }).catch(storageFailure);
  if (!object) throw new AppError('Asset not found.', 404, 'ASSET_NOT_FOUND');
  // The registry's checksum is the source of truth: bytes that do not match it are never served, whatever the store says.
  if (object.checksum !== row.sha256) throw new AppError('Image storage failed.', 500, 'STORAGE_FAILED');
  return c.body(object.bytes as unknown as ArrayBuffer, 200, { 'Content-Type': row.contentType, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Content-Disposition': 'inline' });
});

/** Marks the asset removed (refused while a card design uses it) and deletes the stored bytes. The registry row is kept as evidence. */
businessAssetRoutes.post('/:id/remove', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const id = idParam(c);
  await parseJsonBody(c.req.raw, confirmBody);
  const store = storeOf(c);
  return withService(c, async (s) => {
    const row = await s.remove(c.get('businessId'), id);
    await store.delete({ businessId: row.businessId, assetId: row.id }).catch(storageFailure);
    audit(c, 'business_asset.removed', id);
    return ok(c, row);
  });
});
