import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import {
  legalDocuments, legalDocumentVersions, legalDocumentEvents, LEGAL_DOCUMENT_SLUGS, LEGAL_LOCALES, LEGAL_TRANSLATION_STATUSES,
  type LegalDocumentSlug, type LegalEvent, type LegalLocale, type LegalTranslationStatus, type LegalDocumentVersionRow,
} from '../db/schema/legal-documents';
import { AppError } from '../lib/errors';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

export const LEGAL_JURISDICTION_PATTERN = /^(GLOBAL|[A-Z]{2}(-[A-Z0-9]{1,3})?)$/;
export const LEGAL_MAX_BODY_CHARS = 400_000;

export type LegalDraftInput = {
  slug: LegalDocumentSlug; locale: LegalLocale; jurisdiction: string; title: string; body: string;
  governingLocale?: LegalLocale | null; translationStatus?: LegalTranslationStatus;
};

const notFound = () => new AppError('Not found.', 404, 'LEGAL_NOT_FOUND');
const conflict = (message: string) => new AppError(message, 409, 'LEGAL_STATE_CONFLICT');
const separation = (message: string) => new AppError(message, 403, 'LEGAL_SEPARATION_OF_DUTIES');

export async function computeLegalDigest(title: string, body: string, locale: string, jurisdiction: string): Promise<string> {
  const canonical = `${title}\n${body}\n${locale}\n${jurisdiction}`.normalize('NFC');
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function validate(input: Pick<LegalDraftInput, 'title' | 'body' | 'jurisdiction' | 'locale'>) {
  const title = input.title.trim();
  if (title.length < 1 || title.length > 200) throw new AppError('Title must be 1-200 characters.', 422, 'LEGAL_CONTENT_INVALID');
  if (input.body.trim().length < 1 || input.body.length > LEGAL_MAX_BODY_CHARS) {
    throw new AppError(`Body must be 1-${LEGAL_MAX_BODY_CHARS} characters.`, 422, 'LEGAL_CONTENT_INVALID');
  }
  if (!LEGAL_JURISDICTION_PATTERN.test(input.jurisdiction)) throw new AppError('Invalid jurisdiction.', 422, 'LEGAL_CONTENT_INVALID');
  if (!(LEGAL_LOCALES as readonly string[]).includes(input.locale)) throw new AppError('Invalid locale.', 422, 'LEGAL_CONTENT_INVALID');
  return { title };
}

/** Public projection of a PUBLISHED or SUPERSEDED version: never exposes admin identities. */
export function presentPublicVersion(v: LegalDocumentVersionRow, slug: string, includeBody: boolean) {
  return {
    slug, versionId: v.id, versionNo: v.versionNo, locale: v.locale, jurisdiction: v.jurisdiction, status: v.status,
    title: v.title, contentDigest: v.contentDigest, effectiveDate: v.effectiveDate,
    publishedAt: v.publishedAt?.toISOString() ?? null, supersededAt: v.supersededAt?.toISOString() ?? null,
    translationStatus: v.translationStatus, governingLocale: v.governingLocale,
    ...(includeBody ? { body: v.body } : {}),
  };
}

/**
 * LEGAL-CENTER-01A lifecycle: draft -> in_review -> approved -> published -> superseded. Every mutation is one
 * transaction with a row lock and an audit event; the same rules are enforced again by database triggers
 * (migration 0155). A draft, in-review or approved version is never returned by the public readers.
 */
export class LegalDocumentService {
  constructor(private readonly db: Database) {}

  async createDraft(authorId: string, input: LegalDraftInput) {
    const { title } = validate(input);
    const digest = await computeLegalDigest(title, input.body, input.locale, input.jurisdiction);
    return this.db.transaction(async (tx) => {
      const doc = await this.documentBySlug(tx, input.slug);
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`legal:${doc.id}:${input.locale}:${input.jurisdiction}`}))`);
      const [open] = await tx.select({ id: legalDocumentVersions.id }).from(legalDocumentVersions).where(and(
        eq(legalDocumentVersions.documentId, doc.id), eq(legalDocumentVersions.locale, input.locale),
        eq(legalDocumentVersions.jurisdiction, input.jurisdiction),
        inArray(legalDocumentVersions.status, ['draft', 'in_review', 'approved']),
      ));
      if (open) throw conflict('An unpublished version already exists for this document, language and jurisdiction.');
      const [{ next }] = await tx.select({ next: sql<number>`COALESCE(MAX(${legalDocumentVersions.versionNo}), 0) + 1` }).from(legalDocumentVersions).where(and(
        eq(legalDocumentVersions.documentId, doc.id), eq(legalDocumentVersions.locale, input.locale),
        eq(legalDocumentVersions.jurisdiction, input.jurisdiction),
      )) as [{ next: number }];
      const [row] = await tx.insert(legalDocumentVersions).values({
        documentId: doc.id, locale: input.locale, jurisdiction: input.jurisdiction, versionNo: Number(next), title,
        body: input.body, contentDigest: digest, authorUserId: authorId, governingLocale: input.governingLocale ?? null,
        translationStatus: input.translationStatus ?? (input.locale === 'en' ? 'not_applicable' : 'draft'),
      }).returning();
      await this.record(tx, row!.id, 'created', authorId);
      return row!;
    });
  }

  async saveDraft(versionId: string, actorId: string, patch: { title?: string; body?: string; governingLocale?: LegalLocale | null }) {
    return this.db.transaction(async (tx) => {
      const v = await this.lock(tx, versionId);
      if (v.status !== 'draft') throw conflict('Only a draft can be edited.');
      if (v.authorUserId !== actorId) throw separation('Only the author can edit a draft.');
      const title = patch.title ?? v.title;
      const body = patch.body ?? v.body;
      const { title: cleanTitle } = validate({ title, body, jurisdiction: v.jurisdiction, locale: v.locale });
      const digest = await computeLegalDigest(cleanTitle, body, v.locale, v.jurisdiction);
      const [row] = await tx.update(legalDocumentVersions).set({
        title: cleanTitle, body, contentDigest: digest, updatedAt: new Date(),
        ...(patch.governingLocale !== undefined ? { governingLocale: patch.governingLocale } : {}),
      }).where(eq(legalDocumentVersions.id, versionId)).returning();
      await this.record(tx, versionId, 'edited', actorId, { contentDigest: digest });
      return row!;
    });
  }

  async submit(versionId: string, actorId: string) {
    return this.transition(versionId, actorId, 'draft', 'in_review', 'submitted', (v) => {
      if (v.authorUserId !== actorId) throw separation('Only the author can submit a draft.');
      return { submittedAt: new Date() };
    });
  }

  async returnToDraft(versionId: string, actorId: string, reason: string) {
    const clean = reason.trim();
    if (clean.length < 1 || clean.length > 1000) throw new AppError('A reason of 1-1000 characters is required.', 422, 'LEGAL_CONTENT_INVALID');
    return this.transition(versionId, actorId, 'in_review', 'draft', 'returned', (v) => {
      if (v.authorUserId === actorId) throw separation('The author cannot return their own draft.');
      return { submittedAt: null };
    }, { reason: clean });
  }

  /** Records the approval of the exact submitted text. `legalReviewReference` is an optional note; no signature is implied. */
  async approve(versionId: string, actorId: string, legalReviewReference?: string | null) {
    const ref = legalReviewReference?.trim() || null;
    if (ref && ref.length > 200) throw new AppError('Reference too long.', 422, 'LEGAL_CONTENT_INVALID');
    return this.transition(versionId, actorId, 'in_review', 'approved', 'approved', (v) => {
      if (v.authorUserId === actorId) throw separation('The author cannot approve their own version.');
      return { approvedAt: new Date(), approvedBy: actorId, legalReviewReference: ref };
    }, { legalReviewReference: ref });
  }

  async setTranslationStatus(versionId: string, actorId: string, status: LegalTranslationStatus) {
    if (!(LEGAL_TRANSLATION_STATUSES as readonly string[]).includes(status)) throw new AppError('Invalid status.', 422, 'LEGAL_CONTENT_INVALID');
    return this.db.transaction(async (tx) => {
      const v = await this.lock(tx, versionId);
      if (!['draft', 'in_review', 'approved'].includes(v.status)) throw conflict('Translation status is fixed once published.');
      if (v.locale === 'en' && status !== 'not_applicable') throw conflict('The English source has no translation status.');
      if (status === 'approved' && v.authorUserId === actorId) throw separation('The author cannot approve their own translation.');
      const [row] = await tx.update(legalDocumentVersions).set({ translationStatus: status, updatedAt: new Date() })
        .where(eq(legalDocumentVersions.id, versionId)).returning();
      await this.record(tx, versionId, 'translation_status_changed', actorId, { from: v.translationStatus, to: status });
      return row!;
    });
  }

  /** Publishes an approved version and supersedes the one it replaces, atomically. Never invents an effective date. */
  async publish(versionId: string, actorId: string, effectiveDate: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate) || Number.isNaN(Date.parse(effectiveDate))) {
      throw new AppError('A valid effective date (YYYY-MM-DD) is required.', 422, 'LEGAL_CONTENT_INVALID');
    }
    return this.db.transaction(async (tx) => {
      const v = await this.lock(tx, versionId);
      if (v.status !== 'approved') throw conflict('Only an approved version can be published.');
      // Internal preview documents must never be promoted through the public publication endpoint.
      if (v.body.includes('PROVISIONAL INTERNAL TEST DOCUMENT')) throw conflict('Internal preview text cannot be publicly published. Replace it with final release text.');
      if (v.authorUserId === actorId) throw separation('The author cannot publish their own version.');
      if (v.locale !== 'en' && v.translationStatus !== 'approved') throw conflict('A translation needs its own approval before publication.');
      const now = new Date();
      const [previous] = await tx.select().from(legalDocumentVersions).where(and(
        eq(legalDocumentVersions.documentId, v.documentId), eq(legalDocumentVersions.locale, v.locale),
        eq(legalDocumentVersions.jurisdiction, v.jurisdiction), eq(legalDocumentVersions.status, 'published'),
      )).for('update');
      if (previous) {
        await tx.update(legalDocumentVersions).set({ status: 'superseded', supersededAt: now, supersededByVersionId: v.id, updatedAt: now })
          .where(eq(legalDocumentVersions.id, previous.id));
        await this.record(tx, previous.id, 'superseded', actorId, { supersededBy: v.id });
      }
      const [row] = await tx.update(legalDocumentVersions).set({
        status: 'published', publishedAt: now, publishedBy: actorId, effectiveDate, updatedAt: now,
      }).where(eq(legalDocumentVersions.id, versionId)).returning();
      await this.record(tx, versionId, 'published', actorId, { effectiveDate, supersedes: previous?.id ?? null });
      return row!;
    });
  }

  // ---- admin reads ----
  async listVersions(slug: LegalDocumentSlug) {
    const doc = await this.documentBySlug(this.db, slug);
    return this.db.select().from(legalDocumentVersions).where(eq(legalDocumentVersions.documentId, doc.id))
      .orderBy(asc(legalDocumentVersions.locale), asc(legalDocumentVersions.jurisdiction), desc(legalDocumentVersions.versionNo));
  }

  /**
   * LEGAL-CENTER-01C registry: every version of every fixed document WITHOUT its body (the console loads the text per
   * version). Admin-only; drafts appear here and never on the public readers.
   */
  async registry() {
    const rows = await this.db.select({
      slug: legalDocuments.slug, id: legalDocumentVersions.id, locale: legalDocumentVersions.locale,
      jurisdiction: legalDocumentVersions.jurisdiction, versionNo: legalDocumentVersions.versionNo,
      status: legalDocumentVersions.status, translationStatus: legalDocumentVersions.translationStatus,
      title: legalDocumentVersions.title, authorUserId: legalDocumentVersions.authorUserId,
      effectiveDate: legalDocumentVersions.effectiveDate, updatedAt: legalDocumentVersions.updatedAt,
    }).from(legalDocuments).leftJoin(legalDocumentVersions, eq(legalDocumentVersions.documentId, legalDocuments.id))
      .orderBy(asc(legalDocumentVersions.locale), asc(legalDocumentVersions.jurisdiction), desc(legalDocumentVersions.versionNo));
    return LEGAL_DOCUMENT_SLUGS.map((slug) => ({
      slug,
      versions: rows.filter((r) => r.slug === slug && r.id !== null).map((r) => ({
        id: r.id!, locale: r.locale!, jurisdiction: r.jurisdiction!, versionNo: r.versionNo!, status: r.status!,
        translationStatus: r.translationStatus!, title: r.title!, authorUserId: r.authorUserId!,
        effectiveDate: r.effectiveDate, updatedAt: r.updatedAt!.toISOString(),
      })),
    }));
  }

  async getVersion(versionId: string) {
    const [v] = await this.db.select().from(legalDocumentVersions).where(eq(legalDocumentVersions.id, versionId));
    if (!v) throw notFound();
    return v;
  }

  /** The version plus its fixed document slug, for the admin console (which has only the version id). */
  async getVersionDetail(versionId: string) {
    const v = await this.getVersion(versionId);
    const [doc] = await this.db.select({ slug: legalDocuments.slug }).from(legalDocuments).where(eq(legalDocuments.id, v.documentId));
    return { ...v, slug: doc?.slug ?? null };
  }

  async events(versionId: string) {
    await this.getVersion(versionId);
    return this.db.select().from(legalDocumentEvents).where(eq(legalDocumentEvents.versionId, versionId)).orderBy(asc(legalDocumentEvents.createdAt));
  }

  // ---- public reads (published and superseded only; drafts never appear) ----
  async listPublicDocuments() {
    const rows = await this.db.select({
      slug: legalDocuments.slug, locale: legalDocumentVersions.locale, jurisdiction: legalDocumentVersions.jurisdiction,
      versionNo: legalDocumentVersions.versionNo, effectiveDate: legalDocumentVersions.effectiveDate, publishedAt: legalDocumentVersions.publishedAt,
      translationStatus: legalDocumentVersions.translationStatus,
    }).from(legalDocuments).leftJoin(legalDocumentVersions, and(
      eq(legalDocumentVersions.documentId, legalDocuments.id), eq(legalDocumentVersions.status, 'published'),
    ));
    return LEGAL_DOCUMENT_SLUGS.map((slug) => ({
      slug,
      published: rows.filter((r) => r.slug === slug && r.locale !== null).map((r) => ({
        locale: r.locale, jurisdiction: r.jurisdiction, versionNo: r.versionNo, effectiveDate: r.effectiveDate, publishedAt: r.publishedAt?.toISOString() ?? null,
        translationStatus: r.translationStatus,
      })),
    }));
  }

  /** The currently published version for a locale and jurisdiction, or null (the caller shows an accurate "unavailable" state). */
  async getPublished(slug: LegalDocumentSlug, locale: LegalLocale, jurisdiction = 'GLOBAL') {
    const doc = await this.documentBySlug(this.db, slug);
    const [v] = await this.db.select().from(legalDocumentVersions).where(and(
      eq(legalDocumentVersions.documentId, doc.id), eq(legalDocumentVersions.locale, locale),
      eq(legalDocumentVersions.jurisdiction, jurisdiction), eq(legalDocumentVersions.status, 'published'),
    ));
    return v ? presentPublicVersion(v, slug, true) : null;
  }

  async publicHistory(slug: LegalDocumentSlug) {
    const doc = await this.documentBySlug(this.db, slug);
    const rows = await this.db.select().from(legalDocumentVersions).where(and(
      eq(legalDocumentVersions.documentId, doc.id), inArray(legalDocumentVersions.status, ['published', 'superseded']),
    )).orderBy(desc(legalDocumentVersions.publishedAt));
    return rows.map((v) => presentPublicVersion(v, slug, false));
  }

  async getPublicVersion(slug: LegalDocumentSlug, versionId: string) {
    const doc = await this.documentBySlug(this.db, slug);
    const [v] = await this.db.select().from(legalDocumentVersions).where(and(
      eq(legalDocumentVersions.id, versionId), eq(legalDocumentVersions.documentId, doc.id),
      inArray(legalDocumentVersions.status, ['published', 'superseded']),
    ));
    if (!v) throw notFound();
    return presentPublicVersion(v, slug, true);
  }

  // ---- internals ----
  private async documentBySlug(db: Database | Tx, slug: string) {
    const [doc] = await db.select().from(legalDocuments).where(eq(legalDocuments.slug, slug as LegalDocumentSlug));
    if (!doc) throw notFound();
    return doc;
  }

  private async lock(tx: Tx, versionId: string) {
    const [v] = await tx.select().from(legalDocumentVersions).where(eq(legalDocumentVersions.id, versionId)).for('update');
    if (!v) throw notFound();
    return v;
  }

  private async record(tx: Tx, versionId: string, event: LegalEvent, actorId: string, details?: unknown) {
    await tx.insert(legalDocumentEvents).values({ versionId, event, actorUserId: actorId, details: details ?? null });
  }

  private async transition(
    versionId: string, actorId: string, from: LegalDocumentVersionRow['status'], to: LegalDocumentVersionRow['status'],
    event: LegalEvent, guard: (v: LegalDocumentVersionRow) => Partial<typeof legalDocumentVersions.$inferInsert>, details?: unknown,
  ) {
    return this.db.transaction(async (tx) => {
      const v = await this.lock(tx, versionId);
      if (v.status !== from) throw conflict(`Expected status ${from}, found ${v.status}.`);
      const set = guard(v);
      const [row] = await tx.update(legalDocumentVersions).set({ ...set, status: to, updatedAt: new Date() })
        .where(eq(legalDocumentVersions.id, versionId)).returning();
      await this.record(tx, versionId, event, actorId, details);
      return row!;
    });
  }
}
