import { and, desc, eq, inArray } from 'drizzle-orm';
import type { Database } from '../db/client';
import { consentGrants, legalDocuments, legalDocumentVersions, type LegalDocumentSlug, type LegalLocale } from '../db/schema';
import { AppError } from '../lib/errors';

type NewConsentGrant = typeof consentGrants.$inferInsert;
type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
type Db = Database | Tx;

/**
 * LEGAL-CENTER-01D: version-bound acceptance of the platform Terms and presentation of the Privacy Policy.
 *
 * Records live in the EXISTING consent ledger (`consent_grants`); there is no second ledger. Each record points at the exact
 * published legal_document_versions row (resource_type/resource_id), so a later edit or supersession can never change what a
 * customer accepted. The whole mechanism is inert unless `LEGAL_ACCEPTANCE_ENABLED` is exactly "true" AND both documents have a
 * published version: with the gate off, or with nothing published, registration behaves exactly as before and nothing is recorded.
 * No text is invented here and nothing is ever recorded against a draft.
 */
export const LEGAL_ACCEPTANCE_RESOURCE_TYPE = 'legal_document_version';
const TERMS: LegalDocumentSlug = 'terms-of-service';
const PRIVACY: LegalDocumentSlug = 'privacy-policy';

export type LegalAcceptanceInput = { termsVersionId: string; privacyVersionId: string; marketing: boolean };
export type LegalAcceptanceSource = 'registration' | 're_acceptance';

export const isLegalAcceptanceEnabled = (env: { LEGAL_ACCEPTANCE_ENABLED?: string | undefined }): boolean => env.LEGAL_ACCEPTANCE_ENABLED === 'true';

export type AcceptanceVersion = {
  slug: LegalDocumentSlug; versionId: string; versionNo: number; locale: LegalLocale; jurisdiction: string;
  title: string; effectiveDate: string | null; contentDigest: string;
};
export type AcceptanceRequirements = { active: boolean; terms: AcceptanceVersion | null; privacy: AcceptanceVersion | null };

const required = () => new AppError('Accept the Terms of Service and review the Privacy Policy to continue.', 422, 'LEGAL_ACCEPTANCE_REQUIRED');
const stale = () => new AppError('The legal documents changed. Review the current versions and try again.', 409, 'LEGAL_VERSION_STALE');

export class LegalAcceptanceService {
  constructor(private readonly db: Db, private readonly options: { enabled: boolean }) {}

  /** The currently published GLOBAL version of one document: the requested locale first, English (the governing text) otherwise. */
  private async published(slug: LegalDocumentSlug, locale: LegalLocale): Promise<AcceptanceVersion | null> {
    const rows = await this.db.select({ v: legalDocumentVersions }).from(legalDocumentVersions)
      .innerJoin(legalDocuments, eq(legalDocuments.id, legalDocumentVersions.documentId))
      .where(and(eq(legalDocuments.slug, slug), eq(legalDocumentVersions.jurisdiction, 'GLOBAL'),
        eq(legalDocumentVersions.status, 'published'), inArray(legalDocumentVersions.locale, locale === 'en' ? ['en'] : [locale, 'en'])));
    const row = rows.find((r) => r.v.locale === locale) ?? rows.find((r) => r.v.locale === 'en');
    if (!row) return null;
    const v = row.v;
    return { slug, versionId: v.id, versionNo: v.versionNo, locale: v.locale, jurisdiction: v.jurisdiction, title: v.title, effectiveDate: v.effectiveDate, contentDigest: v.contentDigest };
  }

  /** What a registration form must present. `active` is false (and the form stays as it is today) unless the gate is on and both texts are published. */
  async requirements(locale: LegalLocale): Promise<AcceptanceRequirements> {
    if (!this.options.enabled) return { active: false, terms: null, privacy: null };
    const [terms, privacy] = await Promise.all([this.published(TERMS, locale), this.published(PRIVACY, locale)]);
    return { active: terms !== null && privacy !== null, terms, privacy };
  }

  /** One GLOBAL version of a document by id, restricted to the given statuses. */
  private async versionById(slug: LegalDocumentSlug, versionId: string, statuses: Array<'published' | 'superseded'>): Promise<AcceptanceVersion | null> {
    const [row] = await this.db.select({ v: legalDocumentVersions }).from(legalDocumentVersions)
      .innerJoin(legalDocuments, eq(legalDocuments.id, legalDocumentVersions.documentId))
      .where(and(eq(legalDocumentVersions.id, versionId), eq(legalDocuments.slug, slug),
        eq(legalDocumentVersions.jurisdiction, 'GLOBAL'), inArray(legalDocumentVersions.status, statuses)));
    if (!row) return null;
    const v = row.v;
    return { slug, versionId: v.id, versionNo: v.versionNo, locale: v.locale, jurisdiction: v.jurisdiction, title: v.title, effectiveDate: v.effectiveDate, contentDigest: v.contentDigest };
  }

