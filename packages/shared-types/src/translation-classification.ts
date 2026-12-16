import { BATCH_2_DRAFT_LOCALES, getLocaleLinguisticBasis, getReviewedLocaleRevision, type PriorityLocale } from './locale-registry';

/**
 * I18N-GOV-02A/B. The assurance class of a released interface translation, derived ONLY from recorded evidence bound to the exact catalogue revision.
 * A class is never assigned by hand and never exceeds its evidence: with no record the class stays AI_TRANSLATED, and a stale revision counts for nothing.
 *
 *   AI_TRANSLATED           machine-drafted and released (including the Owner's recorded unreviewed activation of 15 Dec 2026).
 *   AI_VALIDATED            an AI-assisted validation record covering every required area, with no open finding, for this exact revision.
 *                           It is NOT a native-speaker certification and never lifts a language above this class by itself being called a review.
 *   COMMUNITY_REVIEWED      a community review record by enough distinct reviewers for this exact revision.
 *   PROFESSIONALLY_REVIEWED the existing qualified-review linguistic evidence (a reviewer, evidence and the exact revision).
 *
 * Legal, privacy, consent, financial and contractual text is OUTSIDE this classification (see `isGovernedLegalNamespace`).
 */
export const TRANSLATION_CLASSES = ['AI_TRANSLATED', 'AI_VALIDATED', 'COMMUNITY_REVIEWED', 'PROFESSIONALLY_REVIEWED'] as const;
export type TranslationClass = (typeof TRANSLATION_CLASSES)[number];

/** Every area an AI-assisted validation must cover (02B). */
export const AI_VALIDATION_AREAS = ['accuracy', 'grammar', 'placeholders', 'plurals', 'currency-date-number-formats', 'rtl', 'financial-and-security-wording'] as const;
export type AiValidationArea = (typeof AI_VALIDATION_AREAS)[number];

export interface AiValidationRecord {
  locale: PriorityLocale;
  /** Exact catalogue revision (sha256:...) that was validated. */
  revision: string;
  /** The named model or tool and version that performed the validation. */
  validator: string;
  performedAt: string;
  areas: readonly AiValidationArea[];
  /** Findings still open; must be zero for the record to count. */
  openFindings: number;
  evidence: string;
  /** Always literally true: the record states it is not a native-speaker certification. */
  notNativeSpeakerCertification: true;
}

/**
 * ENGINEERING DEFAULT awaiting the Owner's confirmation: the number of distinct community reviewers whose agreement a COMMUNITY_REVIEWED class needs.
 * The directive does not state a number; none is invented as policy, and the value is exported so the Owner can change it.
 */
export const COMMUNITY_MIN_DISTINCT_REVIEWERS = 2;

export interface CommunityReviewRecord {
  locale: PriorityLocale;
  revision: string;
  distinctReviewers: number;
  evidence: string;
}

/** Recorded evidence. Both lists are EMPTY: no AI-assisted validation or community review has been performed or recorded. */
export const AI_VALIDATION_RECORDS: readonly AiValidationRecord[] = Object.freeze([]);
export const COMMUNITY_REVIEW_RECORDS: readonly CommunityReviewRecord[] = Object.freeze([]);

const present = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const SHA = /^sha256:[a-f0-9]{64}$/;

export function isValidAiValidation(record: AiValidationRecord, revision: string): boolean {
  return record.revision === revision && SHA.test(record.revision) && present(record.validator) && present(record.evidence) && present(record.performedAt)
    && record.openFindings === 0 && record.notNativeSpeakerCertification === true
    && AI_VALIDATION_AREAS.every((area) => record.areas.includes(area));
}

export function isValidCommunityReview(record: CommunityReviewRecord, revision: string): boolean {
  return record.revision === revision && SHA.test(record.revision) && present(record.evidence)
    && Number.isInteger(record.distinctReviewers) && record.distinctReviewers >= COMMUNITY_MIN_DISTINCT_REVIEWERS;
}

export interface TranslationClassification { locale: PriorityLocale; revision: string; class: TranslationClass; basis: string }

/**
 * The class of a released priority locale, or null when it is not released (no evidence at all). Highest class with valid, revision-matching evidence wins;
 * the unreviewed Owner waiver is never counted as a review.
 */
export function classifyTranslation(
  locale: PriorityLocale,
  evidence: { aiValidations?: readonly AiValidationRecord[]; communityReviews?: readonly CommunityReviewRecord[] } = {},
): TranslationClassification | null {
  const basis = getLocaleLinguisticBasis(locale);
  const revision = getReviewedLocaleRevision(locale);
  if (basis === 'none' || !revision) return null;
  if (basis === 'qualified-review') return { locale, revision, class: 'PROFESSIONALLY_REVIEWED', basis: 'qualified linguistic review recorded for this revision' };
  const community = (evidence.communityReviews ?? COMMUNITY_REVIEW_RECORDS).some((r) => r.locale === locale && isValidCommunityReview(r, revision));
  if (community) return { locale, revision, class: 'COMMUNITY_REVIEWED', basis: 'community review recorded for this revision' };
  const ai = (evidence.aiValidations ?? AI_VALIDATION_RECORDS).some((r) => r.locale === locale && isValidAiValidation(r, revision));
  if (ai) return { locale, revision, class: 'AI_VALIDATED', basis: 'AI-assisted validation recorded for this revision (not a native-speaker certification)' };
  return { locale, revision, class: 'AI_TRANSLATED', basis: 'machine-drafted; released by recorded Owner decision without linguistic review' };
}

export const classifyAllPriorityLocales = (evidence: Parameters<typeof classifyTranslation>[1] = {}): TranslationClassification[] =>
  BATCH_2_DRAFT_LOCALES.map((l) => classifyTranslation(l, evidence)).filter((c): c is TranslationClassification => c !== null);

/**
 * 02G. Legal, privacy, consent, financial and contractual copy never takes its assurance from this classification: it stays on the governing locales
 * (see `resolveExistingContentLocale`) and its own review process.
 */
const GOVERNED_LEGAL_NAMESPACES: ReadonlySet<string> = new Set(['legal', 'privacy', 'consent', 'billing', 'contracts']);
export const isGovernedLegalNamespace = (namespace: string): boolean => GOVERNED_LEGAL_NAMESPACES.has(namespace.split('.')[0] ?? '');
