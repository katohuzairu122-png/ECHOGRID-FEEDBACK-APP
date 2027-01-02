import 'server-only';
import { isBusinessPostCategory } from '@echo-grid-feedback/shared-types';
import { ApiError, apiFetch } from './api-client';
import { parsePublication, type PostPublication } from './community-publication-view';

/**
 * BCOMM-03: the business's own Community posts, read from the API. The server owns every rule (permission, tenancy, moderation state); this
 * parser accepts only the documented shape and treats anything else as unavailable. A 403 means the user may see the Community hub but not
 * manage posts, and is shown as such rather than as an error.
 */
export const POST_STAGES = ['draft', 'awaiting_review', 'rejected', 'live', 'suspended', 'archived'] as const;
export type PostStage = (typeof POST_STAGES)[number];

export interface BusinessPost {
  handle: string;
  stage: PostStage;
  latestRevisionNo: number;
  reasonCode: string | null;
  /** MEDIA-02F: optional headline and category identifier (null for history that predates them). */
  title: string | null;
  category: string | null;
  body: string;
  linkUrl: string | null;
  contentLocale: string;
  /** The attached picture (a registry asset id), or null. Shown through the same-origin preview route, never by URL from the API. */
  imageAssetId: string | null;
  publishedAt: string | null;
  createdAt: string;
  /** OPS-COR-01B: the 24-hour editing period, always computed by the server from the ORIGINAL publication time. */
  editableUntil: string | null;
  editRemainingSeconds: number;
  editable: boolean;
  canArchive: boolean;
  canRestore: boolean;
  /** The server's publication decision (codes only), or null when none was recorded or the API predates it. */
  publication: PostPublication | null;
}

export type BusinessPosts = { state: 'ready'; posts: BusinessPost[] } | { state: 'forbidden' } | { state: 'unavailable' };

const HANDLE = /^[A-Za-z0-9_-]{22}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const str = (v: unknown): v is string => typeof v === 'string';

export function parseBusinessPost(value: unknown): BusinessPost | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (!str(v.handle) || !HANDLE.test(v.handle)) return null;
  if (!str(v.stage) || !(POST_STAGES as readonly string[]).includes(v.stage)) return null;
  if (!str(v.body) || !str(v.contentLocale) || !str(v.createdAt)) return null;
  if (typeof v.latestRevisionNo !== 'number' || !Number.isInteger(v.latestRevisionNo) || v.latestRevisionNo < 1) return null;
  if (v.linkUrl !== null && !str(v.linkUrl)) return null;
  const title = v.title ?? null; const category = v.category ?? null; // older API responses carry neither
  if (title !== null && (!str(title) || [...title].length > 120)) return null;
  if (category !== null && !isBusinessPostCategory(category)) return null;
  const image = v.imageAssetId ?? null; // older API responses carry no image field
  if (image !== null && (!str(image) || !UUID.test(image))) return null;
  if (v.reasonCode !== null && !str(v.reasonCode)) return null;
  if (v.publishedAt !== null && !str(v.publishedAt)) return null;
  // Older API responses carry no lifecycle fields: fall back to what the stage allows, never to "unlimited editing time".
  const until = v.editableUntil ?? null;
  if (until !== null && !str(until)) return null;
  const remaining = typeof v.editRemainingSeconds === 'number' && Number.isFinite(v.editRemainingSeconds) ? Math.max(0, Math.floor(v.editRemainingSeconds)) : 0;
  return {
    editableUntil: until as string | null, editRemainingSeconds: remaining,
    editable: typeof v.editable === 'boolean' ? v.editable : v.stage === 'draft' || v.stage === 'rejected',
    canArchive: typeof v.canArchive === 'boolean' ? v.canArchive : v.stage === 'live',
    canRestore: typeof v.canRestore === 'boolean' ? v.canRestore : false,
    handle: v.handle, stage: v.stage as PostStage, latestRevisionNo: v.latestRevisionNo, reasonCode: v.reasonCode as string | null, title: title as string | null, category: category as string | null,
    body: v.body, linkUrl: v.linkUrl as string | null, contentLocale: v.contentLocale, imageAssetId: image as string | null, publishedAt: v.publishedAt as string | null, createdAt: v.createdAt,
    publication: parsePublication(v.publication),
  };
}