  /**
   * Server-side enforcement. Returns `null` when the mechanism is inert (nothing to record, nothing to require). Otherwise the
   * submission must name the CURRENT published Terms and Privacy versions; anything else is refused so no record can ever bind
   * to a draft, an unpublished or an out-of-date text.
   */
  async validate(input: LegalAcceptanceInput | undefined, locale: LegalLocale): Promise<LegalAcceptanceInput | null> {
    const requirements = await this.requirements(locale);
    if (!requirements.active) return null;
    if (!input) throw required();
    const [terms, privacy] = await Promise.all([
      this.versionById(TERMS, input.termsVersionId, ['published']), this.versionById(PRIVACY, input.privacyVersionId, ['published']),
    ]);
    if (!terms || !privacy) throw stale();
    return input;
  }

  /** Writes the records inside the caller's transaction. Idempotent per customer, purpose and version. */
  async recordInTx(tx: Db, customerId: string, input: LegalAcceptanceInput, source: LegalAcceptanceSource, now: Date): Promise<void> {
    // A registration can complete minutes after the form was shown: the version the customer actually saw (published, or
    // superseded since) is what is recorded. A missing or never-published id aborts the caller's transaction.
    const [terms, privacy] = await Promise.all([
      new LegalAcceptanceService(tx, this.options).versionById(TERMS, input.termsVersionId, ['published', 'superseded']),
      new LegalAcceptanceService(tx, this.options).versionById(PRIVACY, input.privacyVersionId, ['published', 'superseded']),
    ]);
    if (!terms || !privacy) throw stale();
    const accepted = { terms, privacy, marketing: input.marketing };
    const versionRow = (purpose: 'terms_acceptance' | 'privacy_notice_presented', v: AcceptanceVersion): NewConsentGrant => ({
      customerId, purpose, status: 'active', grantedAt: now, createdAt: now,
      resourceType: LEGAL_ACCEPTANCE_RESOURCE_TYPE, resourceId: v.versionId,
      consentVersion: `v${v.versionNo}`, scope: `${v.slug}:${v.locale}:${v.jurisdiction}`,
      idempotencyKey: `legal:${customerId}:${purpose}:${v.versionId}`,
      metadata: { slug: v.slug, locale: v.locale, jurisdiction: v.jurisdiction, versionNo: v.versionNo, contentDigest: v.contentDigest, source },
    });
    const rows: NewConsentGrant[] = [versionRow('terms_acceptance', accepted.terms), versionRow('privacy_notice_presented', accepted.privacy)];
    // Optional marketing is its own record, never bundled with the Terms, and only when the customer actively chose it.
    if (accepted.marketing) {
      rows.push({
        customerId, purpose: 'platform_marketing', status: 'active', grantedAt: now, createdAt: now,
        consentVersion: 'v1', scope: 'platform', idempotencyKey: `legal:${customerId}:platform_marketing:${source}:${now.getTime()}`,
        metadata: { source, optional: true },
      });
    }
    await tx.insert(consentGrants).values(rows).onConflictDoNothing();
  }

  /** For a signed-in customer: which current texts still need acceptance (first time, or a newly published version). */
  async statusFor(customerId: string, locale: LegalLocale): Promise<{
    active: boolean; required: boolean;
    items: Array<{ purpose: 'terms_acceptance' | 'privacy_notice_presented'; version: AcceptanceVersion; accepted: boolean; reason: 'current' | 'first' | 'new_version' }>;
  }> {
    const requirements = await this.requirements(locale);
    if (!requirements.active || !requirements.terms || !requirements.privacy) return { active: false, required: false, items: [] };
    const items = [] as Array<{ purpose: 'terms_acceptance' | 'privacy_notice_presented'; version: AcceptanceVersion; accepted: boolean; reason: 'current' | 'first' | 'new_version' }>;
    for (const [purpose, version] of [['terms_acceptance', requirements.terms], ['privacy_notice_presented', requirements.privacy]] as const) {
      const grants = await this.db.select({ resourceId: consentGrants.resourceId }).from(consentGrants)
        .where(and(eq(consentGrants.customerId, customerId), eq(consentGrants.purpose, purpose), eq(consentGrants.status, 'active')))
        .orderBy(desc(consentGrants.grantedAt));
      // Records bind to an exact version row, so a newly published version (or another language's version) needs its own acceptance.
      const acceptedHere = grants.some((g) => g.resourceId === version.versionId);
      const hadBefore = grants.length > 0;
      items.push({ purpose, version, accepted: acceptedHere, reason: acceptedHere ? 'current' : hadBefore ? 'new_version' : 'first' });
    }
    return { active: true, required: items.some((i) => !i.accepted), items };
  }
}
