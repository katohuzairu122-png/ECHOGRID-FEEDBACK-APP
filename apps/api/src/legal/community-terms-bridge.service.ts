import { and, eq } from 'drizzle-orm';
import type { Database } from '../db/client';
import { legalDocuments, legalDocumentVersions, type LegalLocale } from '../db/schema';
import { databaseTermsAuthority } from '../community/community-consent.persistence';
import { hashCommunityTermsContent } from '../community/community-terms-authority';

/**
 * LEGAL-CENTER-01F: an accurate, read-only account of whether Community joining is open and how it relates to the Legal Center.
 *
 * Two independent records exist and this block deliberately does NOT merge them or write to either:
 *   - the Legal Center governance record (`community-participation-terms`, LC-01A), and
 *   - the Community terms authority (`community_terms_publications` + `community_terms_current`), which alone decides whether a customer can join.
 * Joining is available ONLY when the authority serves approved terms for the requested language (no fallback to another language, no fallback
 * to a draft). A Legal Center publication never opens joining by itself; the Community publisher path stays a separate, explicitly approved step.
 * Nothing here publishes, approves, accepts or activates anything, and no hash, publication id or approval reference is exposed.
 */
export type CommunityTermsBridgeStatus =
  | { state: 'no_published_terms'; locale: LegalLocale }
  | { state: 'awaiting_community_publication'; locale: LegalLocale; legalCenter: LegalCenterRef }
  | { state: 'available'; locale: LegalLocale; community: { version: string; effectiveAt: string }; legalCenter: LegalCenterRef | null; match: 'identical' | 'different' | 'not_in_legal_center' };

export type LegalCenterRef = { versionId: string; versionNo: number; effectiveDate: string | null };

export class CommunityTermsBridgeService {
  constructor(private readonly db: Database) {}

  private async legalCenter(locale: LegalLocale): Promise<{ ref: LegalCenterRef; body: string } | null> {
    const [row] = await this.db.select({ v: legalDocumentVersions }).from(legalDocumentVersions)
      .innerJoin(legalDocuments, eq(legalDocuments.id, legalDocumentVersions.documentId))
      .where(and(eq(legalDocuments.slug, 'community-participation-terms'), eq(legalDocumentVersions.jurisdiction, 'GLOBAL'),
        eq(legalDocumentVersions.locale, locale), eq(legalDocumentVersions.status, 'published'))).limit(1);
    return row ? { ref: { versionId: row.v.id, versionNo: row.v.versionNo, effectiveDate: row.v.effectiveDate }, body: row.v.body } : null;
  }

  async status(locale: LegalLocale): Promise<CommunityTermsBridgeStatus> {
    const lc = await this.legalCenter(locale);
    let terms: Awaited<ReturnType<ReturnType<typeof databaseTermsAuthority>['resolve']>> | null = null;
    try {
      terms = await databaseTermsAuthority(this.db).resolve(locale);
    } catch {
      terms = null; // The authority fails closed with one indistinguishable error by design; here that simply means "not open".
    }
    if (!terms) return lc ? { state: 'awaiting_community_publication', locale, legalCenter: lc.ref } : { state: 'no_published_terms', locale };
    const match = !lc ? 'not_in_legal_center' : (await hashCommunityTermsContent(lc.body)) === terms.contentHash ? 'identical' : 'different';
    return { state: 'available', locale, community: { version: terms.version, effectiveAt: terms.effectiveAt }, legalCenter: lc?.ref ?? null, match };
  }
}
