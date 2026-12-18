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
  // MASTER-05 unified intake: complaints, account problems and operational incidents share this foundation (community violations keep their own governed content-report workflow).
  'CUSTOMER_COMPLAINT',
  'BUSINESS_COMPLAINT',
  'ACCOUNT_PROBLEM',
  'OPERATIONAL_INCIDENT',
  'OTHER',
] as const;
export type QualityReportCategory = (typeof QUALITY_REPORT_CATEGORIES)[number];

/** The category that must go to the confidential path instead of the ordinary queue. */
export const QUALITY_CONFIDENTIAL_CATEGORY: QualityReportCategory = 'SECURITY_VULNERABILITY';

/** Shape of an application version the panel may send (also the context schema's own rule). */
export const QUALITY_APP_VERSION_PATTERN = /^[A-Za-z0-9._+-]{1,32}$/;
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
export const QUALITY_REPORTER_ROLES = ['customer', 'business_staff', 'cashier', 'platform_staff', 'anonymous'] as const;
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

/** QUALITY-01 batch 6 (Owner-approved): signed-out visitors may report from public pages. No identity, no contact details, no reply; shorter text. */
export const QUALITY_ANONYMOUS_DESCRIPTION_MAX = 500;
/** Anonymous reports accepted in one hour across ALL visitors (a circuit breaker: there is no identity to cap by). Engineering default awaiting the Owner. */
export const QUALITY_ANONYMOUS_HOURLY_CAP = 60;
export const qualityAnonymousReportInputSchema = z.object({
  category: z.enum(QUALITY_REPORT_CATEGORIES),
  description: z.string().max(QUALITY_ANONYMOUS_DESCRIPTION_MAX * 2).transform(cleanReportText)
    .pipe(z.string().min(QUALITY_DESCRIPTION_MIN).max(QUALITY_ANONYMOUS_DESCRIPTION_MAX)),
  context: qualityReportContextSchema,
}).strict();

/** Fields shown to the reporter before sending: the panel lists exactly these, so the person sees what is attached. */
export const QUALITY_CONTEXT_DISCLOSURE_FIELDS = ['route', 'locale', 'appVersion', 'catalogueRevision', 'translationKey', 'deviceCategory', 'role', 'time'] as const;

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
// QUALITY-01 batch 2: lifecycle, staff handling, reporter history.
// ---------------------------------------------------------------------------------------------------------------------------------------------------------

/** Statuses in which a report is "open" (one open report per reporter and identical content). */
export const QUALITY_OPEN_STATUSES: readonly QualityReportStatus[] = ['SUBMITTED', 'TRIAGED', 'UNDER_REVIEW', 'IN_PROGRESS', 'REOPENED'];

/**
 * The only legal status changes. Staff move a report forward; a reporter may only reopen. VERIFIED additionally needs a DIFFERENT person than the one
 * who recorded RESOLVED (enforced by the service). DUPLICATE needs the id of the report it duplicates.
 */
export const QUALITY_TRANSITIONS: Readonly<Record<QualityReportStatus, readonly QualityReportStatus[]>> = {
  SUBMITTED: ['TRIAGED', 'DUPLICATE', 'REJECTED'],
  TRIAGED: ['UNDER_REVIEW', 'IN_PROGRESS', 'DUPLICATE', 'REJECTED'],
  UNDER_REVIEW: ['IN_PROGRESS', 'RESOLVED', 'DUPLICATE', 'REJECTED'],
  IN_PROGRESS: ['UNDER_REVIEW', 'RESOLVED'],
  RESOLVED: ['VERIFIED', 'CLOSED', 'REOPENED'],
  VERIFIED: ['CLOSED', 'REOPENED'],
  CLOSED: ['REOPENED'],
  DUPLICATE: ['REOPENED'],
  REJECTED: ['REOPENED'],
  REOPENED: ['TRIAGED', 'UNDER_REVIEW', 'IN_PROGRESS', 'DUPLICATE', 'REJECTED'],
};
export const isLegalQualityTransition = (from: QualityReportStatus, to: QualityReportStatus): boolean => QUALITY_TRANSITIONS[from].includes(to);