export function parseBusinessPosts(value: unknown): BusinessPosts {
  if (!Array.isArray(value)) return { state: 'unavailable' };
  const posts = value.map(parseBusinessPost);
  if (posts.some((p) => p === null)) return { state: 'unavailable' };
  return { state: 'ready', posts: posts as BusinessPost[] };
}

export async function getBusinessPosts(businessId: string): Promise<BusinessPosts> {
  try {
    return parseBusinessPosts(await apiFetch<unknown>('/network/business-posts', { businessId }));
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return { state: 'forbidden' };
    return { state: 'unavailable' };
  }
}

/** Why a business can or cannot prepare / submit posts. Community reads the PUBLIC PROFILE state only; Business Network (B2B) terms are separate. */
export interface PostEligibility {
  businessActive: boolean;
  publicationState: 'none' | 'unpublished' | 'published' | 'withdrawn' | 'suspended';
  profilePublished: boolean;
  canPrepareDrafts: boolean;
  canSubmit: boolean;
  missing: ('business_active' | 'profile_published' | 'paid_plan')[];
  /** TSL-COMMUNITY-ACCESS-R01: the active self-service policy needs a paid plan this business does not hold (no plan detail is sent). */
  planRequired?: boolean;
  /** MEDIA-FINAL-01C: derived by the API, never by the page. Absent only when talking to an older API. */
  state?: 'eligible' | 'missing_requirements' | 'pending_review' | 'restricted';
  /** MEDIA-FINAL-01A: the business's authoritative publisher identity. */
  identity?: { logoAssetId: string | null; verified: boolean };
}

const STATES = ['none', 'unpublished', 'published', 'withdrawn', 'suspended'];

export function parsePostEligibility(value: unknown): PostEligibility | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (typeof v.businessActive !== 'boolean' || typeof v.profilePublished !== 'boolean' || typeof v.canPrepareDrafts !== 'boolean' || typeof v.canSubmit !== 'boolean') return null;
  if (typeof v.publicationState !== 'string' || !STATES.includes(v.publicationState)) return null;
  if (!Array.isArray(v.missing) || v.missing.some((m) => m !== 'business_active' && m !== 'profile_published' && m !== 'paid_plan')) return null;
  const state = typeof v.state === 'string' && ['eligible', 'missing_requirements', 'pending_review', 'restricted'].includes(v.state) ? v.state : undefined;
  const id = v.identity as { logoAssetId?: unknown; verified?: unknown } | undefined;
  const identity = id && typeof id.verified === 'boolean' && (id.logoAssetId === null || typeof id.logoAssetId === 'string') ? { logoAssetId: id.logoAssetId as string | null, verified: id.verified } : undefined;
  return { ...(v as unknown as PostEligibility), state, identity } as PostEligibility;
}

export async function getPostEligibility(businessId: string): Promise<PostEligibility | null> {
  try {
    return parsePostEligibility(await apiFetch<unknown>('/network/business-posts/eligibility', { businessId }));
  } catch {
    return null;
  }
}

/** BP-03: counts of the business's own posts by stage, for the unified publishing overview. Counts only; no content. */
export function summarisePosts(posts: readonly Pick<BusinessPost, 'stage'>[]): Record<PostStage, number> & { total: number } {
  const counts = { draft: 0, awaiting_review: 0, live: 0, rejected: 0, suspended: 0, archived: 0, total: posts.length } as Record<PostStage, number> & { total: number };
  for (const p of posts) counts[p.stage] = (counts[p.stage] ?? 0) + 1;
  return counts;
}

/**
 * MEDIA-FINAL-01C (MEDIA-D4): the single presentation state of a business's publishing eligibility. The ELIGIBILITY itself is derived by the API
 * (`state`, from the business, its public profile and its review queue); the only input added here is the server-reported rollout (is publishing open
 * at all under current policy). The page never grants permission: it only chooses which explanation to show. Unknown or missing server data resolves to
 * the cautious `unavailable`, never to `eligible`.
 */
export type EligibilityView = 'eligible' | 'missing_requirements' | 'pending_review' | 'restricted' | 'unavailable';
export function deriveEligibilityView(eligibility: PostEligibility | null, publishingOpen: boolean): EligibilityView {
  if (!eligibility || !eligibility.state) return 'unavailable';
  if (eligibility.state === 'restricted') return 'restricted';
  if (!publishingOpen) return 'unavailable';
  return eligibility.state;
}
