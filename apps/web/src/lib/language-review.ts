import { isProtectedDraftCopy } from '@/i18n/draft-messages';
import { INTENDED_UI_LOCALES } from '@echo-grid-feedback/shared-types';

/** Public language review: the locales a visitor may review (every interface locale except the English source). */
export const REVIEWABLE_LOCALES = INTENDED_UI_LOCALES.filter((l) => l !== 'en');
export type ReviewableLocale = (typeof REVIEWABLE_LOCALES)[number];
export const isReviewableLocale = (value: string | null | undefined): value is ReviewableLocale =>
  typeof value === 'string' && (REVIEWABLE_LOCALES as readonly string[]).includes(value);

export const REVIEW_PAGE_SIZE = 20;
/** Same shape the shared report contract accepts for a translation key. */
export const REVIEW_KEY_PATTERN = /^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+){1,8}$/;

export interface ReviewRow { key: string; english: string; translated: string }
type Messages = Record<string, unknown>;

function flatten(value: unknown, path: string, out: Map<string, string>): void {
  if (typeof value === 'string') { out.set(path, value); return; }
  if (Array.isArray(value)) { value.forEach((item, index) => flatten(item, path ? `${path}.${index}` : String(index), out)); return; }
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) flatten(item, path ? `${path}.${key}` : key, out);
  }
}

/**
 * The strings a visitor can review: translated strings that differ from English, outside the legal, consent and governing copy (never opened for
 * public correction), with a key the report contract accepts. Pure: the caller supplies the two loaded catalogues.
 */
export function reviewRows(english: Messages, translated: Messages): ReviewRow[] {
  const en = new Map<string, string>();
  const tr = new Map<string, string>();
  flatten(english, '', en);
  flatten(translated, '', tr);
  const rows: ReviewRow[] = [];
  for (const [key, source] of en) {
    const local = tr.get(key);
    if (local === undefined || local === source || !REVIEW_KEY_PATTERN.test(key) || isProtectedDraftCopy(key) || !/\p{L}/u.test(source)) continue;
    rows.push({ key, english: source, translated: local });
  }
  return rows;
}

export function namespacesOf(rows: readonly ReviewRow[]): string[] {
  return [...new Set(rows.map((r) => r.key.split('.')[0] ?? ''))].sort();
}

export function filterRows(rows: readonly ReviewRow[], query: string, namespace: string): ReviewRow[] {
  const q = query.trim().toLowerCase();
  return rows.filter((r) => (!namespace || r.key.startsWith(`${namespace}.`))
    && (!q || r.key.toLowerCase().includes(q) || r.english.toLowerCase().includes(q) || r.translated.toLowerCase().includes(q)));
}

export function pageOf<T>(rows: readonly T[], page: number): { items: T[]; pages: number; page: number } {
  const pages = Math.max(1, Math.ceil(rows.length / REVIEW_PAGE_SIZE));
  const current = Math.min(Math.max(1, Math.trunc(page) || 1), pages);
  return { items: rows.slice((current - 1) * REVIEW_PAGE_SIZE, current * REVIEW_PAGE_SIZE), pages, page: current };
}
