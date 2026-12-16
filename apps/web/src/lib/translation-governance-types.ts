/** Plain shapes of the translation workspace API responses (no server-only imports, so client and fixture code can use them). */
export interface GovernanceLanguage { locale: string; class: string | null; basis: string | null; revision: string | null; openCorrections: number; openTextReports: number }
export interface GovernanceOverview { languages: GovernanceLanguage[]; evidence: { aiValidationRecords: number; communityReviewRecords: number } }
export interface CorrectionItem { id: string; qualityReportId: string | null; locale: string; translationKey: string; catalogueRevision: string; proposedText: string; status: string; releaseReference: string | null; createdAt: string; updatedAt: string }
export interface CorrectionList { rows: CorrectionItem[]; hasMore: boolean }
export interface CorrectionDetail extends CorrectionItem { events: Array<{ from: string | null; to: string; note: string | null; at: string }> }

