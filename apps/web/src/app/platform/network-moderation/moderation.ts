import type { CurrentUserDto } from '@echo-grid-feedback/shared-types';

export const moderationPath = '/platform/network-moderation';

export const locales = ['en', 'fr', 'es', 'ar'] as const;
export const reasons = [
  'hate_or_harassment',
  'threats',
  'sexual_content',
  'illegal_goods_services',
  'fraud_or_scam',
  'impersonation',
  'personal_data',
  'misleading_claim',
  'competitor_disparagement',
  'unsafe_link',
  'spam_or_duplicate',
] as const;
export const postOperations = ['suspend', 'lift', 'withdraw', 'pin', 'unpin'] as const;

export function canModerate(user: Pick<CurrentUserDto, 'platformRole' | 'impersonatedBy'> | null) {
  return user?.platformRole === 'admin' && user.impersonatedBy === null;
}

/** MEDIA-01-RBAC-01: any signed-in platform staff account (not impersonated) may OPEN the official-media screens; what each may do is decided by the API from the verified owner or an Owner delegation, never here. */
export function canUsePlatform(user: Pick<CurrentUserDto, 'platformRole' | 'impersonatedBy'> | null) {
  return user?.platformRole != null && user.impersonatedBy === null;
}

export interface PendingRevision {
  revisionId: string;
  postHandle: string;
  revisionNo: number;
  body: string;
  linkUrl: string | null;
  contentLocale: string;
  submittedAt: string | null;
  approvals: number;
  /** Approvals needed to publish (1 for a business post, 2 for an official post). Older API responses omit it. */
  requiredApprovals?: number;
  /** The attached picture of the revision (registry asset id), or null/absent. Bytes come from the moderator image route. */
  imageAssetId?: string | null;
  officialMedia?: { id: string; contentType: string };
}

export interface PostState {
  handle: string;
  state: 'unpublished' | 'published' | 'suspended' | 'withdrawn';
  pinned: boolean;
  expiresAt: string | null;
}

export interface ModerationResult {
  error?: string;
  notice?: string;
  handle?: string;
  post?: PostState;
}
