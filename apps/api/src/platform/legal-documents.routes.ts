import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { Bindings } from '../config/env';
import { createDb, type Database } from '../db/client';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { requirePlatformRole, type PlatformVariables } from '../middleware/require-platform-role';
import type { AuditVariables } from '../middleware/audit';
import { parseJsonBody } from '../lib/validate';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { LEGAL_DOCUMENT_SLUGS, LEGAL_LOCALES, LEGAL_TRANSLATION_STATUSES, type LegalDocumentSlug } from '../db/schema/legal-documents';
import { LegalDocumentService, LEGAL_JURISDICTION_PATTERN, LEGAL_MAX_BODY_CHARS } from '../legal/legal-document.service';
import { requireLegalPlatformPermission } from './legal-permissions';
import { PRELAUNCH_LEGAL_PREVIEW } from '../legal/prelaunch-legal-preview';

type Env = { Bindings: Bindings; Variables: AuthVariables & PlatformVariables & AuditVariables };

const slug = z.enum(LEGAL_DOCUMENT_SLUGS);
const locale = z.enum(LEGAL_LOCALES);
const draftBody = z.object({
  slug, locale, jurisdiction: z.string().regex(LEGAL_JURISDICTION_PATTERN).default('GLOBAL'),
  title: z.string().min(1).max(200), body: z.string().min(1).max(LEGAL_MAX_BODY_CHARS),
  governingLocale: locale.nullish(),
}).strict();
const editBody = z.object({ title: z.string().min(1).max(200).optional(), body: z.string().min(1).max(LEGAL_MAX_BODY_CHARS).optional(), governingLocale: locale.nullish() }).strict();
const idParam = z.string().uuid();

const present = (v: Awaited<ReturnType<LegalDocumentService['getVersion']>> & { slug?: string | null }) => ({
  ...v,
  submittedAt: v.submittedAt?.toISOString() ?? null, approvedAt: v.approvedAt?.toISOString() ?? null,
  publishedAt: v.publishedAt?.toISOString() ?? null, supersededAt: v.supersededAt?.toISOString() ?? null,
  createdAt: v.createdAt.toISOString(), updatedAt: v.updatedAt.toISOString(),
});

/**
 * LEGAL-CENTER-01A platform governance routes. Every path needs a platform `admin` (re-resolved from the database per
 * request) holding the matching code-owned legal authority. Drafts are only ever visible here, never on the public
 * routes. Nothing is published without a recorded approval by someone other than the author.
 */
