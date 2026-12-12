import { validateProfileContent, type ProfileContentInput, type ProfileFieldError } from './profile-content';

/**
 * BP-01: the owner-facing publication stage, DERIVED from existing state. Nothing is stored: the persisted
 * `publicationState` (unpublished | published | suspended | withdrawn) and the open revision remain the only sources of truth.
 *
 * - restricted: suspended by the platform (the existing suspension; only a platform action lifts it).
 * - published: live and publicly discoverable (an open update does not hide the live version).
 * - unpublished: withdrawn by the owner; republishing keeps the already approved revision.
 * - draft: nothing saved yet.
 * - incomplete: an open draft that does not yet meet the submission rules (`missing` lists each field and rule).
 * - ready_to_publish: an open draft that meets the submission rules (`pendingReview` is true once it was sent for review).
 */
export const PROFILE_STAGES = ['draft', 'incomplete', 'ready_to_publish', 'published', 'unpublished', 'restricted'] as const;
export type ProfileStage = (typeof PROFILE_STAGES)[number];

export type ProfileReadiness = {
  stage: ProfileStage;
  pendingReview: boolean;
  /** Field and rule names only (the same codes the submit endpoint reports); never content. */
  missing: ProfileFieldError[];
};

export type ReadinessInput = {
  publicationState: 'unpublished' | 'published' | 'suspended' | 'withdrawn';
  hasCategory: boolean;
  defaultLocale: string;
  open: { status: 'draft' | 'submitted'; input: ProfileContentInput } | null;
};

export function deriveProfileReadiness(input: ReadinessInput): ProfileReadiness {
  const pendingReview = input.open?.status === 'submitted';
  if (input.publicationState === 'suspended') return { stage: 'restricted', pendingReview, missing: [] };
  if (input.publicationState === 'published') return { stage: 'published', pendingReview, missing: [] };

  const missing: ProfileFieldError[] = [];
  if (!input.hasCategory) missing.push({ field: 'category', rule: 'required' });
  if (input.open) {
    const checked = validateProfileContent(input.open.input, { requireComplete: true, defaultLocale: input.defaultLocale });
    if (!checked.ok) missing.push(...checked.errors);
  }

  if (input.open) {
    return { stage: missing.length === 0 ? 'ready_to_publish' : 'incomplete', pendingReview, missing };
  }
  return { stage: input.publicationState === 'withdrawn' ? 'unpublished' : 'draft', pendingReview: false, missing: input.publicationState === 'withdrawn' ? [] : missing };
}
