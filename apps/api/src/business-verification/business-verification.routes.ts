import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { Bindings } from '../config/env';
import { createDb } from '../db/client';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { resolveTenantContext, type TenantVariables } from '../middleware/tenant-context';
import { requirePermission } from '../middleware/require-permission';
import { requireBusinessWideAccess } from '../middleware/require-business-wide-access';
import { requirePlatformRole, type PlatformVariables } from '../middleware/require-platform-role';
import type { AuditVariables } from '../middleware/audit';
import { parseJsonBody } from '../lib/validate';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { AssetStoreError, type AssetStore, sha256Hex } from '../assets/asset-store';
import { R2AssetStore } from '../assets/r2-asset-store';
import { DOCUMENT_TYPES, type DocumentType } from './verification-lifecycle';
import { MAX_EVIDENCE_BYTES, prepareEvidenceUpload } from './evidence-validation';
import { BusinessVerificationService, type VerificationActor } from './business-verification.service';
import { ENTITY_TYPES, VERIFICATION_DECISIONS, VERIFICATION_REASON_CODES } from './verification-lifecycle';
import { requireVerificationPlatformPermission } from './verification-permissions';

type BusinessEnv = { Bindings: Bindings; Variables: AuthVariables & TenantVariables & AuditVariables };
type PlatformEnv = { Bindings: Bindings; Variables: AuthVariables & PlatformVariables & AuditVariables };

const actorOf = (userId: unknown, c: Context<BusinessEnv> | Context<PlatformEnv>): VerificationActor => ({
  userId: userId as string,
  ipAddress: c.req.header('cf-connecting-ip') ?? null,
  userAgent: c.req.header('user-agent') ?? null,
});
async function withService<T>(c: Context<BusinessEnv> | Context<PlatformEnv>, fn: (s: BusinessVerificationService) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    return await fn(new BusinessVerificationService(db));
  } finally {
    c.executionCtx.waitUntil(close());
  }
}

/**
 * Business side. Owner/Admin only (business-wide access plus `profile:submit`, the same authority that publishes the public profile; Manager and Staff hold
 * neither, D-02). The business id comes from the verified tenant context, never the request. The business can ONLY submit: no route lets it set a state.
 */
export const businessVerificationRoutes = new Hono<BusinessEnv>();
businessVerificationRoutes.use('*', authenticate, resolveTenantContext, requireBusinessWideAccess);
/**
 * OD-34 evidence boundary: documents live in a SEPARATE private bucket (EVIDENCE_BUCKET) behind their own switch and are only ever served to a platform
 * administrator holding `verification:review`. There is no public or business-facing read route, and no route accepts a caller-chosen storage key.
 */
const evidenceStore = (c: Context<BusinessEnv> | Context<PlatformEnv>): AssetStore => {
  if (c.env.VERIFICATION_EVIDENCE_ENABLED !== 'true') throw new AppError('Not found.', 404, 'NOT_FOUND');
  if (!c.env.EVIDENCE_BUCKET) throw new AppError('Document storage is not configured.', 503, 'STORAGE_NOT_CONFIGURED');
  return new R2AssetStore(c.env.EVIDENCE_BUCKET, MAX_EVIDENCE_BYTES);
};
const evidenceFailure = (e: unknown): never => {
  if (e instanceof AssetStoreError) throw new AppError('Document storage failed.', e.code === 'INTEGRITY' ? 500 : 503, 'STORAGE_FAILED');
  throw e;
};
const evidenceKeyId = (storageKey: string) => storageKey.split('/').pop() as string;

