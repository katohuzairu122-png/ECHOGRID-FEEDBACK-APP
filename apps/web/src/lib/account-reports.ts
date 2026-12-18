/** MASTER-02a: shapes returned by the existing admin-only account-report routes (`/platform/customers/reports/*`). */
export const ACCOUNT_REPORT_REASON_CODES = ['fraud_or_scam', 'hate_or_harassment', 'threats', 'impersonation', 'personal_data', 'spam_or_duplicate'] as const;
export type AccountReportReasonCode = (typeof ACCOUNT_REPORT_REASON_CODES)[number];
export type AccountReportStatus = 'open' | 'dismissed' | 'reviewed';

export interface AccountReportQueueRow { id: string; businessId: string; reasonCode: AccountReportReasonCode; createdAt: string }
export interface AccountReportDetail extends AccountReportQueueRow {
  accountId: string; reason: string; purchaseEventId: string | null; status: AccountReportStatus; reviewedAt: string | null; reviewReason: string | null;
}
/** A reference shown to staff: never a full identifier. */
export const shortRef = (id: string) => id.slice(0, 8);
