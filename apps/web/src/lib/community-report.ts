/** The report reasons the API accepts (customer reports of a business post). Display labels live under `loyalty.customer.community.report.reasons`. */
export const REPORT_REASONS = ['spam', 'harassment', 'threat', 'scam', 'impersonation', 'misleading', 'illegal', 'personal_data', 'unsafe_link', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
