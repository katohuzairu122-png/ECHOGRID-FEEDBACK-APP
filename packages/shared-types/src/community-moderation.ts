/**
 * COMMUNITY-SCREEN-01F/01G: pure vocabulary for reports, notices and appeals on business Community posts (enforcement matrix §4 to §9).
 * Every number here is a PROPOSED DEFAULT pending Owner decision (OA-7, OA-10). Nothing here is legal text.
 */
export const BUSINESS_POST_REPORT_REASONS = ['spam', 'harassment', 'threat', 'scam', 'impersonation', 'misleading', 'illegal', 'personal_data', 'unsafe_link', 'other'] as const;
export type BusinessPostReportReason = (typeof BUSINESS_POST_REPORT_REASONS)[number];

/** Report reason -> content-policy reason code. `other` maps to nothing: a moderator must choose the code. */
export const REPORT_REASON_TO_POLICY: Readonly<Record<BusinessPostReportReason, string | null>> = {
  spam: 'spam_or_duplicate', harassment: 'hate_or_harassment', threat: 'threats', scam: 'fraud_or_scam', impersonation: 'impersonation',
  misleading: 'misleading_claim', illegal: 'illegal_goods_services', personal_data: 'personal_data', unsafe_link: 'unsafe_link', other: null,
};

/** Matrix row 8: urgent risk (threat, scam in progress, unlawful content) may be hidden pending review by any moderator. */
export const URGENT_REPORT_REASONS: readonly BusinessPostReportReason[] = ['threat', 'scam', 'illegal'];
export const reportPriority = (reason: BusinessPostReportReason): 'urgent' | 'normal' => (URGENT_REPORT_REASONS.includes(reason) ? 'urgent' : 'normal');

export const REPORT_NOTE_MAX = 300;
/** Per-customer limit on new reports of business posts per rolling 24 hours (proposed). */
export const REPORTS_PER_CUSTOMER_PER_DAY = 10;

export const NOTICE_KINDS = ['rejection', 'post_removal', 'level_change', 'appeal_outcome', 'reinstatement'] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];
/** Matrix §7: only these decisions can be appealed. */
export const APPEALABLE_NOTICE_KINDS: readonly NoticeKind[] = ['rejection', 'post_removal', 'level_change'];
export const APPEAL_DEADLINE_DAYS = 30;
export const APPEAL_TEXT_MAX = 1000;
export const APPEAL_OUTCOMES = ['upheld', 'overturned', 'modified'] as const;
export type AppealOutcome = (typeof APPEAL_OUTCOMES)[number];

/** The minimum role needed to decide an appeal (matrix §7): S1 and level 2 need a platform administrator. */
export function appealReviewerRole(severity: 'S1' | 'S2' | 'S3', levelAfterEvent: 0 | 1 | 2 | 3): 'moderator' | 'administrator' {
  return severity === 'S1' || levelAfterEvent >= 2 ? 'administrator' : 'moderator';
}
