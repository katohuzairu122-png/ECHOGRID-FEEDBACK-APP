import type { CurrentUserDto } from '@echo-grid-feedback/shared-types';
import { LEGAL_VERSION_ID_PATTERN, findLegalDocument } from './legal-center';

/**
 * LEGAL-CENTER-01C pure model for the Platform Legal Administration Console. The API (and the database triggers behind it)
 * stay authoritative for every rule below; this module only decides what the console OFFERS so an invalid action is never
 * presented. It invents no status, approval, lawyer or date.
 */
export const LEGAL_ADMIN_PATH = '/platform/legal';
export const LEGAL_ADMIN_LOCALES = ['en', 'fr', 'es', 'ar'] as const;
export type LegalAdminLocale = (typeof LEGAL_ADMIN_LOCALES)[number];
export const LEGAL_MAX_BODY_CHARS = 400_000;
export const LEGAL_REVIEW_REFERENCE_MAX = 200;
export { LEGAL_JURISDICTION_PATTERN } from './legal-center';

export type LegalVersionStatus = 'draft' | 'in_review' | 'approved' | 'published' | 'superseded';
export type LegalTranslationStatus = 'not_applicable' | 'draft' | 'in_review' | 'approved';
export const LEGAL_STATUS_ORDER: LegalVersionStatus[] = ['draft', 'in_review', 'approved', 'published', 'superseded'];

/** Registry row from GET /platform/legal/documents (no body). */
export type LegalRegistryVersion = {
  id: string; locale: LegalAdminLocale; jurisdiction: string; versionNo: number; status: LegalVersionStatus;
  translationStatus: LegalTranslationStatus; title: string; authorUserId: string; effectiveDate: string | null; updatedAt: string;
};
export type LegalRegistryEntry = { slug: string; versions: LegalRegistryVersion[] };

/** Full admin version from GET /platform/legal/versions/:id. */
export type LegalAdminVersion = LegalRegistryVersion & {
  documentId: string; slug: string | null; body: string; contentDigest: string; governingLocale: LegalAdminLocale | null;
  approvedBy: string | null; approvedAt: string | null; publishedBy: string | null; publishedAt: string | null;
  submittedAt: string | null; supersededAt: string | null; supersededByVersionId: string | null;
  legalReviewReference: string | null; createdAt: string;
};
export type LegalAuditEvent = { id: string; event: string; actorUserId: string; details: unknown; createdAt: string };

/** Only a platform administrator, never during impersonation, may use the console (the API re-checks on every call). */
export function canAdministerLegal(user: Pick<CurrentUserDto, 'platformRole' | 'impersonatedBy'> | null): boolean {
  return user?.platformRole === 'admin' && user.impersonatedBy === null;
}

export const parseVersionId = (value: string): string | null => (LEGAL_VERSION_ID_PATTERN.test(value) ? value : null);
export const parseDocumentSlug = (value: string): string | null => (findLegalDocument(value) ? value : null);

export const STATUS_LABEL: Record<LegalVersionStatus, string> = {
  draft: 'Draft', in_review: 'In review', approved: 'Approved (not published)', published: 'Published', superseded: 'Superseded',
};

/**
 * Translation stage shown separately from the document's own approval. A governing-language (English) version has no
 * translation stage; a translation is only "published translation" when it is published AND its own approval is recorded.
 */
export function translationStage(v: Pick<LegalRegistryVersion, 'locale' | 'status' | 'translationStatus'>): string {
  if (v.locale === 'en') return 'Governing-language document';
  if (v.status === 'published') return v.translationStatus === 'approved' ? 'Published translation' : 'Published without translation approval (should not occur)';
  if (v.status === 'superseded') return 'Superseded translation';
  switch (v.translationStatus) {
    case 'approved': return 'Approved translation';
    case 'in_review': return 'Translation under review';
    default: return 'Draft translation';
  }
}

export type LegalAction = 'edit' | 'submit' | 'return' | 'approve' | 'publish';
export type LegalActionPlan = {
  actions: LegalAction[];
  /** Translation statuses this viewer may set now (the author never approves their own translation). */
  translationStatuses: LegalTranslationStatus[];
  /** Why a step the viewer might expect is not offered; shown instead of a dead button. */
  notices: string[];
  /** Publication blockers visible to the viewer (the API re-checks all of them). */
  publishBlockers: string[];
};

