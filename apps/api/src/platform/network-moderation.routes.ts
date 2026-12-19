import { APPEAL_OUTCOMES, NETWORK_DRAFT_HANDLE } from '@echo-grid-feedback/shared-types';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { sql } from 'drizzle-orm';
import type { Bindings } from '../config/env';
import { createDb, type Database } from '../db/client';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { requirePlatformRole, type PlatformVariables } from '../middleware/require-platform-role';
import type { AuditVariables } from '../middleware/audit';
import { parseJsonBody } from '../lib/validate';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { NETWORK_LOCALES } from '../db/schema/network-posts';
import { NetworkPostService, type NetworkPostRow } from '../network/network-post.service';
import { CommunityModerationService } from '../network/community-moderation.service';
import { listNetworkModerationHistory } from '../network/network-moderation-history';
import { isNetworkFeedEnabled, isOfficialDirectPublishingEnabled } from '../network/network-flag';
import { BusinessAssetService } from '../assets/business-asset.service';
import { readStoredImage, IMAGE_RESPONSE_HEADERS } from '../assets/ingest-image';
import { R2AssetStore } from '../assets/r2-asset-store';
import { requireNetworkPlatformPermission } from './network-permissions';
import { networkAuthorityGuard, resolveNetworkAuthority, DELEGABLE_SCOPES, type AuthorityResolver, type NetworkAuthority } from './network-authority';
import { NetworkPublishingAccessService } from '../network/network-publishing-access.service';
import { NetworkOfficialPublishingService } from '../network/network-official-publishing.service';
import { OfficialMediaJobService, officialMediaJobsEnabled } from '../network/official-media-jobs';
import { OfficialAttachmentService, officialMediaEnabled, readOfficialAttachment } from '../network/official-media-attachments';
import { TidcsAvPreview, tidcsAvEnabled } from '../network/tidcs-av-preview';
import { preflightOfficialMedia } from '../network/official-media-preflight';
import { getNetworkSavedDraft, listNetworkSavedDrafts, type NetworkDraftCursor } from '../network/network-saved-drafts';

type Env = { Bindings: Bindings; Variables: AuthVariables & PlatformVariables & AuditVariables & { networkAuthority: NetworkAuthority } };

const contentSchema = z.object({
  title: z.string().max(240).nullish(),
  body: z.string().max(8000),
  linkUrl: z.string().max(4096).nullish(),
  contentLocale: z.enum(NETWORK_LOCALES),
}).strict();
const reasonSchema = z.object({ reasonCode: z.string().max(64) }).strict();

const present = (post: NetworkPostRow) => ({
  handle: post.handle,
  state: post.state,
  pinned: post.pinned,
  publishedAt: post.publishedAt?.toISOString() ?? null,
  expiresAt: post.expiresAt?.toISOString() ?? null,
});

/**
 * Platform moderation and official authoring (NETWORK-01). Disabled by default: with the feature flag off every path
 * answers the generic 404 of an unmounted route, before authentication. All routes need a platform `admin`
 * (re-resolved from the database per request; impersonation is refused by requirePlatformRole). Authoring and
 * moderation are separate code-owned permissions; separation of duties (author never approves; two distinct
 * approvers) is enforced in the service and again by database triggers. Audit rows record actor, action and entity.
 */
