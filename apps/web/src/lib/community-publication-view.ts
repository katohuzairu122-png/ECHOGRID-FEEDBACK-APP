/**
 * COMMUNITY-SCREEN-WEB-01: view model for the direct-publication states of My Posts. The API owns the decision; this module only
 * maps the server's stable codes to a display state and message keys. It decides nothing and never publishes or approves a post.
 */
export const PUBLICATION_OUTCOMES = ['publish_direct', 'route_to_review', 'correction_required'] as const;
export type PublicationOutcome = (typeof PUBLICATION_OUTCOMES)[number];

export interface PostPublication {
  outcome: PublicationOutcome;
  reasons: string[];
}

export function parsePublication(value: unknown): PostPublication | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (typeof v.outcome !== 'string' || !(PUBLICATION_OUTCOMES as readonly string[]).includes(v.outcome)) return null;
  if (!Array.isArray(v.reasons) || v.reasons.some((r) => typeof r !== 'string')) return null;
  return { outcome: v.outcome as PublicationOutcome, reasons: v.reasons as string[] };
}

export type ReasonGroup = 'content' | 'standing' | 'history' | 'limit' | 'unknown';

const GROUP_OF: Record<string, ReasonGroup> = {
  restricted_subject: 'content', picture_attached: 'content', language_not_covered: 'content', screening_review_required: 'content',
  not_verified: 'standing', verification_expired: 'standing', profile_unpublished: 'standing', business_inactive: 'standing',
  enforcement_level_l1: 'history', publishing_suspended: 'history', resubmission_after_rejection: 'history',
  direct_limit_reached: 'limit', facts_unknown: 'unknown',
};
/** The control being off or no active policy is the ordinary review path, not a "targeted" one. */
const STANDARD_REVIEW = new Set(['control_off', 'policy_inactive']);
const TERMS = 'terms_not_acknowledged';
const GROUP_ORDER: ReasonGroup[] = ['content', 'standing', 'history', 'limit', 'unknown'];

/** Distinct, ordered reason groups for a targeted review. An unrecognised code is shown as "a required check could not be completed". */
export function reasonGroups(reasons: readonly string[]): ReasonGroup[] {
  const found = new Set<ReasonGroup>();
  for (const r of reasons) {
    if (STANDARD_REVIEW.has(r) || r === TERMS) continue;
    found.add(GROUP_OF[r] ?? 'unknown');
  }
  return GROUP_ORDER.filter((g) => found.has(g));
}

export type PublicationView =
  | { kind: 'none' }
  | { kind: 'published' }
  | { kind: 'standard' }
  | { kind: 'targeted'; groups: ReasonGroup[]; terms: boolean }
  | { kind: 'terms' };

/** What to show for a post with this stage and server decision. Only a post the server actually put live is "published". */
export function publicationView(stage: string, publication: PostPublication | null): PublicationView {
  if (stage === 'live' && publication?.outcome === 'publish_direct') return { kind: 'published' };
  if (stage !== 'awaiting_review' || !publication || publication.outcome !== 'route_to_review') return { kind: 'none' };
  const groups = reasonGroups(publication.reasons);
  const terms = publication.reasons.includes(TERMS);
  if (groups.length > 0) return { kind: 'targeted', groups, terms };
  if (terms) return { kind: 'terms' };
  return { kind: 'standard' };
}
