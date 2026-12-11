import { and, eq, inArray } from 'drizzle-orm';
import type { Database } from '../db/client';
import { businessPostingAcknowledgements, legalDocuments, legalDocumentVersions, type LegalLocale } from '../db/schema';
import { AppError } from '../lib/errors';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
type Db = Database | Tx;

/**
 * COMMUNITY-SCREEN-01E / SCR-D8: version-bound acknowledgement of the published Community Standards. Same pattern as the Business Services Agreement
 * (01G) and equally separate from customer consent. Nothing here is enforced: the publication bundle's `termsAcknowledgementRequired` stays false until
 * the Owner approves the terms, counsel has reviewed them and a GLOBAL `community-standards` version is published. No wording is stored or invented here.
 */
const SLUG = 'community-standards' as const;

export type PostingTermsVersion = { versionId: string; versionNo: number; locale: LegalLocale; contentDigest: string };

const stale = () => new AppError('The Community Standards changed. Review the current version and try again.', 409, 'COMMUNITY_TERMS_STALE');

export class CommunityPostingTermsService {
  constructor(private readonly db: Db) {}

  private toVersion(v: typeof legalDocumentVersions.$inferSelect): PostingTermsVersion {
    return { versionId: v.id, versionNo: v.versionNo, locale: v.locale, contentDigest: v.contentDigest };
  }

  /** The published GLOBAL version in the requested language, else English. `null` when nothing is published (so nothing can be acknowledged). */
  async published(locale: LegalLocale = 'en'): Promise<PostingTermsVersion | null> {
    const rows = await this.db.select({ v: legalDocumentVersions }).from(legalDocumentVersions)
      .innerJoin(legalDocuments, eq(legalDocuments.id, legalDocumentVersions.documentId))
      .where(and(eq(legalDocuments.slug, SLUG), eq(legalDocumentVersions.jurisdiction, 'GLOBAL'), eq(legalDocumentVersions.status, 'published'),
        inArray(legalDocumentVersions.locale, locale === 'en' ? ['en'] : [locale, 'en'])));
    const row = rows.find((r) => r.v.locale === locale) ?? rows.find((r) => r.v.locale === 'en');
    return row ? this.toVersion(row.v) : null;
  }

  /** Validator: the version the owner saw must still be the published one (a superseded or draft version is refused). */
  async validate(versionId: string): Promise<PostingTermsVersion> {
    const [row] = await this.db.select({ v: legalDocumentVersions }).from(legalDocumentVersions)
      .innerJoin(legalDocuments, eq(legalDocuments.id, legalDocumentVersions.documentId))
      .where(and(eq(legalDocumentVersions.id, versionId), eq(legalDocuments.slug, SLUG), eq(legalDocumentVersions.jurisdiction, 'GLOBAL'), eq(legalDocumentVersions.status, 'published')));
    if (!row) throw stale();
    return this.toVersion(row.v);
  }

  /** Records the acknowledgement (idempotent per business and version). Returns whether a new row was written. */
  async acknowledge(args: { businessId: string; userId: string; versionId: string }): Promise<boolean> {
    const version = await this.validate(args.versionId);
    const inserted = await this.db.insert(businessPostingAcknowledgements).values({
      businessId: args.businessId, acknowledgedByUserId: args.userId, legalDocumentVersionId: version.versionId,
      versionNo: version.versionNo, locale: version.locale, contentDigest: version.contentDigest,
    }).onConflictDoNothing().returning({ id: businessPostingAcknowledgements.id });
    return inserted.length > 0;
  }

  /** `null` = unknown/nothing published (never treated as acknowledged). Language does not matter: any published language of the same document version counts. */
  async hasAcknowledgedCurrent(businessId: string): Promise<boolean | null> {
    const current = await this.published('en');
    if (!current) return null;
    const [doc] = await this.db.select({ d: legalDocumentVersions.documentId }).from(legalDocumentVersions).where(eq(legalDocumentVersions.id, current.versionId));
    if (!doc) return null;
    const [row] = await this.db.select({ id: businessPostingAcknowledgements.id }).from(businessPostingAcknowledgements)
      .innerJoin(legalDocumentVersions, eq(legalDocumentVersions.id, businessPostingAcknowledgements.legalDocumentVersionId))
      .where(and(eq(businessPostingAcknowledgements.businessId, businessId), eq(legalDocumentVersions.documentId, doc.d), eq(legalDocumentVersions.versionNo, current.versionNo)));
    return Boolean(row);
  }
}