/** Statuses from which the REPORTER may reopen their own report, and for how long after the last change. */
export const QUALITY_REPORTER_REOPEN_FROM: readonly QualityReportStatus[] = ['RESOLVED', 'CLOSED'];
export const QUALITY_REPORTER_REOPEN_WINDOW_DAYS = 30;

export const QUALITY_NOTE_MAX = 1000;
export const QUALITY_PUBLIC_MESSAGE_MAX = 500;

const uuid = z.string().uuid();
/** Staff transition. `note` is internal and NEVER shown to the reporter; `publicMessage` is the only staff text the reporter sees. */
export const qualityTransitionInputSchema = z.object({
  to: z.enum(QUALITY_REPORT_STATUSES),
  note: z.string().transform(cleanReportText).pipe(z.string().min(1).max(QUALITY_NOTE_MAX)).optional(),
  publicMessage: z.string().transform(cleanReportText).pipe(z.string().min(1).max(QUALITY_PUBLIC_MESSAGE_MAX)).optional(),
  duplicateOfId: uuid.optional(),
}).strict().superRefine((v, ctx) => {
  if (v.to === 'DUPLICATE' && !v.duplicateOfId) ctx.addIssue({ code: 'custom', path: ['duplicateOfId'], message: 'A duplicate must name the report it duplicates.' });
  if (v.to !== 'DUPLICATE' && v.duplicateOfId) ctx.addIssue({ code: 'custom', path: ['duplicateOfId'], message: 'Only a duplicate names another report.' });
  if (v.to === 'REJECTED' && !v.note) ctx.addIssue({ code: 'custom', path: ['note'], message: 'A rejection needs an internal reason.' });
});
export type QualityTransitionInput = z.infer<typeof qualityTransitionInputSchema>;

/** MASTER-05: staff handling of a report (assignment, priority, escalation, retention classification, legal hold). Never changes report content. */
export const QUALITY_PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;
export type QualityPriority = (typeof QUALITY_PRIORITIES)[number];
export const QUALITY_RETENTION_CLASSES = ['STANDARD', 'EXTENDED', 'EVIDENCE'] as const;
export type QualityRetentionClass = (typeof QUALITY_RETENTION_CLASSES)[number];
/** Provisional retention (days) per class; configurable Owner policy, not final. EVIDENCE is never purged automatically. */
export const QUALITY_RETENTION_DAYS_PROVISIONAL: Readonly<Record<QualityRetentionClass, number | null>> = { STANDARD: 730, EXTENDED: 1825, EVIDENCE: null };
const reason = z.string().transform(cleanReportText).pipe(z.string().min(5).max(QUALITY_NOTE_MAX));
export const qualityHandlingInputSchema = z.object({
  assigneeUserId: uuid.nullable().optional(),
  priority: z.enum(QUALITY_PRIORITIES).optional(),
  escalate: z.boolean().optional(),
  retentionClass: z.enum(QUALITY_RETENTION_CLASSES).optional(),
  legalHold: z.boolean().optional(),
  reason: reason.optional(),
}).strict().superRefine((v, ctx) => {
  const keys = ['assigneeUserId', 'priority', 'escalate', 'retentionClass', 'legalHold'] as const;
  if (!keys.some((k) => v[k] !== undefined)) ctx.addIssue({ code: 'custom', message: 'Nothing to change.' });
  if ((v.escalate === true || v.legalHold !== undefined || v.retentionClass === 'EVIDENCE') && !v.reason) ctx.addIssue({ code: 'custom', path: ['reason'], message: 'Escalation, legal hold and evidence classification need a reason.' });
});
export type QualityHandlingInput = z.infer<typeof qualityHandlingInputSchema>;

/** The reporter's own reopen. The text is visible to staff only. */
export const qualityReopenInputSchema = z.object({
  note: z.string().transform(cleanReportText).pipe(z.string().min(5).max(QUALITY_PUBLIC_MESSAGE_MAX)),
}).strict();

export const qualityQueueQuerySchema = z.object({
  status: z.enum(QUALITY_REPORT_STATUSES).optional(),
  category: z.enum(QUALITY_REPORT_CATEGORIES).optional(),
  locale: z.enum(INTENDED_UI_LOCALES).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(25),
  offset: z.coerce.number().int().min(0).max(10000).default(0),
}).strict();
