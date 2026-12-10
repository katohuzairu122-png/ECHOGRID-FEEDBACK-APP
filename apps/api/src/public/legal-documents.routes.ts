import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { Bindings } from '../config/env';
import { createDb } from '../db/client';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { rateLimit } from '../middleware/rate-limit';
import { LEGAL_DOCUMENT_SLUGS, LEGAL_LOCALES } from '../db/schema/legal-documents';
import { LegalDocumentService, LEGAL_JURISDICTION_PATTERN } from '../legal/legal-document.service';
import { CommunityTermsBridgeService } from '../legal/community-terms-bridge.service';
import { BusinessAgreementService, isBusinessAgreementEnabled } from '../legal/business-agreement.service';
import { B2bTermsBridgeService } from '../legal/b2b-terms-bridge.service';
import { LegalAcceptanceService, isLegalAcceptanceEnabled } from '../legal/legal-acceptance.service';

/**
 * LEGAL-CENTER-01A public Legal Center reads. Anonymous and read-only. Only PUBLISHED versions (and SUPERSEDED ones
 * in the history) are ever returned; a draft, an in-review or an approved-but-unpublished version is indistinguishable
 * from "no such version" here. Admin identities are never exposed. With nothing published the answer is an accurate
 * "not published" (published: null), never a placeholder text.
 */
export const publicLegalDocumentRoutes = new Hono<{ Bindings: Bindings }>();
publicLegalDocumentRoutes.use('*', rateLimit('PUBLIC_RATE_LIMITER'));

const slugSchema = z.enum(LEGAL_DOCUMENT_SLUGS);
const localeSchema = z.enum(LEGAL_LOCALES);

async function withService<T>(c: Context<{ Bindings: Bindings }>, work: (s: LegalDocumentService) => Promise<T>) {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    return await work(new LegalDocumentService(db));
  } finally {
    c.executionCtx.waitUntil(close());
  }
}
const notFound = () => new AppError('Not found.', 404, 'LEGAL_NOT_FOUND');

publicLegalDocumentRoutes.get('/', async (c) => {
  c.header('Cache-Control', 'public, max-age=60');
  return ok(c, await withService(c, (s) => s.listPublicDocuments()));
});

/**
 * LEGAL-CENTER-01D: what a registration form must present. `active: false` (the gate is off, or Terms/Privacy are not both
 * published) means the form stays exactly as it is today. Registered before `/:slug`, which would otherwise swallow it.
 */
publicLegalDocumentRoutes.get('/acceptance-requirements', async (c) => {
  const locale = localeSchema.safeParse(c.req.query('locale') ?? 'en');
  if (!locale.success) throw new AppError('Invalid locale.', 422, 'LEGAL_CONTENT_INVALID');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    c.header('Cache-Control', 'no-store');
    return ok(c, await new LegalAcceptanceService(db, { enabled: isLegalAcceptanceEnabled(c.env) }).requirements(locale.data));
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

/**
 * LEGAL-CENTER-01F: whether Community joining is open and how its terms relate to the Legal Center. Read-only and public (it carries no hash,
 * publication id or approval reference). Registered before `/:slug`.
 */
publicLegalDocumentRoutes.get('/community-terms-status', async (c) => {
  const locale = localeSchema.safeParse(c.req.query('locale') ?? 'en');
  if (!locale.success) throw new AppError('Invalid locale.', 422, 'LEGAL_CONTENT_INVALID');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    c.header('Cache-Control', 'no-store');
    return ok(c, await new CommunityTermsBridgeService(db).status(locale.data));
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

/**
 * LEGAL-CENTER-01G: what business creation must present for the Business Services Agreement. `active: false` (gate off, or nothing published)
 * means the form stays exactly as it is today.
 */
publicLegalDocumentRoutes.get('/business-agreement-requirement', async (c) => {
  const locale = localeSchema.safeParse(c.req.query('locale') ?? 'en');
  if (!locale.success) throw new AppError('Invalid locale.', 422, 'LEGAL_CONTENT_INVALID');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    c.header('Cache-Control', 'no-store');
    return ok(c, await new BusinessAgreementService(db, { enabled: isBusinessAgreementEnabled(c.env) }).requirement(locale.data));
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

/** LEGAL-CENTER-01G: whether B2B participation terms are open for acceptance and how they relate to the Legal Center. Read-only, no digest or id. */
publicLegalDocumentRoutes.get('/b2b-terms-status', async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    c.header('Cache-Control', 'no-store');
    return ok(c, await new B2bTermsBridgeService(db).status());
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

publicLegalDocumentRoutes.get('/:slug', async (c) => {
  const slug = slugSchema.safeParse(c.req.param('slug'));
  if (!slug.success) throw notFound();
  const locale = localeSchema.safeParse(c.req.query('locale') ?? 'en');
  const jurisdiction = c.req.query('jurisdiction') ?? 'GLOBAL';
  if (!locale.success || !LEGAL_JURISDICTION_PATTERN.test(jurisdiction)) throw new AppError('Invalid locale or jurisdiction.', 422, 'LEGAL_CONTENT_INVALID');
  c.header('Cache-Control', 'public, max-age=60');
  return ok(c, { slug: slug.data, published: await withService(c, (s) => s.getPublished(slug.data, locale.data, jurisdiction)) });
});

publicLegalDocumentRoutes.get('/:slug/history', async (c) => {
  const slug = slugSchema.safeParse(c.req.param('slug'));
  if (!slug.success) throw notFound();
  c.header('Cache-Control', 'public, max-age=60');
  return ok(c, await withService(c, (s) => s.publicHistory(slug.data)));
});

publicLegalDocumentRoutes.get('/:slug/versions/:id', async (c) => {
  const slug = slugSchema.safeParse(c.req.param('slug'));
  const id = z.string().uuid().safeParse(c.req.param('id'));
  if (!slug.success || !id.success) throw notFound();
  c.header('Cache-Control', 'public, max-age=300');
  return ok(c, await withService(c, (s) => s.getPublicVersion(slug.data, id.data)));
});
