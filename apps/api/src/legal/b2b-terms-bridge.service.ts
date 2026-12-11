import { and, eq } from 'drizzle-orm';
import type { Database } from '../db/client';
import { legalDocuments, legalDocumentVersions, type LegalLocale } from '../db/schema';
import { B2bParticipationService, digestTerms } from '../b2b/b2b-participation.service';

/**
 * LEGAL-CENTER-01G: an accurate, read-only account of B2B participation terms. Two records exist and are NOT merged or written here:
 * the Legal Center governance record (`b2b-participation-terms`) and the B2B terms authority (`b2b_terms_versions`, state `active`), which alone
 * lets a business accept and enrol. A Legal Center publication never activates B2B terms; activation stays a separate, explicitly authorized step.
 * The B2B terms are a single (English) text, so only the English Legal Center version is compared. No digest or internal id is exposed.
 */
export type LegalCenterRef = { versionId: string; versionNo: number; effectiveDate: string | null };
export type B2bTermsBridgeStatus =
  | { state: 'no_published_terms' }
  | { state: 'awaiting_b2b_activation'; legalCenter: LegalCenterRef }
  | { state: 'available'; b2b: { version: string; effectiveAt: string }; legalCenter: LegalCenterRef | null; match: 'identical' | 'different' | 'not_in_legal_center' };

const LOCALE: LegalLocale = 'en';

export class B2bTermsBridgeService {
  constructor(private readonly db: Database) {}

  async status(): Promise<B2bTermsBridgeStatus> {
    const [row] = await this.db.select({ v: legalDocumentVersions }).from(legalDocumentVersions)
      .innerJoin(legalDocuments, eq(legalDocuments.id, legalDocumentVersions.documentId))
      .where(and(eq(legalDocuments.slug, 'b2b-participation-terms'), eq(legalDocumentVersions.jurisdiction, 'GLOBAL'),
        eq(legalDocumentVersions.locale, LOCALE), eq(legalDocumentVersions.status, 'published'))).limit(1);
    const lc = row ? { ref: { versionId: row.v.id, versionNo: row.v.versionNo, effectiveDate: row.v.effectiveDate }, body: row.v.body } : null;
    let active: Awaited<ReturnType<B2bParticipationService['getCurrentTerms']>> | null = null;
    try {
      active = await new B2bParticipationService(this.db).getCurrentTerms();
    } catch {
      active = null; // No active, valid terms version: acceptance and enrolment are closed.
    }
    if (!active) return lc ? { state: 'awaiting_b2b_activation', legalCenter: lc.ref } : { state: 'no_published_terms' };
    const match = !lc ? 'not_in_legal_center' : (await digestTerms(lc.body)) === (await digestTerms(active.termsText)) ? 'identical' : 'different';
    return { state: 'available', b2b: { version: active.version, effectiveAt: (active.effectiveAt as Date).toISOString() }, legalCenter: lc?.ref ?? null, match };
  }
}