export function createLegalDocumentRoutes(options: { open?: (c: Context<Env>) => Promise<{ db: Database; release: () => void }> } = {}) {
  const routes = new Hono<Env>();
  const open = options.open ?? (async (c: Context<Env>) => {
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    return { db, release: () => c.executionCtx.waitUntil(close()) };
  });
  routes.use('*', authenticate, requirePlatformRole(['admin']));

  async function run<T>(c: Context<Env>, work: (service: LegalDocumentService) => Promise<T>): Promise<T> {
    const handle = await open(c);
    try {
      return await work(new LegalDocumentService(handle.db));
    } finally {
      handle.release();
    }
  }
  const audit = (c: Context<Env>, action: string, entityId: string, details?: unknown) =>
    c.set('auditMetadata', { action, entityType: 'legal_document_version', entityId, ...(details !== undefined ? { details } : {}) });
  const actor = (c: Context<Env>) => c.get('userId') as string;
  const versionId = (c: Context<Env>) => {
    const parsed = idParam.safeParse(c.req.param('id'));
    if (!parsed.success) throw new AppError('Not found.', 404, 'LEGAL_NOT_FOUND');
    return parsed.data;
  };

  // Preview is a separate administrative resource, never an effective legal version.
  routes.get('/prelaunch-preview', requireLegalPlatformPermission('legal:author'), async (c) => {
    c.header('Cache-Control', 'private, no-store');
    return ok(c, { status: 'internal_preview', locale: 'en', version: 'master-03-preview-1',
      documents: LEGAL_DOCUMENT_SLUGS.map((slug) => ({ slug, ...PRELAUNCH_LEGAL_PREVIEW[slug] })) });
  });

  routes.get('/documents', requireLegalPlatformPermission('legal:author'), async (c) => ok(c, await run(c, (s) => s.registry())));
  routes.get('/documents/:slug/versions', requireLegalPlatformPermission('legal:author'), async (c) => {
    const parsed = slug.safeParse(c.req.param('slug'));
    if (!parsed.success) throw new AppError('Not found.', 404, 'LEGAL_NOT_FOUND');
    return ok(c, (await run(c, (s) => s.listVersions(parsed.data as LegalDocumentSlug))).map(present));
  });
  routes.get('/versions/:id', requireLegalPlatformPermission('legal:author'), async (c) => ok(c, present(await run(c, (s) => s.getVersionDetail(versionId(c))))));
  routes.get('/versions/:id/events', requireLegalPlatformPermission('legal:author'), async (c) => {
    const events = await run(c, (s) => s.events(versionId(c)));
    return ok(c, events.map((e) => ({ ...e, createdAt: e.createdAt.toISOString() })));
  });

  routes.post('/versions', requireLegalPlatformPermission('legal:author'), async (c) => {
    const input = await parseJsonBody(c.req.raw, draftBody);
    const row = await run(c, (s) => s.createDraft(actor(c), { ...input, governingLocale: input.governingLocale ?? null }));
    audit(c, 'legal.version.created', row.id, { slug: input.slug, locale: input.locale, jurisdiction: input.jurisdiction });
    return ok(c, present(row), 201);
  });
  routes.patch('/versions/:id', requireLegalPlatformPermission('legal:author'), async (c) => {
    const input = await parseJsonBody(c.req.raw, editBody);
    const row = await run(c, (s) => s.saveDraft(versionId(c), actor(c), { ...(input.title !== undefined ? { title: input.title } : {}), ...(input.body !== undefined ? { body: input.body } : {}), ...(input.governingLocale !== undefined ? { governingLocale: input.governingLocale } : {}) }));
    audit(c, 'legal.version.edited', row.id);
    return ok(c, present(row));
  });
  routes.post('/versions/:id/submit', requireLegalPlatformPermission('legal:author'), async (c) => {
    const row = await run(c, (s) => s.submit(versionId(c), actor(c)));
    audit(c, 'legal.version.submitted', row.id);
    return ok(c, present(row));
  });
  routes.post('/versions/:id/return', requireLegalPlatformPermission('legal:approve'), async (c) => {
    const { reason } = await parseJsonBody(c.req.raw, z.object({ reason: z.string().min(1).max(1000) }).strict());
    const row = await run(c, (s) => s.returnToDraft(versionId(c), actor(c), reason));
    audit(c, 'legal.version.returned', row.id);
    return ok(c, present(row));
  });
  routes.post('/versions/:id/approve', requireLegalPlatformPermission('legal:approve'), async (c) => {
    const { legalReviewReference } = await parseJsonBody(c.req.raw, z.object({ legalReviewReference: z.string().max(200).nullish() }).strict());
    const row = await run(c, (s) => s.approve(versionId(c), actor(c), legalReviewReference));
    audit(c, 'legal.version.approved', row.id);
    return ok(c, present(row));
  });
  routes.post('/versions/:id/translation-status', requireLegalPlatformPermission('legal:approve'), async (c) => {
    const { status } = await parseJsonBody(c.req.raw, z.object({ status: z.enum(LEGAL_TRANSLATION_STATUSES) }).strict());
    const row = await run(c, (s) => s.setTranslationStatus(versionId(c), actor(c), status));
    audit(c, 'legal.version.translation_status', row.id, { status });
    return ok(c, present(row));
  });
  routes.post('/versions/:id/publish', requireLegalPlatformPermission('legal:publish'), async (c) => {
    const { effectiveDate } = await parseJsonBody(c.req.raw, z.object({ effectiveDate: z.string() }).strict());
    const row = await run(c, (s) => s.publish(versionId(c), actor(c), effectiveDate));
    audit(c, 'legal.version.published', row.id, { effectiveDate });
    return ok(c, present(row));
  });
  return routes;
}

export const platformLegalDocumentRoutes = createLegalDocumentRoutes();
