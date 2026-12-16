import { z } from 'zod';
import { INTENDED_UI_LOCALES } from './locale-registry';

/**
 * QUALITY-01 batch 1: the platform-wide "Report an issue" contract, shared by the panel (web) and the submission route (API).
 *
 * Principles (all enforced by the schema, not by convention):
 *  - A closed list of 10 categories. SECURITY_VULNERABILITY is a category of the panel but is NEVER accepted by the ordinary route: it is redirected to
 *    the existing confidential complaint path (QUALITY-01 batch 3 wires the full path), so a vulnerability description is never stored in the general queue.
 *  - Context is a closed, minimal allow-list. Unknown keys are rejected; the server derives the role and the timestamp itself; nothing from a URL query,
 *    hash, cookie, header, token, payment or customer record is ever accepted. The route is normalised, with identifiers replaced by ":id".
 *  - The description is free text from a person: stored as data, never rendered as markup, never executed, never published or auto-applied.
 */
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
  'OTHER',
] as const;
export type QualityReportCategory = (typeof QUALITY_REPORT_CATEGORIES)[number];

/** The category that must go to the confidential path instead of the ordinary queue. */
export const QUALITY_CONFIDENTIAL_CATEGORY: QualityReportCategory = 'SECURITY_VULNERABILITY';
/** Categories whose subject is interface text (they may carry a translation key and, from batch 3, enter translation governance). */
export const QUALITY_TEXT_CATEGORIES: readonly QualityReportCategory[] = ['SPELLING_ERROR', 'WRONG_TRANSLATION', 'UNCLEAR_WORDING'];

/** The full lifecycle. A new report is always SUBMITTED; every other transition belongs to batch 2 (PCC workspace) and keeps history. */
export const QUALITY_REPORT_STATUSES = [
  'SUBMITTED', 'TRIAGED', 'UNDER_REVIEW', 'IN_PROGRESS', 'RESOLVED', 'VERIFIED', 'CLOSED', 'DUPLICATE', 'REJECTED', 'REOPENED',
] as const;
export type QualityReportStatus = (typeof QUALITY_REPORT_STATUSES)[number];

export const QUALITY_DEVICE_CATEGORIES = ['phone', 'tablet', 'desktop', 'installed_app', 'unknown'] as const;
export type QualityDeviceCategory = (typeof QUALITY_DEVICE_CATEGORIES)[number];

/** Who the server says the reporter is. Derived from the verified session, never from the request body. */
export const QUALITY_REPORTER_ROLES = ['customer', 'business_staff', 'cashier', 'platform_staff'] as const;
export type QualityReporterRole = (typeof QUALITY_REPORTER_ROLES)[number];

export const QUALITY_DESCRIPTION_MIN = 5;
export const QUALITY_DESCRIPTION_MAX = 2000;
/** Reports one reporter may submit in 24 hours (spam floor). An engineering default awaiting the Owner. */
export const QUALITY_DAILY_REPORT_CAP = 20;
/** Engineering default retention for a report, in days; awaiting the Owner's retention decision. */
export const QUALITY_REPORT_RETENTION_DAYS = 730;

const UUID_SEGMENT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LONG_TOKENISH = /^[A-Za-z0-9_-]{20,}$/;

/** Reduces a pathname to a stable template: no query, no hash, identifiers replaced by ":id". Returns null when nothing safe remains. */
export function normalizeReportRoute(input: string): string | null {
  const path = input.split(/[?#]/, 1)[0] ?? '';
  if (!path.startsWith('/') || path.startsWith('//') || path.length > 200) return null;
  const parts = path.split('/').filter((p) => p.length > 0).map((segment) => {
    if (UUID_SEGMENT.test(segment) || /^\d{2,}$/.test(segment) || LONG_TOKENISH.test(segment)) return ':id';
    return segment.toLowerCase();
  });
  if (parts.some((p) => !/^[a-z0-9:._-]{1,64}$/.test(p))) return null;
  return `/${parts.join('/')}`;
}

/** The text of a report, or any text typed by a person: control characters (except newline) removed and runs of blank lines collapsed. */
export function cleanReportText(input: string): string {
  // eslint-disable-next-line no-control-regex
  return input.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, '').replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

const routeField = z.string().max(200).transform((v, ctx) => {
  const normalised = normalizeReportRoute(v);
  if (normalised === null) { ctx.addIssue({ code: 'custom', message: 'Unsafe or malformed route.' }); return z.NEVER; }
  return normalised;
});

/** The only context a client may send. `.strict()`: anything else is refused, so no credential or private value can ride along by accident. */
export const qualityReportContextSchema = z.object({
  route: routeField,
  locale: z.enum(INTENDED_UI_LOCALES),
  appVersion: z.string().regex(/^[A-Za-z0-9._+-]{1,32}$/).optional(),
  catalogueRevision: z.string().regex(/^sha256:[0-9a-f]{64}$/).optional(),
  translationKey: z.string().regex(/^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+){1,8}$/).max(160).optional(),
  deviceCategory: z.enum(QUALITY_DEVICE_CATEGORIES).default('unknown'),
}).strict();
export type QualityReportContext = z.infer<typeof qualityReportContextSchema>;

export const qualityReportInputSchema = z.object({
  category: z.enum(QUALITY_REPORT_CATEGORIES),
  description: z.string().max(QUALITY_DESCRIPTION_MAX * 2).transform(cleanReportText)
    .pipe(z.string().min(QUALITY_DESCRIPTION_MIN).max(QUALITY_DESCRIPTION_MAX)),
  context: qualityReportContextSchema,
}).strict();
export type QualityReportInput = z.infer<typeof qualityReportInputSchema>;

/** Fields shown to the reporter before sending: the panel lists exactly these, so the person sees what is attached. */
export const QUALITY_CONTEXT_DISCLOSURE_FIELDS = ['route', 'locale', 'appVersion', 'catalogueRevision', 'translationKey', 'deviceCategory', 'role', 'time'] as const;
