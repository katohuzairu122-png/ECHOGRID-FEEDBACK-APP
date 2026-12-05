# B2B-EXT and COM-LIVE — reconciliation, roadmap registration and policy amendments (2026-12-05)

Status: ROADMAP REGISTRATION + AMENDMENT PROPOSALS. No code, migration, flag or deployment. Baseline: `main` 93d599e (production deployed, ledger 137).
Identifier check: `B2B-EXT-*` and `COM-LIVE-*` appear nowhere in the repository before this document (no collision with BCOMM, NETWORK, BDPN, SPLIT-09, CCP, LP, TB identifiers).

## A. Existing architecture (verified in code and schema)
| Area | Exists | Evidence |
|---|---|---|
| B2B participation, terms, verification gate | complete, fail-closed | `b2b-participation.service.ts`, `b2b-verification.ts` |
| B2B discovery directory + search by name/category/location | exists (profile based) | `b2b-discovery.service.ts`, `GET /b2b/directory` |
| Single business profile (BDPN) with taxonomy, locations, translations | exists | `business_public_profiles`, `business_profile_revisions`, `business_categories` |
| Partnership requests and partnership-scoped messaging | exists; messages need an ACTIVE partnership | `b2b_messages.partnership_id` |
| B2B abuse reports, moderation service, notifications (in-app) | exists for B2B | `b2b_abuse_reports`, `b2b-moderation.service.ts` |
| Community membership/consent, Community feed (read), follows, engagement events | exists | `community/*`, `network_follows`, `network_engagement_events` |
| Network posts | content classes `official` and `business` only; revisions, pre-moderation, two-approver official posts, reason-code list | `network_posts`, migration 0077 triggers |
| Feedback/survey engine (business-targeted), loyalty/purchase authority | exists | `feedback/*`, `surveys/*`, `loyalty_transactions.type='purchase'`, `loyalty_purchase_events` |
| Business assets (OD-34/37), subscription and entitlement gate (CONT-19) | exists | `business_assets`, `entitlements/*` |
| Customer posts, comments, replies, reactions, user blocking, reviews, business responses | **missing** | no schema |
| Catalogue listings (products, materials, services, procurement), commercial contact cards, pre-partnership inquiries, commercial inbox | **missing** | no schema |
| Platform satisfaction (Tentaship-level) | **missing** (feedback is per business) | |

## B. Confirmed production accessibility blockers (see B2B_PROD_REPAIR_DIAGNOSIS_2026-12-05.md, PR #771)
No `b2b:*` permission rows in the production catalog; 0 B2B terms versions; 0 verified businesses. Entitlement enforcement is ON; trialing subscriptions count as "none".

## C. Registered workstreams
**B2B-EXT** (commercial discovery and communication): 01 discoverability controls and commercial profile fields (extends BDPN profile) · 02 commercial taxonomy (products, materials, services) · 03 catalogue listings (offered, required, services, procurement) · 04 commercial search · 05 published contact cards · 06 pre-partnership inquiry lifecycle · 07 commercial inbox · 08 B2B/inquiry moderation, reporting and blocking · 09 entitlement integration and locked-feature display · 10 acceptance (security, i18n/RTL, performance, hosted CI).

**COM-LIVE** (live Community): 01 governance amendments and independent controls · 02 customer post model (new content class, revisions, moderation states) · 03 Create Post interface · 04 feed composition (official, business, customer, review) · 05 reactions and likes · 06 comments and replies · 07 edit, delete, permitted share · 08 reporting, user blocking, moderation queue, appeals · 09 image upload and validation (asset infrastructure) · 10 verified purchase review (server eligibility, one per purchase event) · 11 business response to reviews · 12 platform satisfaction (reuses the feedback/survey engine, private by default) · 13 loyalty journeys (consented, from authoritative achievements) · 14 acceptance (account deletion, i18n/RTL, performance, hosted CI).

## D. Frozen policies requiring explicit Owner amendment before implementation
| # | Frozen policy | Conflict with the new direction | Proposed amendment |
|---|---|---|---|
| A1 | S9-D8 "no media in v1" | listings and posts with images | Allow approved images through the existing asset registry only (no external URLs), after moderation |
| A2 | S9-D5/D7 messaging only inside an active partnership | pre-partnership inquiries | Add a separate inquiry lifecycle (open, replied, closed, blocked); an inquiry never creates a partnership; partnership messaging unchanged |
| A3 | BDPN profile excludes personal contact data | contact cards | Business-published, per-field opt-in commercial contact fields; never account/registration data; revocable, history keeps the snapshot sent |
| A4 | S9-D11 B2B participation independent of plan | commercial entitlements | Keep participation universal; gate only the new paid commercial capabilities through the existing entitlement gate; no price, allowance or plan invented here |
| A5 | NETWORK-00 content classes `official`, `business` | customer content | Add content classes for customer posts, with their OWN independent controls and pre- or post-moderation decision; never reuse `NETWORK_FEED_ENABLED` |
| A6 | NETWORK moderation reason list, no user blocking | Community safety | Add comment/review/inquiry report targets and a customer-level block |
| A7 | Reviews do not exist | verified purchase reviews | Eligibility = authoritative `purchase` loyalty event for that business, one review per purchase event; QR scan or membership never qualifies |