/** POST /business-verification/evidence?documentType=...&countryCode=XX with the raw document bytes and its real Content-Type. */
businessVerificationRoutes.post('/evidence', requirePermission('profile:submit'), async (c) => {
  const store = evidenceStore(c);
  const documentType = c.req.query('documentType') ?? '';
  if (!(DOCUMENT_TYPES as readonly string[]).includes(documentType)) throw new AppError('Unknown document type.', 422, 'VERIFICATION_DOCUMENT_TYPE_INVALID');
  const country = (c.req.query('countryCode') ?? '').toUpperCase();
  if (country !== '' && !/^[A-Z]{2}$/.test(country)) throw new AppError('A two-letter country code is required.', 422, 'VERIFICATION_COUNTRY_INVALID');
  const length = Number(c.req.header('content-length'));
  if (!Number.isFinite(length) || length < 1) throw new AppError('A Content-Length is required.', 422, 'LENGTH_REQUIRED');
  if (length > MAX_EVIDENCE_BYTES) throw new AppError('This document is too large.', 422, 'EVIDENCE_TOO_LARGE');
  const declared = (c.req.header('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  const prepared = prepareEvidenceUpload(new Uint8Array(await c.req.raw.arrayBuffer()), declared);
  if (!prepared.ok) throw new AppError('This document cannot be accepted.', 422, 'EVIDENCE_INVALID', { problem: prepared.problem });
  const businessId = c.get('businessId');
  const assetId = crypto.randomUUID();
  const sha256 = await sha256Hex(prepared.bytes);
  return withService(c, async (s) => {
    const row = await s.registerEvidence({ businessId, createdBy: c.get('userId'), documentType: documentType as DocumentType, countryCode: country || null, storageKey: `verification-evidence/${businessId}/${assetId}`, contentType: prepared.contentType, byteSize: prepared.bytes.length, sha256 });
    try {
      await store.put({ businessId, assetId }, prepared.bytes, prepared.contentType);
    } catch (e) {
      await s.setEvidenceStatus(businessId, row.id, 'removed').catch(() => undefined);
      return evidenceFailure(e);
    }
    await s.setEvidenceStatus(businessId, row.id, 'ready');
    c.set('auditMetadata', { action: 'business_verification.evidence_uploaded', entityType: 'business_verification_evidence', entityId: row.id });
    return ok(c, { id: row.id, documentType, contentType: prepared.contentType, byteSize: prepared.bytes.length }, 201);
  });
});

const submitSchema = z.object({
  entityType: z.enum(ENTITY_TYPES), countryCode: z.string().length(2),
  evidenceIds: z.array(z.uuid()).min(1).max(20), expectedVersion: z.number().int().min(0).optional(),
}).strict();

businessVerificationRoutes.get('/', requirePermission('profile:submit'), async (c) => {
  c.header('Cache-Control', 'no-store');
  return ok(c, await withService(c, (s) => s.getForBusiness(c.get('businessId'))));
});
businessVerificationRoutes.post('/submit', requirePermission('profile:submit'), async (c) => {
  const body = await parseJsonBody(c.req.raw, submitSchema);
  const result = await withService(c, (s) => s.submit(c.get('businessId'), actorOf(c.get('userId'), c), body));
  c.set('auditAlreadyRecorded', true);
  return ok(c, result);
});

/** Platform side: administrator review. `verification:review` is platform-admin only. */
export const platformBusinessVerificationRoutes = new Hono<PlatformEnv>();
platformBusinessVerificationRoutes.use('*', authenticate, requirePlatformRole(['admin']), requireVerificationPlatformPermission('verification:review'));
const decisionSchema = z.object({
  decision: z.enum(VERIFICATION_DECISIONS), reasonCode: z.enum(VERIFICATION_REASON_CODES).nullish(),
  reasonNote: z.string().max(500).nullish(), expectedVersion: z.number().int().min(0).optional(),
}).strict();
const idOf = (c: Context<PlatformEnv>) => {
  const parsed = z.uuid().safeParse(c.req.param('businessId'));
  if (!parsed.success) throw new AppError('Not found.', 404, 'VERIFICATION_NOT_FOUND');
  return parsed.data;
};

platformBusinessVerificationRoutes.get('/queue', async (c) => {
  c.header('Cache-Control', 'no-store');
  return ok(c, await withService(c, (s) => s.reviewQueue()));
});
// Same administrator and verification:review middleware as the queue; counts only.
platformBusinessVerificationRoutes.get('/queue/count', async (c) => {
  c.header('Cache-Control', 'no-store');
  return ok(c, { pending: await withService(c, (s) => s.reviewQueueCount()) });
});
platformBusinessVerificationRoutes.get('/:businessId', async (c) => {
  c.header('Cache-Control', 'no-store');
  return ok(c, await withService(c, (s) => s.detailForReview(idOf(c))));
});
/** Reviewer-only retrieval of one document. Private, never cached, never inline-rendered by a public route; every read is audited. */
platformBusinessVerificationRoutes.get('/:businessId/evidence/:evidenceId/content', async (c) => {
  const store = evidenceStore(c);
  const evidenceId = z.uuid().safeParse(c.req.param('evidenceId'));
  if (!evidenceId.success) throw new AppError('Not found.', 404, 'VERIFICATION_EVIDENCE_NOT_FOUND');
  const businessId = idOf(c);
  const row = await withService(c, (s) => s.readyEvidence(businessId, evidenceId.data));
  const object = await store.get({ businessId, assetId: evidenceKeyId(row.storageKey) }).catch(evidenceFailure);
  if (!object) throw new AppError('Document not found.', 404, 'VERIFICATION_EVIDENCE_NOT_FOUND');
  if (object.checksum !== row.sha256) throw new AppError('Document storage failed.', 500, 'STORAGE_FAILED');
  c.set('auditMetadata', { action: 'business_verification.evidence_viewed', entityType: 'business_verification_evidence', entityId: row.id });
  return c.body(object.bytes as unknown as ArrayBuffer, 200, { 'Content-Type': row.contentType, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Content-Disposition': 'attachment' });
});
platformBusinessVerificationRoutes.post('/:businessId/decisions', async (c) => {
  const { decision, reasonCode, reasonNote, expectedVersion } = await parseJsonBody(c.req.raw, decisionSchema);
  const result = await withService(c, (s) => s.decide(idOf(c), actorOf(c.get('userId'), c), decision, {
    reasonCode: reasonCode ?? null, reasonNote: reasonNote ?? null, ...(expectedVersion === undefined ? {} : { expectedVersion }),
  }));
  c.set('auditAlreadyRecorded', true);
  return ok(c, result);
});
