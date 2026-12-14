# MEDIA-02 - Customer and business publishing: findings and activation matrix

Status: development record (2026-12-12). Nothing here activates anything. "UNKNOWN" means the value could not be verified from this session (no read access to the Worker settings of staging or production was available; the Cloudflare tool returned an error for the production Worker). The Owner or the release owner must read the live values.

## 1. MEDIA-02A - why customer publishing may not appear (code-verified; production values unverified)

The customer Community layout showed People, **New post**, Notifications and Journeys only when the notifications unread-count request succeeded (`getUnreadCount().status === 'ready'`). So the composer link was hidden whenever ANY of these held, whether or not posting itself was open:

1. no social control is open (every control is closed by default and is not set in committed config);
2. the notifications service answered an error or a 403 (for example the customer has no verified phone: the notifications route asserts a verified phone);
3. a transient notifications failure.

Posting itself needs `COMMUNITY_CUSTOMER_POSTS_ENABLED` AND `NETWORK_FEED_ENABLED`, plus the customer's phone verification and Community participation requirements. The exact production blocker therefore cannot be named from the repository; the evidence still needed is: the live value of each control below on the production API Worker, and the production migration ledger (expected 162 per the release record, before MEDIA-01).

## 2. MEDIA-02B/C - corrected in this change (development only)

* Each Community section is now derived from its own capability probe (people: profile, New post: own posts, notifications: unread count, journeys: own journeys). A closed control hides only its own section; a 403 (not yet eligible) keeps the section visible so its page can explain; a transient failure never hides a section.
* The Feed now carries a "New post" and "My posts" entry (existing translated labels) while the posting capability exists, so a customer no longer has to pass through People.

## 3. MEDIA-02D/E (development only)

* 02E: customer direct publication on the shared MEDIA-01 screening contract, behind the NEW closed control `COMMUNITY_CUSTOMER_DIRECT_PUBLICATION_ENABLED` (needs `COMMUNITY_CUSTOMER_POSTS_ENABLED` and migration 0165). PASS publishes at once with append-only evidence and no human decider; CORRECTION_REQUIRED and BLOCKED store nothing and answer 422 with the rule codes; REVIEW_REQUIRED uses the existing moderator queue; SCREENING_UNAVAILABLE answers 503 and stores nothing. A customer text may not contain @mentions (the business association stays the explicit `businessId`). Moderator removal, reports, appeals, sanctions and the pending-post limit are unchanged. Database guards bind the evidence to the exact revision text (digest), its author and a still-eligible account; evidence is append-only. Not built: customer images or video and rich formatting (existing media control and the 10-second video decision), customer-specific numeric limits (D5).
* 02D: the existing approved rule stays: posting needs an explicit, discoverable Community profile (opt-in). Nothing is made discoverable automatically and no private identity is copied. The composer now sends a customer with a missing or non-discoverable profile to the profile form (People) instead of showing a form the API would refuse. Reusing the account display name or avatar as a suggestion needs an Owner privacy decision and is open.

## 3b. Not built in this change (open, recorded in the register)

MEDIA-02F business integration (categories, hashtags, mentions, rich text, preview); MEDIA-02G shared editor across the three publishers; actionable "not yet eligible" explanations (need twelve-locale drafts); signed-in browser acceptance of the eight roles. These need Owner decisions D2 to D6 and a customer-side screening contract; none is started.

## 4. Activation matrix

| Control | Purpose | Depends on | Needs migration | Staging | Production | Permission | Owner authorization |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `NETWORK_FEED_ENABLED` | Community Feed and every official post route | none | network (0160 and earlier) | UNKNOWN | true (per release record) | customer session | already open |
| `COMMUNITY_PROFILES_DISCOVERY_ENABLED` | Community profiles and People | Feed | community social tables | UNKNOWN | UNKNOWN | verified phone | yes, per environment |
| `COMMUNITY_CUSTOMER_POSTS_ENABLED` | Customer posts (pre-moderated) | Feed | community customer posts | UNKNOWN | UNKNOWN | verified phone, participation | yes |
| `COMMUNITY_CUSTOMER_DIRECT_PUBLICATION_ENABLED` | Customer direct publication after a screening PASS | customer posts, Feed | 0165 | closed (not set) | closed (not set) | verified phone, discoverable profile | yes |
| `COMMUNITY_CUSTOMER_MEDIA_ENABLED` | Customer post media | Feed, posts | community media | UNKNOWN | UNKNOWN | as posts | yes |
| `COMMUNITY_INTERACTIONS_ENABLED` | Comments and reactions | Feed | community interactions | UNKNOWN | UNKNOWN | as posts | yes |
| `NETWORK_BUSINESS_PUBLISHING_ENABLED` | Business post authoring | Feed | 0160 | UNKNOWN | UNKNOWN | business role permissions | yes |
| `NETWORK_BUSINESS_DISTRIBUTION_ENABLED` | Approved business posts shown to customers | Feed, publishing | 0160 | UNKNOWN | UNKNOWN | customer session | yes |
| `COMMUNITY_SCREENING_ENABLED` | Community rules checker | none | screening tables | UNKNOWN | UNKNOWN | business role permissions | yes |
| `COMMUNITY_DIRECT_PUBLICATION_ENABLED` | Business direct publication | screening, publishing | 0160 | UNKNOWN | UNKNOWN | business role plus approved bundle | yes |
| `COMMUNITY_POST_IMAGES_ENABLED` | Post pictures | publishing | assets | UNKNOWN | UNKNOWN | as posts | yes |
| `NETWORK_OFFICIAL_DIRECT_PUBLISHING_ENABLED` | Official direct publishing (owner and delegates) | Feed, an owner designation | 0163 and 0164 | `true` (Owner instruction 2026-12-14, effective at next staging deploy) | `true` (Owner instruction 2026-12-14, effective at next production deploy) | `network:publish_direct` from owner or delegation | yes, and the owner designation runbook first |
| `COMMUNITY_MEMBERSHIP_PILOT_REQUIRED` | Pilot eligibility for membership | none | pilot events | UNKNOWN | UNKNOWN | pilot grant | yes |
