import { reasons } from '../moderation';

/**
 * HFR-11-R05: strict parsers and paging helpers for the customer-post moderation screen. The API answers with raw rows; anything outside the
 * documented shape is rejected, so a malformed answer is shown as "could not be loaded" and never as an empty queue. No reporter identity is
 * ever part of these shapes and the author is an opaque reference only.
 */
export const customerPostsPath = '/platform/community-posts';
export const PAGE_SIZE = 10;
export const TABS = ['pending', 'published', 'reports'] as const;
export type Tab = (typeof TABS)[number];
export const REPORT_KINDS = ['post', 'comment', 'review', 'response'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

export interface PendingPost { revisionId: string; handle: string; kind: string; revisionNo: number; body: string; locale: string; submittedAt: string }
export interface PublishedPost { handle: string; kind: string; body: string; locale: string; publishedAt: string }
export interface ReportRow { reportId: string; reasonCode: string; note: string | null; createdAt: string; kind: ReportKind; handle: string; body: string | null; openReports: number }
export interface Paged<T> { rows: T[]; hasNext: boolean }

const HANDLE = /^[A-Za-z0-9_-]{22}$/;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const LOCALE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/;
const str = (v: unknown): v is string => typeof v === 'string';
const rec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const when = (v: unknown): v is string => (str(v) || v instanceof Date) && !Number.isNaN(Date.parse(String(v)));
const iso = (v: unknown) => new Date(String(v)).toISOString();

export const isHandle = (v: string) => HANDLE.test(v);
export const isUuid = (v: string) => UUID.test(v);
export const isLocale = (v: string) => LOCALE.test(v);
export const isReason = (v: string): v is (typeof reasons)[number] => (reasons as readonly string[]).includes(v);

function page<T>(rows: T[]): Paged<T> { return { rows: rows.slice(0, PAGE_SIZE), hasNext: rows.length > PAGE_SIZE }; }

export function parsePending(value: unknown): Paged<PendingPost> | null {
  if (!Array.isArray(value)) return null;
  const out: PendingPost[] = [];
  for (const v of value) {
    if (!rec(v) || !str(v.revision_id) || !UUID.test(v.revision_id) || !str(v.handle) || !HANDLE.test(v.handle) || !str(v.kind) || !str(v.body) || !str(v.content_locale) || !LOCALE.test(v.content_locale)) return null;
    if (typeof v.revision_no !== 'number' || !Number.isInteger(v.revision_no) || !when(v.created_at)) return null;
    out.push({ revisionId: v.revision_id, handle: v.handle, kind: v.kind, revisionNo: v.revision_no, body: v.body, locale: v.content_locale, submittedAt: iso(v.created_at) });
  }
  return page(out);
}

export function parsePublished(value: unknown): Paged<PublishedPost> | null {
  if (!Array.isArray(value)) return null;
  const out: PublishedPost[] = [];
  for (const v of value) {
    if (!rec(v) || !str(v.handle) || !HANDLE.test(v.handle) || !str(v.kind) || !str(v.body) || !str(v.content_locale) || !LOCALE.test(v.content_locale) || !when(v.published_at)) return null;
    out.push({ handle: v.handle, kind: v.kind, body: v.body, locale: v.content_locale, publishedAt: iso(v.published_at) });
  }
  return page(out);
}

export function parseReports(value: unknown): Paged<ReportRow> | null {
  if (!Array.isArray(value)) return null;
  const out: ReportRow[] = [];
  for (const v of value) {
    if (!rec(v) || !str(v.report_id) || !UUID.test(v.report_id) || !str(v.reason_code) || !when(v.created_at) || !str(v.kind) || !(REPORT_KINDS as readonly string[]).includes(v.kind)) return null;
    if (!str(v.handle) || !HANDLE.test(v.handle) || (v.note !== null && v.note !== undefined && !str(v.note)) || (v.body !== null && v.body !== undefined && !str(v.body))) return null;
    const open = Number(v.open_reports);
    if (!Number.isInteger(open) || open < 1) return null;
    out.push({ reportId: v.report_id, reasonCode: v.reason_code, note: (v.note as string | null | undefined) ?? null, createdAt: iso(v.created_at), kind: v.kind as ReportKind, handle: v.handle, body: (v.body as string | null | undefined) ?? null, openReports: open });
  }
  return page(out);
}

/** Query string for one list request: one extra row is requested so the screen knows whether a next page exists. */
export function listQuery(options: { page: number; locale?: string | undefined; kind?: string | undefined }): string {
  const q = new URLSearchParams({ limit: String(PAGE_SIZE + 1), offset: String((Math.max(options.page, 1) - 1) * PAGE_SIZE) });
  if (options.locale && isLocale(options.locale)) q.set('locale', options.locale);
  if (options.kind && (REPORT_KINDS as readonly string[]).includes(options.kind)) q.set('kind', options.kind);
  return q.toString();
}

export function pageNumber(raw: string | undefined): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 10_000 ? n : 1;
}