/** What the signed-in administrator may do with this version right now. The server enforces the same rules. */
export function planActions(v: Pick<LegalAdminVersion, 'status' | 'authorUserId' | 'locale' | 'translationStatus'>, viewerId: string): LegalActionPlan {
  const isAuthor = v.authorUserId === viewerId;
  const plan: LegalActionPlan = { actions: [], translationStatuses: [], notices: [], publishBlockers: [] };
  const open = v.status === 'draft' || v.status === 'in_review' || v.status === 'approved';
  if (v.locale !== 'en' && open) {
    plan.translationStatuses = (['draft', 'in_review', 'approved'] as const).filter((s) => s !== 'approved' || !isAuthor);
  }
  switch (v.status) {
    case 'draft':
      if (isAuthor) plan.actions.push('edit', 'submit');
      else plan.notices.push('Only the author can edit or submit this draft.');
      break;
    case 'in_review':
      if (isAuthor) plan.notices.push('You authored this version, so a different administrator must approve it or return it for correction.');
      else plan.actions.push('approve', 'return');
      break;
    case 'approved':
      if (isAuthor) plan.notices.push('You authored this version, so a different administrator must publish it.');
      else {
        if (v.locale !== 'en' && v.translationStatus !== 'approved') plan.publishBlockers.push('This translation needs its own translation approval before it can be published.');
        plan.actions.push('publish');
      }
      break;
    case 'published':
      plan.notices.push('Published text is immutable. A change needs a new version.');
      break;
    case 'superseded':
      plan.notices.push('Superseded text is kept unchanged as history.');
      break;
  }
  return plan;
}

/** Valid YYYY-MM-DD calendar date (the API requires this for publication and never invents one). */
export const isCalendarDate = (value: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);

// ---------- external legal-review reference (one free-text field, <= 200 characters) ----------
export type ReviewReferenceInput = {
  reviewer: string; reference: string; jurisdictionReviewed: string; versionNo: number; reviewDate: string; qualification: string; verified: boolean;
};

/**
 * The API stores ONE optional free-text reference (200 characters). The console composes the recorded facts into it
 * rather than inventing a structure: a reviewer who is not verified is marked "[unverified]". Returns null when nothing
 * was entered, so no reference (and no implied approval) is recorded.
 */
export function composeReviewReference(input: ReviewReferenceInput): { value: string | null; error?: string } {
  const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
  const reviewer = clean(input.reviewer); const reference = clean(input.reference); const qualification = clean(input.qualification);
  const jurisdiction = clean(input.jurisdictionReviewed); const date = clean(input.reviewDate);
  if (!reviewer && !reference && !qualification && !date) return { value: null };
  if (date && !isCalendarDate(date)) return { value: null, error: 'Enter the review date as a real calendar date.' };
  const parts = [
    reviewer ? `Reviewer: ${reviewer}${input.verified ? '' : ' [unverified]'}` : null,
    reference ? `Ref: ${reference}` : null,
    jurisdiction ? `Jur: ${jurisdiction}` : null,
    `v${input.versionNo}`,
    date ? `Reviewed: ${date}` : null,
    qualification ? `Note: ${qualification}` : null,
  ].filter((p): p is string => p !== null);
  const value = parts.join('; ');
  if (value.length > LEGAL_REVIEW_REFERENCE_MAX) {
    return { value: null, error: `The review reference is ${value.length} characters; the limit is ${LEGAL_REVIEW_REFERENCE_MAX}. Shorten the reviewer, reference or note.` };
  }
  return { value };
}

// ---------- draft validation (mirrors the API; the API remains authoritative) ----------
export type DraftFields = { title: string; body: string };
export function validateDraft(fields: DraftFields): string[] {
  const problems: string[] = [];
  const title = fields.title.trim();
  if (title.length < 1) problems.push('Enter a title.');
  if (title.length > 200) problems.push('The title is limited to 200 characters.');
  if (fields.body.trim().length < 1) problems.push('Enter the legal text.');
  if (fields.body.length > LEGAL_MAX_BODY_CHARS) problems.push(`The text is limited to ${LEGAL_MAX_BODY_CHARS.toLocaleString('en-US')} characters.`);
  return problems;
}

export const isDirty = (saved: DraftFields & { governing: string }, current: DraftFields & { governing: string }): boolean =>
  saved.title !== current.title || saved.body !== current.body || saved.governing !== current.governing;


/** Plain, safe rendering of audit details (never HTML). */
export function describeEventDetails(details: unknown): string {
  if (details === null || details === undefined) return '';
  if (typeof details !== 'object') return String(details);
  return Object.entries(details as Record<string, unknown>)
    .map(([k, v]) => `${k}: ${v === null ? 'none' : typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
    .join(' · ');
}

/** Newest version per language + jurisdiction: what the registry shows as that document's current state. */
export function latestPerGroup(versions: LegalRegistryVersion[]): LegalRegistryVersion[] {
  const map = new Map<string, LegalRegistryVersion>();
  for (const v of versions) {
    const key = `${v.locale}|${v.jurisdiction}`;
    const current = map.get(key);
    if (!current || v.versionNo > current.versionNo) map.set(key, v);
  }
  return [...map.values()].sort((a, b) => (a.locale + a.jurisdiction).localeCompare(b.locale + b.jurisdiction));
}
