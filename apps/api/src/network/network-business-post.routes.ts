import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { Bindings } from '../config/env';
import { createDb } from '../db/client';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { resolveTenantContext, type TenantVariables } from '../middleware/tenant-context';
import { requireBusinessWideAccess } from '../middleware/require-business-wide-access';
import { requirePermission } from '../middleware/require-permission';
import type { AuditVariables } from '../middleware/audit';
import { parseJsonBody } from '../lib/validate';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { NETWORK_LOCALES } from '../db/schema/network-posts';
import { isBusinessPublishingEnabled, isCommunityDirectPublicationEnabled, isCommunityScreeningEnabled, isPostImagesEnabled } from './network-flag';
import { CommunityScreeningService } from './community-screening.service';
import { CommunityPublicationService } from './community-publication.service';
import { CommunityModerationService } from './community-moderation.service';
import { BusinessAssetService } from '../assets/business-asset.service';
import { ingestBusinessImage, readStoredImage, IMAGE_RESPONSE_HEADERS } from '../assets/ingest-image';
import { R2AssetStore } from '../assets/r2-asset-store';
import { NetworkBusinessPostService, resolveDailyPostCap } from './network-business-post.service';

type Env = { Bindings: Bindings; Variables: AuthVariables & TenantVariables & AuditVariables };

const contentSchema = z.object({
  title: z.string().max(200).nullish(),
  category: z.string().max(40).nullish(),
  body: z.string().max(4000),
  linkUrl: z.string().max(4096).nullish(),
  contentLocale: z.enum(NETWORK_LOCALES),
  imageAssetId: z.string().uuid().nullish(),
}).strict();

const HANDLE = /^[A-Za-z0-9_-]{22}$/;

/**
 * BCOMM-03: business-side authoring of Community posts (`/network/business-posts`). Business-wide `network:post` only (Owner and Admin by
 * default; never a cashier or branch-scoped user), always re-resolved from the database by the middleware. Everything that CHANGES anything
 * needs NETWORK_BUSINESS_PUBLISHING_ENABLED (exact "true") and refuses an impersonation session; with the control closed every write answers
 * the generic 404 of an unmounted route, while reading the business's OWN posts and their moderation status stays available, so closing the
 * control never hides or deletes history. The business can never approve, reject, suspend or publish: those are platform moderation only.
 */
export const networkBusinessPostRoutes = new Hono<Env>();

networkBusinessPostRoutes.use('*', authenticate, resolveTenantContext, requireBusinessWideAccess, requirePermission('network:post'));

function writable(c: Context<Env>) {
  if (!isBusinessPublishingEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
  if (c.get('impersonatedBy')) throw new AppError('An impersonation session cannot change posts.', 403, 'IMPERSONATION_READ_ONLY');
}

async function withService<T>(c: Context<Env>, work: (service: NetworkBusinessPostService) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    return await work(new NetworkBusinessPostService(db, resolveDailyPostCap(c.env.NETWORK_BUSINESS_DAILY_POST_CAP), { enabled: isCommunityDirectPublicationEnabled(c.env) }));
  } finally {
    c.executionCtx.waitUntil(close());
  }
}

/** CP2-05: with the post-images control closed no picture may be attached (text is unaffected). */
function assertImageAllowed(c: Context<Env>, imageAssetId: string | null | undefined) {
  if (imageAssetId && !isPostImagesEnabled(c.env)) throw new AppError('Post pictures are not available.', 422, 'NETWORK_IMAGE_INVALID');
}

function handleParam(c: Context<Env>): string {
  const handle = c.req.param('handle') ?? '';
  if (!HANDLE.test(handle)) throw new AppError('Not found.', 404, 'NETWORK_NOT_FOUND');
  return handle;
}

// The audit row records WHO did WHAT to WHICH post (internal id) and never the post text.
const audit = async (c: Context<Env>, service: NetworkBusinessPostService, action: string, handle: string) =>
  c.set('auditMetadata', { action, entityType: 'network_post', entityId: await service.idOf(c.get('businessId'), handle) });