## E. Proposed independent controls (all default off, own switch each)
`COMMUNITY_CUSTOMER_POSTS_ENABLED`, `COMMUNITY_INTERACTIONS_ENABLED`, `COMMUNITY_REVIEWS_ENABLED`, `COMMUNITY_PLATFORM_FEEDBACK_ENABLED`, `B2B_CATALOGUE_ENABLED`, `B2B_INQUIRIES_ENABLED`. None reuses an unrelated flag. Production activation stays a separate Owner instruction. NOTE: the Owner has previously authorized activating all existing controls in staging and production; these new ones are not yet implemented and are NOT activated.

## F. Sequencing and what needs a shared-database migration (separate approval)
Every item below the line needs new tables, so none starts before the amendments are approved and each migration is approved separately.
1. COM-LIVE-01 / B2B-EXT-09 (governance, flag scaffolding, entitlement read model and the locked faint menu) — no migration; can start on approval of A4.
2. B2B-EXT-01..05, then 06..08 (migrations).
3. COM-LIVE-02..09, then 10..13 (migrations), then both acceptance blocks.

## G. Owner decisions required
Approve or amend A1–A7; moderation model for customer posts (pre- vs post-moderation); minimum review text length and image count; appeal procedure owner; retention of posts and reviews on account deletion; paid-feature list and trial treatment (previous message).

## H. Additional Owner directive 2026-12-05 — controlled social engagement network (COM-LIVE-15..23)
Identifier check: COM-LIVE-15..23 are unused. The Community is a **controlled social engagement network**: customers may follow customers and businesses, like, comment, reply to public comments and share eligible content. **Customer-to-customer private messaging is prohibited** (standing restriction, COM-LIVE-22).

### Reconciliation (verified)
| Capability | State |
|---|---|
| All updates / Following filter on the Community feed | exists (`community-feed.ts` `filter: 'all' \| 'following'`; web `filterAll` / `following`) |
| Follow relationships | exists for **customer -> business only** (`network_follows`, PK customer+business, cascade on customer deletion, thresholded counts) |
| Customer -> customer follow, customer Community profiles, discoverability preferences, discovery search | **missing** |
| Likes/reactions, comments, replies, sharing, customer blocking | **missing** (see section A) |
| Messaging | customer messaging is business-to-customer only (`/messaging/me/conversations/:businessId`); B2B partnership messaging (`b2b_messages`) is separate; platform messaging policy exists |
| Reporting and moderation reason codes, consent, account deletion cascade | exist for business and official posts; to extend to comments and customer content |

### Registered
| ID | Requirement | Migration |
|---|---|---|
| COM-LIVE-15 | Discover destination (customers and businesses), search, pagination, follow suggestions, privacy filters | yes (discoverability preference) |
| COM-LIVE-16 | Limited customer Community profile (display name, image, short bio, posts, reviews, shared journeys, counts, follow control; no contact data, no Message button) | yes |
| COM-LIVE-17 | Follow and unfollow (customer->customer added; no self-follow, no duplicates, blocks and suspension respected; following never grants messaging) | yes |
| COM-LIVE-18 | Following feed driven by authoritative relationships, real empty state with a Discover action, no fabricated content | no (uses 17) |
| COM-LIVE-19 | Likes and engagement counters (one like per customer per post, server-derived counts) | yes |
| COM-LIVE-20 | Controlled sharing that preserves the original content's visibility | yes |
| COM-LIVE-21 | Privacy and customer blocking (blocked pairs invisible to each other in feed, profile, discovery and comments) | yes |
| COM-LIVE-22 | **Customer private messaging prohibition (standing restriction)** | none |
| COM-LIVE-23 | Integrated social interaction acceptance | none |

### COM-LIVE-22 — implemented in this change (no migration, no behaviour change)
`apps/api/src/community/customer-private-messaging-prohibition.test.ts` (7 static guards, fail-closed, files only): a conversation is exactly one business and one customer; no table models customer direct messages, threads, group chats, message requests or friends; customer messaging routes only address `/conversations/:businessId`; no API mount or route path exposes direct messages, a customer inbox or contact discovery; the web app has no customer inbox or direct-message destination under loyalty or Community; follow and post schemas carry no messaging-permission fields; the authorized channels (B2B messaging, business-customer messaging, platform messaging policy) are asserted to still exist. Mutation-checked: adding a second customer participant column or a customer-addressed route makes the guards fail. Enforcement is structural (schema and routes), not interface-level.

### Standing rule for all COM-LIVE work
Follow, like, comment, reply, share and profile APIs must never return a customer's email, telephone, credentials, purchase records or private loyalty balance; notifications about interactions are in-app and never open a conversation; a comment reply is a public thread entry, never a private conversation.

### Remaining Owner decisions
Customer discoverability default (recommended: opt-in, hidden by default); whether follows between customers are mutual or one-way (recommended one-way, no approval); biography length and profile image source (asset registry); whether sharing is in-app resharing only; retention of likes, comments and follows on account deletion (recommended: deleted with the account, as `network_follows` already is).
