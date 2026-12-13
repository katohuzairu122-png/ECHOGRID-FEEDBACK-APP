/**
 * The Network Feed feature flag (NETWORK-00 section 6, NT-17). Disabled by default in every environment; ONLY the exact
 * string "true" enables it. Every /network route and every platform moderation route answers a generic 404 when it is
 * off, and the customer Community hides the Feed section.
 */
export function isNetworkFeedEnabled(env: { NETWORK_FEED_ENABLED?: string | undefined }): boolean {
  return env.NETWORK_FEED_ENABLED === 'true';
}

/**
 * BCOMM-03: business publishing is its OWN control, independent of the Feed flag and of every Community enrollment control. Only the exact
 * string "true" opens it; absent, "TRUE", "1" or anything else is closed (fail closed). It gates business post authoring and submission
 * (create, edit, submit, withdraw). Reading a business's OWN historical posts is never gated, so closing it never hides or destroys history.
 */
export function isBusinessPublishingEnabled(env: { NETWORK_BUSINESS_PUBLISHING_ENABLED?: string | undefined }): boolean {
  return env.NETWORK_BUSINESS_PUBLISHING_ENABLED === 'true';
}

/**
 * BCOMM-04: whether APPROVED business posts are shown to customers in the Community Feed and discovery surfaces. Independent of publishing
 * and of the Feed flag (the Feed itself still needs NETWORK_FEED_ENABLED); exact "true" only. Closing it removes business posts from
 * customer reads at once while every post, revision and audit record stays.
 */
/**
 * CP2-05: Community post pictures are their OWN control, independent of publishing, distribution and the Feed. Exact "true" only; absent (the default in every
 * environment, deliberately NOT set in wrangler [vars]) means closed. Closed: no upload or preview route, no picture may be attached to a post, no
 * `imageHandle` in the Feed and no customer image route. Text posts are unaffected. Existing rows and stored objects are never touched by toggling it.
 */
export function isPostImagesEnabled(env: { COMMUNITY_POST_IMAGES_ENABLED?: string | undefined }): boolean {
  return env.COMMUNITY_POST_IMAGES_ENABLED === 'true';
}

export function isBusinessDistributionEnabled(env: { NETWORK_BUSINESS_DISTRIBUTION_ENABLED?: string | undefined }): boolean {
  return env.NETWORK_BUSINESS_DISTRIBUTION_ENABLED === 'true';
}

/**
 * COMMUNITY-SCREEN-01B: the Community Rules Checker (stateless preview and recorded screening decisions) is its OWN control, independent of publishing,
 * distribution, images and the Feed. Exact "true" only; absent (the default everywhere, deliberately NOT set in wrangler [vars]) means closed and every
 * screening route answers the generic 404. It grants no publication authority; direct publication is a separate, later control.
 */
export function isCommunityScreeningEnabled(env: { COMMUNITY_SCREENING_ENABLED?: string | undefined }): boolean {
  return env.COMMUNITY_SCREENING_ENABLED === 'true';
}

/**
 * COMMUNITY-SCREEN-01E: direct publication (an eligible business post goes live without a platform approver) is its OWN control, independent of
 * screening, publishing, distribution, images and the Feed. Exact "true" only; absent (the default everywhere, deliberately NOT set in wrangler [vars])
 * means closed and every submitted post keeps waiting for a platform approver. Even when open, nothing publishes without an active, Owner-approved bundle.
 */
export function isCommunityDirectPublicationEnabled(env: { COMMUNITY_DIRECT_PUBLICATION_ENABLED?: string | undefined }): boolean {
  return env.COMMUNITY_DIRECT_PUBLICATION_ENABLED === 'true';
}

/**
 * MEDIA-01-RBAC-01: official DIRECT publishing (the screened, single-actor route for the verified platform owner and Owner-delegated publishers) is its OWN
 * control, independent of NETWORK_FEED_ENABLED (already open in production) and of business and customer publishing. Exact "true" only; absent (the default
 * everywhere, deliberately NOT set in wrangler [vars]) means closed. Closed: no direct publication; drafts, previews, the two-approver workflow, moderation,
 * existing published posts and every audit record are untouched. Deploying never opens it.
 */
export function isOfficialDirectPublishingEnabled(env: { NETWORK_OFFICIAL_DIRECT_PUBLISHING_ENABLED?: string | undefined }): boolean {
  return env.NETWORK_OFFICIAL_DIRECT_PUBLISHING_ENABLED === 'true';
}