function imageStore(c: Context<Env>): R2AssetStore {
  if (!isPostImagesEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
  if (!c.env.ASSET_BUCKET) throw new AppError('Image storage is not configured.', 503, 'STORAGE_NOT_CONFIGURED');
  return new R2AssetStore(c.env.ASSET_BUCKET);
}
async function withAssets<T>(c: Context<Env>, work: (s: BusinessAssetService) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try { return await work(new BusinessAssetService(db)); } finally { c.executionCtx.waitUntil(close()); }
}

/** POST /network/business-posts/images with the raw image bytes and the real image Content-Type. The kind is fixed (`post_image`); the caller never chooses it. */
networkBusinessPostRoutes.post('/images', async (c) => {
  writable(c);
  const store = imageStore(c);
  const { row, created } = await withAssets(c, (s) => ingestBusinessImage(s, store, {
    businessId: c.get('businessId'), actorUserId: c.get('userId'), kind: 'post_image',
    declaredType: (c.req.header('content-type') ?? '').split(';')[0]!.trim().toLowerCase(),
    declaredLength: Number(c.req.header('content-length')),
    read: async () => new Uint8Array(await c.req.raw.arrayBuffer()),
  }));
  c.header('Cache-Control', 'private, no-store');
  return ok(c, { id: row.id, contentType: row.contentType, width: row.width, height: row.height, byteSize: row.byteSize }, created ? 201 : 200);
});

/** Recent reusable post pictures. Same tenant, scope, permission and image control as the existing upload/preview routes. */
networkBusinessPostRoutes.get('/images', async (c) => {
  imageStore(c);
  c.header('Cache-Control', 'private, no-store');
  return withAssets(c, async (service) => ok(c, await service.listReadyPostImages(c.get('businessId'))));
});

/** The business's OWN preview of one of its post images (tenant-scoped; never served to customers by this route). */
networkBusinessPostRoutes.get('/images/:id', async (c) => {
  const id = z.string().uuid().safeParse(c.req.param('id'));
  if (!id.success) throw new AppError('Not found.', 404, 'NETWORK_NOT_FOUND');
  const store = imageStore(c);
  const row = await withAssets(c, (s) => s.get(c.get('businessId'), id.data).catch(() => null));
  if (!row || row.kind !== 'post_image') throw new AppError('Not found.', 404, 'NETWORK_NOT_FOUND');
  const bytes = await readStoredImage(store, row);
  if (!bytes) throw new AppError('Not found.', 404, 'NETWORK_NOT_FOUND');
  return c.body(bytes as unknown as ArrayBuffer, 200, IMAGE_RESPONSE_HEADERS(row.contentType));
});

networkBusinessPostRoutes.get('/', (c) =>
  withService(c, async (service) => {
    c.header('Cache-Control', 'private, no-store');
    return ok(c, await service.list(c.get('businessId')));
  }));

/**
 * COMMUNITY-SCREEN-01B: the Community Rules Checker. Its own control (COMMUNITY_SCREENING_ENABLED, generic 404 when closed). It reports and records evidence only:
 * it never publishes, approves or edits a post, and a result the browser computed is never accepted (the body below has no verdict field and the server recomputes).
 */
function screeningOpen(c: Context<Env>) {
  if (!isCommunityScreeningEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
}
async function withScreening<T>(c: Context<Env>, work: (service: CommunityScreeningService) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    // TSL-COMMUNITY-ACCESS-R01: the checklist follows the same active bundle as publication (profile not required only when that approved bundle says so).
    const bundle = isCommunityDirectPublicationEnabled(c.env) ? await new CommunityPublicationService(db, { enabled: true }).activeBundle() : null;
    return await work(new CommunityScreeningService(db, resolveDailyPostCap(c.env.NETWORK_BUSINESS_DAILY_POST_CAP), { profileRequired: bundle?.parameters.requirePublishedProfile !== false }));
  } finally {
    c.executionCtx.waitUntil(close());
  }
}
const previewSchema = z.object({
  title: z.string().max(200).nullish(),
  body: z.string().max(10000),
  linkUrl: z.string().max(4096).nullish(),
  contentLocale: z.string().min(2).max(10),
  imageAssetId: z.string().uuid().nullish(),
}).strict();

// Stateless live checklist for unsaved text: nothing is stored. Read-only, so it is also available to an impersonation session.
networkBusinessPostRoutes.post('/screening/preview', async (c) => {
  screeningOpen(c);
  const body = await parseJsonBody(c.req.raw, previewSchema);
  c.header('Cache-Control', 'private, no-store');
  return withScreening(c, async (service) => ok(c, await service.preview(c.get('businessId'), { title: body.title, body: body.body, linkUrl: body.linkUrl, contentLocale: body.contentLocale, hasImage: Boolean(body.imageAssetId) })));
});

// Declared before '/:handle' so "eligibility" is never read as a post handle.
networkBusinessPostRoutes.get('/eligibility', (c) =>
  withService(c, async (service) => {
    c.header('Cache-Control', 'private, no-store');
    return ok(c, await service.eligibility(c.get('businessId')));
  }));

/**
 * COMMUNITY-SCREEN-01G: the business's statements of reasons and its appeals. Declared before '/:handle' so "notices" is never read as a post handle.
 * Notices carry a code-owned reason and effect, never post text and never the reporter. Appeals stay available while publishing is closed: a business must be
 * able to challenge a decision even when it cannot post. An impersonation session can read but not appeal.
 */
async function withModeration<T>(c: Context<Env>, work: (service: CommunityModerationService) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try { return await work(new CommunityModerationService(db)); } finally { c.executionCtx.waitUntil(close()); }
}
networkBusinessPostRoutes.get('/notices', (c) =>
  withModeration(c, async (service) => {
    c.header('Cache-Control', 'private, no-store');
    return ok(c, await service.listNotices(c.get('businessId')));
  }));

const appealSchema = z.object({ statement: z.string().min(1).max(1000) }).strict();
networkBusinessPostRoutes.post('/notices/:id/appeal', async (c) => {
  if (c.get('impersonatedBy')) throw new AppError('An impersonation session cannot file an appeal.', 403, 'IMPERSONATION_READ_ONLY');
  const id = z.string().uuid().safeParse(c.req.param('id'));
  if (!id.success) throw new AppError('Not found.', 404, 'NETWORK_NOT_FOUND');
  const body = await parseJsonBody(c.req.raw, appealSchema);
  return withModeration(c, async (service) => {
    const { appealId } = await service.fileAppeal(c.get('businessId'), c.get('userId'), id.data, body.statement);
    c.set('auditMetadata', { action: 'network.business_appeal_filed', entityType: 'community_appeal', entityId: appealId });
    return ok(c, { appealId }, 201);
  });
});

networkBusinessPostRoutes.get('/:handle', (c) =>
  withService(c, async (service) => {
    c.header('Cache-Control', 'private, no-store');
    return ok(c, await service.get(c.get('businessId'), handleParam(c)));
  }));

networkBusinessPostRoutes.post('/', async (c) => {
  writable(c);
  const body = await parseJsonBody(c.req.raw, contentSchema);
  assertImageAllowed(c, body.imageAssetId);
  return withService(c, async (service) => {
    const post = await service.createDraft(c.get('businessId'), c.get('userId') as string, body);
    await audit(c, service, 'network.business_post_draft_created', post.handle);
    return ok(c, post, 201);
  });
});

networkBusinessPostRoutes.put('/:handle/draft', async (c) => {
  writable(c);
  const body = await parseJsonBody(c.req.raw, contentSchema);
  assertImageAllowed(c, body.imageAssetId);
  return withService(c, async (service) => {
    const handle = handleParam(c);
    const post = await service.saveDraft(c.get('businessId'), handle, c.get('userId') as string, body);
    await audit(c, service, 'network.business_post_draft_saved', handle);
    return ok(c, post);
  });
});

// Screens the saved latest revision of one of the business's own posts and records the decision (idempotent). Changes no post state.
networkBusinessPostRoutes.post('/:handle/screening', async (c) => {
  screeningOpen(c);
  if (c.get('impersonatedBy')) throw new AppError('An impersonation session cannot change posts.', 403, 'IMPERSONATION_READ_ONLY');
  const handle = handleParam(c);
  c.header('Cache-Control', 'private, no-store');
  return withScreening(c, async (service) => {
    const recorded = await service.screenPost(c.get('businessId'), handle, c.get('userId') as string);
    c.set('auditMetadata', { action: 'network.business_post_screened', entityType: 'network_post_revision', entityId: recorded.decisionId });
    return ok(c, recorded, recorded.recorded ? 201 : 200);
  });
});

networkBusinessPostRoutes.post('/:handle/submit', async (c) => {
  writable(c);
  return withService(c, async (service) => {
    const handle = handleParam(c);
    const post = await service.submit(c.get('businessId'), handle, c.get('userId') as string);
    await audit(c, service, 'network.business_post_submitted', handle);
    if (post.stage === 'live') await audit(c, service, 'network.business_post_published_directly', handle);
    return ok(c, post);
  });
});

networkBusinessPostRoutes.post('/:handle/restore', async (c) => {
  writable(c);
  return withService(c, async (service) => {
    const handle = handleParam(c);
    const post = await service.restore(c.get('businessId'), handle);
    await audit(c, service, 'network.business_post_restored', handle);
    return ok(c, post);
  });
});
networkBusinessPostRoutes.get('/:handle/revisions', (c) =>
  withService(c, async (service) => ok(c, await service.revisions(c.get('businessId'), handleParam(c)))));
networkBusinessPostRoutes.post('/:handle/archive', async (c) => {
  writable(c);
  return withService(c, async (service) => {
    const handle = handleParam(c);
    const post = await service.archive(c.get('businessId'), handle);
    await audit(c, service, 'network.business_post_archived', handle);
    return ok(c, post);
  });
});
