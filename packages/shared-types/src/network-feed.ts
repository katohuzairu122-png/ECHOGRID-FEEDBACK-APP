import { z } from 'zod';
import { NETWORK_DRAFT_HANDLE } from './network-drafts';
import { BUSINESS_POST_CATEGORIES } from './network-categories';

/** Read-only Feed contract. `customer_post` items (COM-LIVE-04) exist only while the customer-posts control is open and only for approved posts of discoverable, active, unblocked authors. `business_post` items exist only while business distribution is open (BCOMM-04) and the business is published and active. */
export const NETWORK_FEED_CONTENT_CLASSES = ['official', 'business_post', 'customer_post'] as const;
export const NETWORK_FEED_MAX_LIMIT = 50;
export const NETWORK_FEED_CURSOR = /^[A-Za-z0-9_-]{1,200}$/;
const httpsUrl = z.url({ protocol: /^https$/ });

export const networkFeedItemSchema = z.object({
  handle: z.string().regex(NETWORK_DRAFT_HANDLE),
  contentClass: z.enum(NETWORK_FEED_CONTENT_CLASSES),
  businessName: z.string().nullable(),
  /** BCOMM-04: the published profile's opaque handle for a business post (null for official). Never an internal id. */
  businessHandle: z.string().regex(NETWORK_DRAFT_HANDLE).nullable().optional(),
  /** COM-LIVE-04: for a customer post only. The author's opaque customer id is used to open the Community profile; never contact data. */
  authorId: z.string().uuid().nullable().optional(),
  authorName: z.string().nullable().optional(),
  postKind: z.enum(['status', 'purchase_experience', 'recommendation', 'loyalty_journey']).nullable().optional(),
  /** COM-LIVE-05: customer posts only. Derived from the authoritative like rows; never from business engagement events. */
  likeCount: z.number().int().min(0).nullable().optional(),
  viewerLiked: z.boolean().nullable().optional(),
  /** COM-LIVE-06: comments and replies this viewer can see on a customer post (derived). */
  commentCount: z.number().int().min(0).nullable().optional(),
  /** COM-LIVE-07: reshares this viewer can see of the post (derived), and, on a reshare entry, who shared it. Never a private recipient. */
  shareCount: z.number().int().min(0).nullable().optional(),
  /** COMMUNITY-FINAL-01: whether this viewer has reshared the post, so the control can undo it. Derived from the viewer's own reshare row. */
  viewerShared: z.boolean().nullable().optional(),
  /** COM-LIVE-09: handle of the post's approved image; fetch it from /community/media/:handle/content. Absent when the post has none. */
  mediaHandle: z.string().regex(/^[A-Za-z0-9_-]{22}$/).optional(),
  /** CP2-03: a business post whose approved live revision has a picture. Equal to the post handle; fetch the bytes from /network/post-images/:handle/content, which re-checks visibility on every request. Absent for text-only posts. */
  imageHandle: z.string().regex(NETWORK_DRAFT_HANDLE).optional(),
  officialMedia: z.object({ id: z.string().uuid(), contentType: z.enum(['image/png','image/jpeg','image/webp','video/mp4']) }).optional(),
  sharedById: z.string().uuid().nullable().optional(),
  sharedByName: z.string().nullable().optional(),
  /** MEDIA-02F: the business post's category identifier (a label only). Absent for official and customer items and for untitled or uncategorised history. */
  category: z.enum(BUSINESS_POST_CATEGORIES).optional(),
  /** MEDIA-FINAL-01A: a business post's authoritative identity. The logo is the published profile's ready logo asset id (opaque; the web resolves it only when public media is bound). `businessVerified` is present ONLY while the platform verification is current; it is never inferred from payment, plan or profile completeness. */
  businessLogoAssetId: z.string().uuid().optional(),
  businessVerified: z.literal(true).optional(),
  /** MEDIA-01: official headline; MEDIA-02F: also an optional business headline. */
  title: z.string().max(120).nullable().optional(),
  /** MEDIA-01: resolved, currently PUBLISHED businesses named with @ in an official post: public url name, opaque profile handle and display name only. Anything else stays plain text. */
  mentions: z.array(z.object({ slug: z.string().max(60), handle: z.string().regex(NETWORK_DRAFT_HANDLE), name: z.string().max(200) })).max(5).optional(),
  body: z.string().min(1).max(4000),
  // Validate without normalizing the already published string.
  linkUrl: z
    .string()
    .refine((value) => httpsUrl.safeParse(value).success)
    .nullable(),
  contentLocale: z.string(),
  publishedAt: z.string().refine((value) => !Number.isNaN(Date.parse(value))),
});

/** Closed projection, bounded page and opaque cursor. Unknown fields are stripped, never forwarded. */
export const networkFeedPageSchema = z.object({
  items: z.array(networkFeedItemSchema).max(NETWORK_FEED_MAX_LIMIT),
  nextCursor: z.string().regex(NETWORK_FEED_CURSOR).nullable(),
});

export type NetworkFeedItemDto = z.infer<typeof networkFeedItemSchema>;
export type NetworkFeedPageDto = z.infer<typeof networkFeedPageSchema>;
