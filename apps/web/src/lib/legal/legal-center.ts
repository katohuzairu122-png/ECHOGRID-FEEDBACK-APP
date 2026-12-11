/**
 * LEGAL-CENTER-01B shared model for the public Legal Center. Pure and framework-free so it is unit-testable.
 * The fourteen slugs are the LC-01A governance slugs; nothing here invents a document or a status. The web never
 * decides what is effective: it renders only what the public legal API returns as published or superseded.
 */
export const LEGAL_DOCUMENTS = [
  { slug: 'terms-of-service', key: 'terms' },
  { slug: 'privacy-policy', key: 'privacy' },
  { slug: 'cookie-notice', key: 'cookies' },
  { slug: 'loyalty-rewards-terms', key: 'loyalty' },
  { slug: 'community-participation-terms', key: 'communityTerms' },
  { slug: 'community-standards', key: 'communityStandards' },
  { slug: 'business-services-agreement', key: 'businessServices' },
  { slug: 'b2b-participation-terms', key: 'b2b' },
  { slug: 'survey-research-terms', key: 'survey' },
  { slug: 'messaging-policy', key: 'messaging' },
  { slug: 'data-processing-agreement', key: 'dpa' },
  { slug: 'moderation-appeals-policy', key: 'moderation' },
  { slug: 'international-addenda', key: 'international' },
  { slug: 'legal-contact-notices', key: 'contact' },
] as const;

export type LegalSlug = (typeof LEGAL_DOCUMENTS)[number]['slug'];
export type LegalDocumentKey = (typeof LEGAL_DOCUMENTS)[number]['key'];

export const findLegalDocument = (slug: string) => LEGAL_DOCUMENTS.find((d) => d.slug === slug);

export const LEGAL_JURISDICTION_PATTERN = /^(GLOBAL|[A-Z]{2}(-[A-Z0-9]{1,3})?)$/;
export const LEGAL_VERSION_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Returns a valid jurisdiction code or 'GLOBAL'; never passes arbitrary input to the API. */
export function parseJurisdiction(value: string | string[] | undefined): string {
  const v = Array.isArray(value) ? value[0] : value;
  return v && LEGAL_JURISDICTION_PATTERN.test(v) ? v : 'GLOBAL';
}

/** Public projection returned by GET /public/legal/* (LC-01A). It carries no administrator identity. */
export type PublicLegalVersion = {
  slug: string; versionId: string; versionNo: number; locale: string; jurisdiction: string;
  status: 'published' | 'superseded'; title: string; contentDigest: string; effectiveDate: string | null;
  publishedAt: string | null; supersededAt: string | null; translationStatus: string; governingLocale: string | null;
  body?: string;
};
export type PublicLegalListEntry = {
  slug: string;
  published: Array<{ locale: string; jurisdiction: string; versionNo: number; effectiveDate: string | null; publishedAt: string | null; translationStatus?: string }>;
};

// ---------- text -> blocks ----------
export type LegalBlock =
  | { type: 'heading'; level: 2 | 3 | 4; id: string; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; items: string[] };
export type LegalTocEntry = { id: string; text: string; level: 2 | 3 | 4 };

/**
 * The approved text is plain text with light structure: `# ` / `## ` / `### ` headings, `- ` list items and blank-line
 * separated paragraphs. It is NEVER interpreted as HTML, so legal text cannot inject markup. A leading `#` is the
 * document title level and is rendered as h2 (the page already owns the single h1).
 */
export function parseLegalText(body: string): { blocks: LegalBlock[]; toc: LegalTocEntry[] } {
  const blocks: LegalBlock[] = [];
  const toc: LegalTocEntry[] = [];
  let paragraph: string[] = [];
  let list: string[] = [];
  const flushParagraph = () => { if (paragraph.length) { blocks.push({ type: 'paragraph', text: paragraph.join('\n') }); paragraph = []; } };
  const flushList = () => { if (list.length) { blocks.push({ type: 'list', items: list }); list = []; } };
  for (const raw of body.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    if (heading) {
      flushParagraph(); flushList();
      const level = (Math.min(heading[1]!.length + 1, 4)) as 2 | 3 | 4;
      const entry = { id: `section-${toc.length + 1}`, text: heading[2]!.trim(), level };
      toc.push(entry);
      blocks.push({ type: 'heading', ...entry });
    } else if (/^[-*]\s+/.test(line)) {
      flushParagraph();
      list.push(line.replace(/^[-*]\s+/, ''));
    } else if (line.trim() === '') {
      flushParagraph(); flushList();
    } else {
      flushList();
      paragraph.push(line);
    }
  }
  flushParagraph(); flushList();
  return { blocks, toc };
}

