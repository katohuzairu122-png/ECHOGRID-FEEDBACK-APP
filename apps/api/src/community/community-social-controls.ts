/**
 * COM-LIVE-01: independent controls for the controlled social network. Each capability has its OWN switch; none is derived from another social switch and
 * NETWORK_FEED_ENABLED is never the sole authorization for new social functionality. Every control is disabled unless it is exactly the string "true" (fail closed:
 * absent, "TRUE", "1" or anything else is off), is not set in any committed Worker config or workflow, and is turned on only by an authorized activation.
 *
 * Surfaces that live INSIDE the Community feed (profiles, discovery, following, posts, interactions, media) additionally require the Feed itself, so a social
 * control can never expose the feed on its own. Reviews and platform feedback are not feed surfaces and need only their own control.
 * Closing a control hides the capability at once and never deletes any record. Customer-to-customer private messaging has NO control: it is permanently prohibited
 * (COM-LIVE-22) and no switch, flag or configuration can open it.
 */
export const COMMUNITY_SOCIAL_CONTROLS = [
  { key: 'COMMUNITY_PROFILES_DISCOVERY_ENABLED', area: 'profiles_discovery', feed: true },
  { key: 'COMMUNITY_CUSTOMER_FOLLOWING_ENABLED', area: 'customer_following', feed: true },
  { key: 'COMMUNITY_CUSTOMER_POSTS_ENABLED', area: 'customer_posts', feed: true },
  { key: 'COMMUNITY_INTERACTIONS_ENABLED', area: 'interactions', feed: true },
  { key: 'COMMUNITY_REVIEWS_ENABLED', area: 'reviews', feed: false },
  { key: 'COMMUNITY_CUSTOMER_MEDIA_ENABLED', area: 'customer_media', feed: true },
  { key: 'COMMUNITY_PLATFORM_FEEDBACK_ENABLED', area: 'platform_feedback', feed: false },
] as const;

export type CommunitySocialControlKey = (typeof COMMUNITY_SOCIAL_CONTROLS)[number]['key'];
export type CommunitySocialArea = (typeof COMMUNITY_SOCIAL_CONTROLS)[number]['area'];

/** The environment shape: each control plus the Feed switch (all optional strings; nothing is required to be present). */
export type CommunitySocialEnv = { NETWORK_FEED_ENABLED?: string | undefined } & { [K in CommunitySocialControlKey]?: string | undefined };

/** Exact "true" only. */
const on = (value: string | undefined): boolean => value === 'true';

/** Whether this social capability is open. Its own control must be on; feed surfaces also need the Feed. */
export function isCommunitySocialEnabled(env: CommunitySocialEnv, area: CommunitySocialArea): boolean {
  const control = COMMUNITY_SOCIAL_CONTROLS.find((c) => c.area === area);
  if (!control) return false;
  if (!on(env[control.key])) return false;
  return control.feed ? on(env.NETWORK_FEED_ENABLED) : true;
}

/** A read-only summary of every capability, for status endpoints and tests. Never includes any secret. */
export function communitySocialStatus(env: CommunitySocialEnv): Record<CommunitySocialArea, boolean> {
  return Object.fromEntries(COMMUNITY_SOCIAL_CONTROLS.map((c) => [c.area, isCommunitySocialEnabled(env, c.area)])) as Record<CommunitySocialArea, boolean>;
}

/**
 * MEDIA-02E: customer DIRECT publication (a screened post goes live without a moderator) is its OWN control, independent of the posts control and the Feed, and closed
 * by default. Exact "true" only, and only while customer posts themselves are open. Closed: every post waits for a moderator exactly as before.
 */
export function isCustomerDirectPublicationEnabled(env: CommunitySocialEnv & { COMMUNITY_CUSTOMER_DIRECT_PUBLICATION_ENABLED?: string | undefined }): boolean {
  return on(env.COMMUNITY_CUSTOMER_DIRECT_PUBLICATION_ENABLED) && isCommunitySocialEnabled(env, 'customer_posts');
}
