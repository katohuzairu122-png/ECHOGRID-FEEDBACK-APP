/** Client-safe constants of the quality report (no validation library): imported by browser code so the shared shell does not ship zod. Re-exported by quality-report.ts. */
export const QUALITY_REPORT_CATEGORIES = [
  'SPELLING_ERROR',
  'WRONG_TRANSLATION',
  'UNCLEAR_WORDING',
  'DISPLAY_PROBLEM',
  'FEATURE_NOT_WORKING',
  'SLOW_OR_ERROR',
  'ACCESSIBILITY_PROBLEM',
  'SECURITY_VULNERABILITY',
  'SUGGESTION',
  // MASTER-05 unified intake: complaints, account problems and operational incidents share this foundation (community violations keep their own governed content-report workflow).
  'CUSTOMER_COMPLAINT',
  'BUSINESS_COMPLAINT',
  'ACCOUNT_PROBLEM',
  'OPERATIONAL_INCIDENT',
  'OTHER',
] as const;
export type QualityReportCategory = (typeof QUALITY_REPORT_CATEGORIES)[number];

export const QUALITY_CONFIDENTIAL_CATEGORY: QualityReportCategory = 'SECURITY_VULNERABILITY';
export const QUALITY_TEXT_CATEGORIES: readonly QualityReportCategory[] = ['SPELLING_ERROR', 'WRONG_TRANSLATION', 'UNCLEAR_WORDING'];
export const QUALITY_DESCRIPTION_MAX = 2000;
export const QUALITY_ANONYMOUS_DESCRIPTION_MAX = 500;
export const QUALITY_DEVICE_CATEGORIES = ['phone', 'tablet', 'desktop', 'installed_app', 'unknown'] as const;
export type QualityDeviceCategory = (typeof QUALITY_DEVICE_CATEGORIES)[number];