// ---------- availability and selection ----------
export type LegalSelection =
  | { state: 'published'; version: PublicLegalVersion; translationUnavailableFor: string | null }
  | { state: 'unavailable' };

/**
 * Chooses what a visitor sees. A non-English version counts only when its own translation approval is recorded; with
 * none, the English governing-language version is shown with an explicit notice (never a silently generated translation).
 */
export function selectPublishedVersion(
  requestedLocale: string,
  requested: PublicLegalVersion | null,
  governing: PublicLegalVersion | null,
): LegalSelection {
  const usable = (v: PublicLegalVersion | null): v is PublicLegalVersion =>
    !!v && v.status === 'published' && typeof v.body === 'string' && (v.locale === 'en' || v.translationStatus === 'approved');
  if (usable(requested) && requested.locale === requestedLocale) return { state: 'published', version: requested, translationUnavailableFor: null };
  if (usable(governing) && governing.locale === 'en') {
    return { state: 'published', version: governing, translationUnavailableFor: requestedLocale === 'en' ? null : requestedLocale };
  }
  return { state: 'unavailable' };
}

// ---------- history ----------
export type LegalHistoryRow = PublicLegalVersion & { effectiveUntil: string | null };

/**
 * For each locale+jurisdiction, a version is effective from its effective date until the effective date of the next
 * version in the same group. Dates come only from the API; none is invented.
 */
export function withEffectiveRanges(history: PublicLegalVersion[]): LegalHistoryRow[] {
  const groups = new Map<string, PublicLegalVersion[]>();
  for (const v of history) {
    const k = `${v.locale}|${v.jurisdiction}`;
    groups.set(k, [...(groups.get(k) ?? []), v]);
  }
  const rows: LegalHistoryRow[] = [];
  for (const list of groups.values()) {
    const ordered = [...list].sort((a, b) => a.versionNo - b.versionNo);
    ordered.forEach((v, i) => rows.push({ ...v, effectiveUntil: ordered[i + 1]?.effectiveDate ?? null }));
  }
  return rows.sort((a, b) => (a.locale + a.jurisdiction).localeCompare(b.locale + b.jurisdiction) || b.versionNo - a.versionNo);
}

// ---------- download ----------
export function downloadFilename(v: Pick<PublicLegalVersion, 'slug' | 'versionNo' | 'locale' | 'jurisdiction'>): string {
  return `tentaship-${v.slug}-v${v.versionNo}-${v.locale}-${v.jurisdiction.toLowerCase()}.txt`;
}

/** The exact selected version only: its own title, metadata and approved text. No newer text is ever substituted. */
export function buildDownloadText(v: PublicLegalVersion): string {
  return [
    v.title,
    `Version: ${v.versionNo}`,
    `Language: ${v.locale}`,
    `Jurisdiction: ${v.jurisdiction}`,
    `Effective date: ${v.effectiveDate ?? 'not recorded'}`,
    `Status: ${v.status}`,
    `Content digest (SHA-256): ${v.contentDigest}`,
    '',
    v.body ?? '',
    '',
  ].join('\n');
}

// ---------- LEGAL-CENTER-01I: per-language status ----------
export const LEGAL_STATUS_LOCALES = [
  { code: 'en', name: 'English' }, { code: 'fr', name: 'Français' }, { code: 'es', name: 'Español' }, { code: 'ar', name: 'العربية' },
] as const;
export type LegalLanguageState = 'governing' | 'approved' | 'notApproved';

/**
 * What a visitor can rely on in each published interface language, for one jurisdiction. English is the governing text; another
 * language counts as a translation only when a published version carries its own recorded approval. Anything else (missing, or
 * published without an approval record) is "notApproved": the English text governs. Nothing is inferred.
 */
export function languageStates(
  published: PublicLegalListEntry['published'] | undefined,
  jurisdiction: string,
): Array<{ code: string; name: string; state: LegalLanguageState }> {
  const rows = (published ?? []).filter((p) => p.jurisdiction === jurisdiction);
  return LEGAL_STATUS_LOCALES.map(({ code, name }) => {
    if (code === 'en') return { code, name, state: 'governing' as const };
    const has = rows.find((p) => p.locale === code);
    return { code, name, state: has && has.translationStatus === 'approved' ? 'approved' as const : 'notApproved' as const };
  });
}
