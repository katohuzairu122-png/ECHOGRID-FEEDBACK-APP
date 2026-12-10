import { and, eq, inArray } from 'drizzle-orm';
import type { Database } from '../db/client';
import { businessAgreementAcceptances, legalDocuments, legalDocumentVersions, type LegalLocale } from '../db/schema';
import { AppError } from '../lib/errors';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
type Db = Database | Tx;

/**
 * LEGAL-CENTER-01G: version-bound acceptance of the Business Services Agreement when a business is created.
 *
 * Kept separate on purpose: it is not the customer-level Terms acceptance (01D, `consent_grants`) and not B2B participation terms
 * (`b2b_terms_*`, their own authority). The mechanism is inert unless `BUSINESS_AGREEMENT_ENABLED` is exactly "true" AND a GLOBAL
 * `business-services-agreement` version is published; with the gate off or nothing published, business creation behaves exactly as before and
 * nothing is recorded. Nothing is ever recorded against a draft, an unpublished or an out-of-date text, and no wording is invented here.
 * Businesses created before this exists are not retroactively required to accept (re-acceptance is a later, Owner-decided step).
 */
const SLUG = 'business-services-agreement' as const;

export type BusinessAgreementVersion = {
  versionId: string; versionNo: number; locale: LegalLocale; title: string; effectiveDate: string | null; contentDigest: string;
};
export type BusinessAgreementRequirement = { active: boolean; agreement: BusinessAgreementVersion | null };
export type BusinessAgreementInput = { versionId: string };

export const isBusinessAgreementEnabled = (env: { BUSINESS_AGREEMENT_ENABLED?: string | undefined }): boolean => env.BUSINESS_AGREEMENT_ENABLED === 'true';

const required = () => new AppError('Accept the Business Services Agreement to create a business.', 422, 'BUSINESS_AGREEMENT_REQUIRED');
const stale = () => new AppError('The Business Services Agreement changed. Review the current version and try again.', 409, 'BUSINESS_AGREEMENT_STALE');

export class BusinessAgreementService {
  constructor(private readonly db: Db, private readonly options: { enabled: boolean }) {}

  private toVersion(v: typeof legalDocumentVersions.$inferSelect): BusinessAgreementVersion {
    return { versionId: v.id, versionNo: v.versionNo, locale: v.locale, title: v.title, effectiveDate: v.effectiveDate, contentDigest: v.contentDigest };
  }

  /** The published GLOBAL version in the requested language, else English (the governing text). */
  private async published(locale: LegalLocale): Promise<BusinessAgreementVersion | null> {
    const rows = await this.db.select({ v: legalDocumentVersions }).from(legalDocumentVersions)
      .innerJoin(legalDocuments, eq(legalDocuments.id, legalDocumentVersions.documentId))
      .where(and(eq(legalDocuments.slug, SLUG), eq(legalDocumentVersions.jurisdiction, 'GLOBAL'), eq(legalDocumentVersions.status, 'published'),
        inArray(legalDocumentVersions.locale, locale === 'en' ? ['en'] : [locale, 'en'])));
    const row = rows.find((r) => r.v.locale === locale) ?? rows.find((r) => r.v.locale === 'en');
    return row ? this.toVersion(row.v) : null;
  }

  private async byId(versionId: string, statuses: Array<'published' | 'superseded'>): Promise<BusinessAgreementVersion | null> {
    const [row] = await this.db.select({ v: legalDocumentVersions }).from(legalDocumentVersions)
      .innerJoin(legalDocuments, eq(legalDocuments.id, legalDocumentVersions.documentId))
      .where(and(eq(legalDocumentVersions.id, versionId), eq(legalDocuments.slug, SLUG), eq(legalDocumentVersions.jurisdiction, 'GLOBAL'),
        inArray(legalDocumentVersions.status, statuses)));
    return row ? this.toVersion(row.v) : null;
  }

  async requirement(locale: LegalLocale): Promise<BusinessAgreementRequirement> {
    if (!this.options.enabled) return { active: false, agreement: null };
    const agreement = await this.published(locale);
    return { active: agreement !== null, agreement };
  }

  /** Server-side enforcement before anything is written. `null` = the mechanism is inert. */
  async validate(input: BusinessAgreementInput | undefined, locale: LegalLocale): Promise<BusinessAgreementVersion | null> {
    const requirement = await this.requirement(locale);
    if (!requirement.active) return null;
    if (!input) throw required();
    const current = await this.byId(input.versionId, ['published']);
    if (!current) throw stale();
    return current;
  }

  /** Writes the record inside the caller's transaction (idempotent per business and version). */
  async recordInTx(tx: Db, args: { businessId: string; userId: string; versionId: string }, now: Date): Promise<void> {
    // The form can be open for minutes: the version the owner actually saw (published, or superseded since) is what is recorded.
    const version = await new BusinessAgreementService(tx, this.options).byId(args.versionId, ['published', 'superseded']);
    if (!version) throw stale();
    await tx.insert(businessAgreementAcceptances).values({
      businessId: args.businessId, acceptedByUserId: args.userId, legalDocumentVersionId: version.versionId, versionNo: version.versionNo,
      locale: version.locale, contentDigest: version.contentDigest, source: 'business_creation', acceptedAt: now,
    }).onConflictDoNothing();
  }
}