export function createNetworkModerationRoutes(options: { open?: (c: Context<Env>) => Promise<{ db: Database; release: () => void }>; resolveAuthority?: AuthorityResolver } = {}) {
  const routes = new Hono<Env>();
  const open = options.open ?? (async (c: Context<Env>) => {
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    return { db, release: () => c.executionCtx.waitUntil(close()) };
  });

  routes.use('*', async (c, next) => {
    if (!isNetworkFeedEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
    await next();
  });
  // The P4E capability is absent before auth in staging/production or when unbound.
  for (const path of ['/posts/:handle/tidcs-av','/posts/:handle/tidcs-av/*']) {
    routes.use(path, async (c,next) => {
      if (!tidcsAvEnabled(c.env)) throw new AppError('Not found.',404,'NOT_FOUND');
      await next();
    });
  }
  routes.use('*', authenticate, requirePlatformRole(['support', 'billing', 'admin']));

  // MEDIA-01-RBAC-01 (Owner D1): official authorities are re-resolved from the database on EVERY request (verified owner or an active Owner delegation),
  // never from the token, the client or the environment, so a revocation applies to the next request of an already authenticated session.
  const resolveAuthority: AuthorityResolver = options.resolveAuthority ?? (async (c) => {
    const handle = await open(c);
    try { return await resolveNetworkAuthority(handle.db as unknown as Parameters<typeof resolveNetworkAuthority>[0], c.get('userId') as string, c.get('platformRole')); } finally { handle.release(); }
  });
  const needs = (...permissions: Parameters<typeof networkAuthorityGuard>[1][]) => networkAuthorityGuard(resolveAuthority, ...permissions);

  async function run<T>(c: Context<Env>, work: (service: NetworkPostService) => Promise<T>): Promise<T> {
    const handle = await open(c);
    try {
      return await work(new NetworkPostService(handle.db));
    } finally {
      handle.release();
    }
  }

  async function postByHandle(service: NetworkPostService, c: Context<Env>): Promise<NetworkPostRow> {
    const post = await service.findByHandle(c.req.param('handle') ?? '');
    if (!post) throw new AppError('Not found.', 404, 'NETWORK_NOT_FOUND');
    return post;
  }

  const audit = (c: Context<Env>, action: string, entityId: string, details?: unknown) =>
    c.set('auditMetadata', { action, entityType: 'network_post', entityId, ...(details !== undefined ? { details } : {}) });

  /**
   * COMMUNITY-SCREEN-01F/01G: report triage and appeal review for business posts. Same gates as the rest of this router (feed flag, platform role, the
   * `network:moderate` permission re-resolved per request). Reporter identity and post text are never returned. Reviewer separation is also a database trigger.
   */
  async function moderation<T>(c: Context<Env>, work: (service: CommunityModerationService) => Promise<T>): Promise<T> {
    const handle = await open(c);
    try { return await work(new CommunityModerationService(handle.db)); } finally { handle.release(); }
  }
  const handleOf = (c: Context<Env>) => {
    const h = c.req.param('handle') ?? '';
    if (!NETWORK_DRAFT_HANDLE.test(h)) throw new AppError('Not found.', 404, 'NETWORK_NOT_FOUND');
    return h;
  };
  // WEB-04: audit_log.entity_id is a uuid column and the report routes address a post by its opaque 22-character handle, so the handle goes in the
  // details (the entity id stays empty). Passing the handle as the entity id made the audit insert fail and lose the row.
  const auditReport = (c: Context<Env>, action: string, handle: string, details?: unknown) =>
    c.set('auditMetadata', { action, entityType: 'network_post', details: { handle, ...(details && typeof details === 'object' ? details : {}) } });

  routes.get('/reports', requireNetworkPlatformPermission('network:moderate'), (c) =>
    moderation(c, async (service) => { c.header('Cache-Control', 'private, no-store'); return ok(c, await service.reportQueue()); }));
  routes.get('/reports/:handle/rescreen', requireNetworkPlatformPermission('network:moderate'), (c) =>
    moderation(c, async (service) => { c.header('Cache-Control', 'private, no-store'); return ok(c, await service.rescreen(handleOf(c))); }));
  routes.post('/reports/:handle/hide', requireNetworkPlatformPermission('network:moderate'), (c) =>
    moderation(c, async (service) => { await service.hidePendingReview(handleOf(c), c.get('userId') as string); auditReport(c, 'network.post_hidden_pending_review', handleOf(c)); return ok(c, { hidden: true }); }));
  routes.post('/reports/:handle/dismiss', requireNetworkPlatformPermission('network:moderate'), (c) =>
    moderation(c, async (service) => { const r = await service.dismiss(handleOf(c), c.get('userId') as string); auditReport(c, 'network.report_dismissed', handleOf(c), r); return ok(c, r); }));
  routes.post('/reports/:handle/confirm', requireNetworkPlatformPermission('network:moderate'), async (c) => {
    const body = await parseJsonBody(c.req.raw, z.object({ reasonCode: z.string().max(64).optional() }).strict());
    return moderation(c, async (service) => { const r = await service.confirm(handleOf(c), c.get('userId') as string, body.reasonCode); auditReport(c, 'network.report_confirmed', handleOf(c)); return ok(c, r); });
  });

  routes.get('/appeals', requireNetworkPlatformPermission('network:moderate'), (c) =>
    moderation(c, async (service) => { c.header('Cache-Control', 'private, no-store'); return ok(c, await service.appealQueue()); }));
  routes.post('/appeals/:id/decide', requireNetworkPlatformPermission('network:moderate'), async (c) => {
    const id = z.string().uuid().safeParse(c.req.param('id'));
    if (!id.success) throw new AppError('Not found.', 404, 'NETWORK_NOT_FOUND');
    const body = await parseJsonBody(c.req.raw, z.object({ outcome: z.enum(APPEAL_OUTCOMES), reason: z.string().min(1).max(1000), replacementReasonCode: z.string().max(64).optional() }).strict());
    return moderation(c, async (service) => {
      const r = await service.decideAppeal(id.data, c.get('userId') as string, c.get('platformRole') === 'admin', body);
      c.set('auditMetadata', { action: 'network.appeal_decided', entityType: 'community_appeal', entityId: id.data, details: { outcome: body.outcome } });
      return ok(c, r);
    });
  });

  routes.get('/history', requireNetworkPlatformPermission('network:moderate'), async (c) => {
    c.header('Cache-Control', 'private, no-store');
    const params = new URL(c.req.url).searchParams;
    const cursors = params.getAll('cursor');
    const cursor = cursors[0];
    if (Array.from(params.keys()).some((key) => key !== 'cursor') || cursors.length > 1 ||
        (cursor !== undefined && !z.uuid().safeParse(cursor).success)) {
      throw new AppError('Invalid history pagination.', 400, 'INVALID_HISTORY_PAGINATION');
    }
    const { db, release } = await open(c);
    try {
      return ok(c, await listNetworkModerationHistory(db, cursor));
    } finally {
      release();
    }
  });

  routes.get('/queue', requireNetworkPlatformPermission('network:moderate'), async (c) =>
    run(c, async (service) => {
      const rows = await service.queue();
      c.header('Cache-Control', 'private, no-store');
      const attachments = new Map<string,{id:string;contentType:string}>();
      if (officialMediaEnabled(c.env) && rows.length) {
        const h = await open(c);
        try {
          const refs = await h.db.execute(sql`select a.revision_id,a.id,a.content_type from network_official_attachments a
            join network_post_revisions r on r.id=a.revision_id and r.status='submitted'
            join network_official_media m on m.id=a.input_id and m.content_digest=r.content_digest
            where a.detached_at is null and a.stored_at is not null and a.revision_id in (${sql.join(rows.map(r=>sql`${r.revisionId}::uuid`),sql`, `)})`);
          for (const ref of refs.rows as {revision_id:string;id:string;content_type:string}[]) attachments.set(ref.revision_id,{id:ref.id,contentType:ref.content_type});
        } finally { h.release(); }
      }
      return ok(c, rows.map((r) => ({ ...r, authorUserId: undefined, submittedAt: r.submittedAt?.toISOString() ?? null, ...(attachments.has(r.revisionId)?{officialMedia:attachments.get(r.revisionId)}:{}) })));
    }));

  /** Moderator preview of the image on a revision awaiting review. Only SUBMITTED revisions are viewable; nothing else is exposed through this route. */
  routes.get('/revisions/:id/image', requireNetworkPlatformPermission('network:moderate'), async (c) => {
    const id = z.string().uuid().safeParse(c.req.param('id'));
    if (!id.success) throw new AppError('Not found.', 404, 'NETWORK_NOT_FOUND');
    if (!c.env.ASSET_BUCKET) throw new AppError('Image storage is not configured.', 503, 'STORAGE_NOT_CONFIGURED');
    const { db, release } = await open(c);
    try {
      const ref = await new NetworkPostService(db).submittedRevisionImage(id.data);
      if (!ref) throw new AppError('Not found.', 404, 'NETWORK_NOT_FOUND');
      const row = await new BusinessAssetService(db).get(ref.businessId, ref.assetId).catch(() => null);
      if (!row || row.kind !== 'post_image') throw new AppError('Not found.', 404, 'NETWORK_NOT_FOUND');
      const bytes = await readStoredImage(new R2AssetStore(c.env.ASSET_BUCKET), row);
      if (!bytes) throw new AppError('Not found.', 404, 'NETWORK_NOT_FOUND');
      return c.body(bytes as unknown as ArrayBuffer, 200, IMAGE_RESPONSE_HEADERS(row.contentType));
    } finally {
      release();
    }
  });

  // MEDIA-04B/D preflight only: ordinary authoring permission, no storage or publication side effect.
  routes.post('/media/preflight', needs('network:author'), async (c) => {
    if (c.env.NETWORK_OFFICIAL_MEDIA_PREFLIGHT_ENABLED !== 'true') throw new AppError('Not found.', 404, 'NOT_FOUND');
    c.header('Cache-Control', 'private, no-store');
    return ok(c, await preflightOfficialMedia(c.req.raw));
  });

  // P4E private draft candidate: deliberately not a network_official_attachment or publishing job.
  routes.post('/posts/:handle/tidcs-av', needs('network:author'), async c => {
    if (!tidcsAvEnabled(c.env) || new URL(c.req.url).search) throw new AppError('Not found.',404,'NOT_FOUND');
    const h=await open(c);
    try {
      c.header('Cache-Control','private, no-store');
      const result=await new TidcsAvPreview(h.db,c.env).put(handleOf(c),c.get('userId') as string,c.get('platformRole'),c.req.raw);
      c.set('auditMetadata',{action:'network.tidcs_private_preview_stored',entityType:'network_post',details:{postHandle:handleOf(c),sha256:result.sha256}});
      return ok(c,result,201);
    } finally {h.release();}
  });
  routes.get('/posts/:handle/tidcs-av', needs('network:author'), async c => {
    if (!tidcsAvEnabled(c.env) || new URL(c.req.url).search) throw new AppError('Not found.',404,'NOT_FOUND');
    const h=await open(c);
    try {c.header('Cache-Control','private, no-store');return ok(c,await new TidcsAvPreview(h.db,c.env).read(handleOf(c),c.get('userId') as string,c.get('platformRole')));}
    finally {h.release();}
  });
  routes.get('/posts/:handle/tidcs-av/:sha/:part', needs('network:author'), async c => {
    if (!tidcsAvEnabled(c.env) || new URL(c.req.url).search) throw new AppError('Not found.',404,'NOT_FOUND');
    const h=await open(c);
    try {
      const result=await new TidcsAvPreview(h.db,c.env).read(handleOf(c),c.get('userId') as string,c.get('platformRole'),c.req.param('part'),c.req.header('range'),c.req.param('sha'));
      if (!(result instanceof Response)) throw new AppError('Not found.',404,'NOT_FOUND');
      return result;
    } finally {h.release();}
  });

  routes.get('/posts/:handle/media', needs('network:author'), async c => {
    if (!officialMediaEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
    const h = await open(c);
    try { c.header('Cache-Control', 'private, no-store'); return ok(c, await new OfficialMediaJobService(h.db,c.env).get(handleOf(c), c.get('userId') as string)); }
    finally { h.release(); }
  });
  routes.post('/posts/:handle/media', needs('network:author'), async c => {
    if (!officialMediaJobsEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
    const h = await open(c);
    try {
      c.header('Cache-Control', 'private, no-store');
      const result=await new OfficialMediaJobService(h.db,c.env).start(handleOf(c),c.get('userId') as string,c.get('platformRole'),c.req.raw);
      c.set('auditAlreadyRecorded',true);
      return ok(c,result,202);
    }
    finally { h.release(); }
  });
  routes.post('/posts/:handle/media/retry', needs('network:author'), async c=>{
    if(!officialMediaJobsEnabled(c.env))throw new AppError('Not found.',404,'NOT_FOUND');
    const h=await open(c);
    try{const result=await new OfficialMediaJobService(h.db,c.env).retry(handleOf(c),c.get('userId') as string,c.get('platformRole'));c.set('auditAlreadyRecorded',true);return ok(c,result,202);}finally{h.release();}
  });
  routes.delete('/posts/:handle/media', needs('network:author'), async c => {
    if (c.env.NETWORK_OFFICIAL_ATTACHMENTS_ENABLED !== 'true') throw new AppError('Not found.', 404, 'NOT_FOUND');
    const h = await open(c);
    try {
      const result=await new OfficialAttachmentService(h.db,c.env).detach(handleOf(c),c.get('userId') as string,c.get('platformRole'));
      c.set('auditMetadata',{action:'network.official_media_detached',entityType:'network_official_attachment',details:{postHandle:handleOf(c)}});
      return ok(c,result);
    }
    finally { h.release(); }
  });
  // Measurement only, not an entitlement or a deletion policy. No identities or object keys exposed.
  routes.get('/media/usage', needs('network:view_publication_audit'), async c => {
    if (!officialMediaEnabled(c.env)) throw new AppError('Not found.',404,'NOT_FOUND');
    const h=await open(c);
    try {
      c.header('Cache-Control','private, no-store');
      const result=await h.db.execute(sql`select count(*)::int as reservations,
        count(*) filter(where stored_at is not null)::int as stored,
        count(*) filter(where detached_at is not null)::int as detached,
        count(*) filter(where stored_at is null and detached_at is null)::int as pending,
        coalesce(sum(byte_size),0)::text as reserved_bytes,
        coalesce(sum(byte_size) filter(where stored_at is not null),0)::text as stored_bytes,
        (select coalesce(sum(m.byte_size),0)::text from network_official_media_jobs j join network_official_media m on m.id=j.input_id) as input_reserved_bytes,
        (select coalesce(sum(attempts),0)::int from network_official_media_jobs) as processing_attempts,
        (select count(*)::int from network_official_media_jobs where state='FAILED' or cancelled_at is not null) as failed_or_cancelled_jobs,
        (select coalesce(sum(m.byte_size),0)::text from network_official_media_jobs j join network_official_media m on m.id=j.input_id where j.state='FAILED' or j.cancelled_at is not null) as failed_or_cancelled_input_reserved_bytes,
        coalesce(sum(byte_size) filter(where detached_at is not null),0)::text as detached_output_reserved_bytes
        from network_official_attachments`);
      return ok(c,result.rows[0]);
    } finally {h.release();}
  });
  routes.get('/media/:id/preview', needs('network:moderate'), async c => {
    const id = z.string().uuid().safeParse(c.req.param('id'));
    if (!id.success) throw new AppError('Not found.',404,'NOT_FOUND');
    const h = await open(c);
    try {
      const media = await readOfficialAttachment(h.db,c.env,id.data,'moderator');
      return c.body(media.bytes as unknown as ArrayBuffer,200,{...IMAGE_RESPONSE_HEADERS(media.contentType)});
    } finally { h.release(); }
  });

  routes.get('/media/:id/author-preview', needs('network:author'), async c => {
    const id = z.string().uuid().safeParse(c.req.param('id'));
    if (!id.success) throw new AppError('Not found.',404,'NOT_FOUND');
    const h = await open(c);
    try {
      const media = await readOfficialAttachment(h.db,c.env,id.data,{author:c.get('userId') as string});
      return c.body(media.bytes as unknown as ArrayBuffer,200,IMAGE_RESPONSE_HEADERS(media.contentType));
    } finally { h.release(); }
  });

  routes.post('/posts', needs('network:author'), async (c) => {
    const body = await parseJsonBody(c.req.raw, contentSchema);
    return run(c, async (service) => {
      const { post, revision } = await service.createDraft(c.get('userId') as string, body);
      audit(c, 'network.post_draft_created', post.id);
      return ok(c, { ...present(post), revisionId: revision.id, revisionNo: revision.revisionNo }, 201);
    });
  });

  routes.put('/posts/:handle/draft', needs('network:author'), async (c) => {
    const body = await parseJsonBody(c.req.raw, contentSchema);
    return run(c, async (service) => {
      const post = await postByHandle(service, c);
      const revision = await service.saveDraft(post.id, c.get('userId') as string, body);
      audit(c, 'network.post_draft_saved', post.id, { revisionNo: revision.revisionNo });
      return ok(c, { revisionId: revision.id, revisionNo: revision.revisionNo, status: revision.status });
    });
  });

  routes.post('/posts/:handle/submit', needs('network:author'), async (c) =>
    run(c, async (service) => {
      const post = await postByHandle(service, c);
      const revision = await service.submit(post.id, c.get('userId') as string);
      audit(c, 'network.revision_submitted', post.id, { revisionNo: revision.revisionNo });
      return ok(c, { revisionId: revision.id, status: revision.status });
    }));

  routes.post('/revisions/:id/approve', requireNetworkPlatformPermission('network:moderate'), async (c) =>
    run(c, async (service) => {
      const outcome = await service.approve(c.req.param('id') ?? '', c.get('userId') as string);
      audit(c, outcome.status === 'published' ? 'network.post_published' : 'network.revision_approved', c.req.param('id') ?? '');
      return ok(c, outcome.status === 'published'
        ? { status: 'published', approvals: outcome.approvals, post: present(outcome.post) }
        : { status: 'recorded', approvals: outcome.approvals, required: outcome.required });
    }));

  routes.post('/revisions/:id/reject', requireNetworkPlatformPermission('network:moderate'), async (c) => {
    const body = await parseJsonBody(c.req.raw, reasonSchema);
    return run(c, async (service) => {
      const revision = await service.reject(c.req.param('id') ?? '', c.get('userId') as string, body.reasonCode);
      audit(c, 'network.revision_rejected', revision.postId, { reasonCode: revision.reasonCode });
      return ok(c, { revisionId: revision.id, status: revision.status });
    });
  });

  routes.post('/posts/:handle/suspend', requireNetworkPlatformPermission('network:moderate'), async (c) => {
    const body = await parseJsonBody(c.req.raw, reasonSchema);
    return run(c, async (service) => {
      const post = await service.suspend((await postByHandle(service, c)).id, c.get('userId') as string, body.reasonCode);
      audit(c, 'network.post_suspended', post.id, { reasonCode: body.reasonCode });
      return ok(c, present(post));
    });
  });

  // ---- MEDIA-01A official direct publishing (permission network:publish_direct; author-only; screening PASS required; database-guarded) ----
  async function publishing<T>(c: Context<Env>, work: (service: NetworkOfficialPublishingService) => Promise<T>): Promise<T> {
    const handle = await open(c);
    try { return await work(new NetworkOfficialPublishingService(handle.db)); } finally { handle.release(); }
  }
  const TABS = ['drafts', 'published', 'pending', 'restricted', 'rejected', 'archived', 'withdrawn', 'all'] as const;

  routes.post('/preview', needs('network:author'), async (c) => {
    const body = await parseJsonBody(c.req.raw, contentSchema);
    c.header('Cache-Control', 'private, no-store');
    return publishing(c, async (service) => ok(c, await service.preview(c.get('userId') as string, body)));
  });

  routes.get('/publications', needs('network:author'), async (c) => {
    c.header('Cache-Control', 'private, no-store');
    const tab = new URL(c.req.url).searchParams.get('tab') ?? 'all';
    if (!(TABS as readonly string[]).includes(tab)) throw new AppError('Unknown list.', 400, 'INVALID_TAB');
    return publishing(c, async (service) => ok(c, { items: await service.list(c.get('userId') as string, tab as (typeof TABS)[number]) }));
  });

  routes.get('/publications/:handle', needs('network:author'), async (c) => {
    c.header('Cache-Control', 'private, no-store');
    const handle = handleOf(c);
    return publishing(c, async (service) => ok(c, await service.detail(c.get('userId') as string, handle)));
  });

  routes.post('/posts/:handle/publish', needs('network:publish_direct'), async (c) => {
    // Independent activation control (closed by default; deploying never opens it). Checked after authorization, so the answer reveals nothing to the unauthorized.
    if (!isOfficialDirectPublishingEnabled(c.env)) throw new AppError('Official direct publishing is not enabled. Submit the draft for review instead.', 403, 'OFFICIAL_DIRECT_PUBLISHING_DISABLED');
    const handle = handleOf(c);
    c.header('Cache-Control', 'private, no-store');
    return publishing(c, async (service) => {
      const result = await service.publishDirect(handle, c.get('userId') as string, c.get('platformRole'));
      const action = result.status === 'published' ? 'network.post_published_direct' : result.status === 'pending_review' ? 'network.post_submitted_for_review'
        : result.status === 'already_published' ? 'network.post_publish_repeated' : 'network.post_publish_declined';
      audit(c, action, handle, { outcome: result.outcome, revisionId: result.revisionId, ...('screening' in result ? { policyVersion: result.screening.policyVersion, findings: result.screening.findings.map((f) => f.code) } : {}) });
      return ok(c, result);
    });
  });

  routes.post('/posts/:handle/archive', needs('network:manage_official', 'network:moderate'), async (c) =>
    run(c, async (service) => {
      const post = await service.archive((await postByHandle(service, c)).id);
      audit(c, 'network.post_archived', post.id);
      return ok(c, present(post));
    }));

  routes.post('/posts/:handle/restore', needs('network:manage_official', 'network:moderate'), async (c) =>
    run(c, async (service) => {
      const post = await service.restore((await postByHandle(service, c)).id);
      audit(c, 'network.post_restored', post.id);
      return ok(c, present(post));
    }));

  for (const [path, action, method] of [
    ['lift', 'network.post_lifted', 'lift'], ['withdraw', 'network.post_withdrawn', 'withdraw'],
    ['pin', 'network.post_pinned', 'pin'], ['unpin', 'network.post_unpinned', 'unpin'],
  ] as const) {
    routes.post(`/posts/:handle/${path}`, path === 'lift' ? needs('network:moderate') : needs('network:manage_official', 'network:moderate'), async (c) =>
      run(c, async (service) => {
        const found = await postByHandle(service, c);
        const post = await service[method](found.id);
        audit(c, action, post.id);
        return ok(c, present(post));
      }));
  }

  routes.get('/drafts', requireNetworkPlatformPermission('network:moderate'), async (c) => {
    c.header('Cache-Control', 'private, no-store');
    const params = new URL(c.req.url).searchParams;
    const values = params.getAll('cursor');
    const parts = values[0]?.split('~');
    let cursor: NetworkDraftCursor | undefined;
    if (parts) {
      const [createdAt, handle] = parts;
      if (parts.length === 2 && createdAt && handle &&
          z.iso.datetime({ precision: 3 }).safeParse(createdAt).success && NETWORK_DRAFT_HANDLE.test(handle)) {
        cursor = { createdAt, handle };
      }
    }
    if ([...params.keys()].some((name) => name !== 'cursor') || values.length > 1 || (parts && !cursor)) {
      throw new AppError('Invalid draft pagination.', 400, 'INVALID_DRAFT_PAGINATION');
    }
    const { db, release } = await open(c);
    try {
      return ok(c, await listNetworkSavedDrafts(db, c.get('userId') as string, cursor));
    } finally {
      release();
    }
  });

  routes.get('/drafts/:handle', requireNetworkPlatformPermission('network:moderate'), async (c) => {
    c.header('Cache-Control', 'private, no-store');
    const handle = c.req.param('handle');
    if (!NETWORK_DRAFT_HANDLE.test(handle)) {
      throw new AppError('Not found.', 404, 'NETWORK_NOT_FOUND');
    }
    const { db, release } = await open(c);
    try {
      const draft = await getNetworkSavedDraft(db, c.get('userId') as string, handle);
      if (!draft) throw new AppError('Not found.', 404, 'NETWORK_NOT_FOUND');
      return ok(c, draft);
    } finally {
      release();
    }
  });

  // ---- MEDIA-01-RBAC-01 Official Media Access. `network:delegate_publisher` exists only for the verified platform owner and is never delegable. ----
  const scopeList = z.array(z.enum(DELEGABLE_SCOPES)).min(1).max(4);
  const expiresSchema = z.iso.datetime({ offset: true }).transform((v) => new Date(v)).nullish();
  const reasonOnly = z.object({ reasonCode: z.string().max(60).nullish() }).strict();
  const access = async <T>(c: Context<Env>, work: (service: NetworkPublishingAccessService) => Promise<T>): Promise<T> => {
    const handle = await open(c);
    try { return await work(new NetworkPublishingAccessService(handle.db)); } finally { handle.release(); }
  };
  const idOf = (c: Context<Env>) => {
    const parsed = z.uuid().safeParse(c.req.param('id'));
    if (!parsed.success) throw new AppError('Not found.', 404, 'DELEGATION_NOT_FOUND');
    return parsed.data;
  };
  const auditAccess = (c: Context<Env>, action: string, delegation: { id: string; grantee: { userId: string }; scopes: string[]; auditRef: string }, extra?: Record<string, unknown>) =>
    c.set('auditMetadata', { action, entityType: 'network_publishing_delegation', entityId: delegation.id,
      details: { affectedUserId: delegation.grantee.userId, scopes: delegation.scopes, auditRef: delegation.auditRef, outcome: 'success', ...extra } });

  routes.get('/access/me', async (c) => {
    c.header('Cache-Control', 'private, no-store');
    const authority = await resolveAuthority(c);
    return ok(c, { isOwner: authority.isOwner, permissions: [...authority.permissions].sort(), directPublishingEnabled: isOfficialDirectPublishingEnabled(c.env), mediaAttachmentsEnabled: officialMediaJobsEnabled(c.env) && authority.permissions.has('network:author'), mediaPreflightEnabled: c.env.NETWORK_OFFICIAL_MEDIA_PREFLIGHT_ENABLED === 'true' && authority.permissions.has('network:author'), ...(tidcsAvEnabled(c.env) && authority.permissions.has('network:author') ? {tidcsAvPreviewEnabled:true} : {}) });
  });
  routes.get('/access/delegations', needs('network:delegate_publisher'), async (c) => {
    c.header('Cache-Control', 'private, no-store');
    return access(c, async (service) => ok(c, { items: await service.list() }));
  });
  routes.post('/access/delegations', needs('network:delegate_publisher'), async (c) => {
    const body = await parseJsonBody(c.req.raw, z.object({ email: z.string().email().max(320), scopes: scopeList, expiresAt: expiresSchema }).strict());
    return access(c, async (service) => {
      const d = await service.grant(c.get('userId') as string, { email: body.email, scopes: body.scopes, expiresAt: body.expiresAt ?? null });
      auditAccess(c, 'network.publishing_delegation_granted', d, { expiresAt: d.expiresAt });
      return ok(c, d, 201);
    });
  });
  routes.patch('/access/delegations/:id', needs('network:delegate_publisher'), async (c) => {
    const id = idOf(c);
    const body = await parseJsonBody(c.req.raw, z.object({ scopes: scopeList.optional(), expiresAt: expiresSchema }).strict());
    return access(c, async (service) => {
      const d = await service.modify(id, c.get('userId') as string, { ...(body.scopes ? { scopes: body.scopes } : {}), ...(body.expiresAt !== undefined ? { expiresAt: body.expiresAt } : {}) });
      auditAccess(c, 'network.publishing_delegation_modified', d, { expiresAt: d.expiresAt });
      return ok(c, d);
    });
  });
  for (const [path, action] of [['suspend', 'network.publishing_delegation_suspended'], ['resume', 'network.publishing_delegation_resumed'], ['revoke', 'network.publishing_delegation_revoked']] as const) {
    routes.post(`/access/delegations/:id/${path}`, needs('network:delegate_publisher'), async (c) => {
      const id = idOf(c);
      const body = await parseJsonBody(c.req.raw, reasonOnly);
      return access(c, async (service) => {
        const owner = c.get('userId') as string;
        const d = path === 'suspend' ? await service.suspend(id, owner, body.reasonCode ?? null) : path === 'resume' ? await service.resume(id, owner) : await service.revoke(id, owner, body.reasonCode ?? null);
        auditAccess(c, action, d, { reasonCode: body.reasonCode ?? null });
        return ok(c, d);
      });
    });
  }
  routes.get('/access/activity', needs('network:view_publication_audit'), async (c) => {
    c.header('Cache-Control', 'private, no-store');
    return access(c, async (service) => ok(c, await service.activity()));
  });

  return routes;
}

export const platformNetworkModerationRoutes = createNetworkModerationRoutes();
