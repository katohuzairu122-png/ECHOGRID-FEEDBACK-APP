# Tentaship follow-up schedule and design register

**Standing rule (Owner, 2026-12-05):** every new design, directive or requirement the Owner gives is recorded here the same session, with its date and source, before or as work on it starts. The schedule below is ordered from the present state of development. This file is a register, not a release: nothing here is merged, deployed or activated unless its status says so. Status words are used strictly: **implemented** (code written) · **tested** (local suites pass) · **CI verified** (exact-head hosted CI green) · **merged** · **deployed** · **activated** · **accepted** (operational acceptance).

Last updated: 2026-12-06. Main at last inspection: `d2f6183`.

## B2B-REL-04 — Commercial migration and RBAC release validation

Owner directive, 2026-12-08. Validate commercial upgrades in order through Drizzle, test authorization and entitlements, and keep deployment and merge under Owner control. Disposable Neon child `br-still-cloud-ata71git` of `br-blue-paper-atrcoge1` in project `divine-voice-54333763` reported its own branch ID in PostgreSQL. Ledger baseline 150 entries. RBAC-FIX-02 tested there twice: three permissions and eighteen grants added on the first execution, zero on the second. Synthetic exclusion-matrix and sequential disposable PostgreSQL CI gates implemented. The Owner completed the sequential Drizzle rehearsal on the disposable child. Read-only verification confirmed 153 ledger entries through 0152 (timestamp 1796551661301), six commercial/inquiry tables and both inquiry reference columns. Commercial functional and security regressions passed in hosted CI. Merge and deployment remain Owner-controlled.

## 1. Present development state
| Item | State | Reference |
|---|---|---|
| Pricing ($30/$60/$99.90), trial entitlements, Starter 150-customer capacity (control off) | merged, not deployed | PR #773 |
| Locked-feature panel, capacity indicator, entitlement matrix, ENT-B2B-01 commercial gate, RBAC-FIX-02 script | merged, not deployed; RBAC-FIX-02 NOT executed in production | PR #774 |
| CUSTOMER-CAMERA-REPAIR-01 and QR-SCAN-REPAIR-02 (P0) | implemented, tested, CI pending on current head; not merged | PR #775 |
| B2B-EXT-05A free-preview allowlist, B2B-TERMS-01 draft terms | implemented, tested, CI pending on current head; not merged | PR #776 |
| COM-LIVE-22 private-messaging structural guard | merged | PR #772 |

## 2. Design register (what the Owner has asked for, in order received)
| ID | Design / directive | Source date | Status |
|---|---|---|---|
| D-01 | Commercial model: Free $0, Starter $30, Growth $60, Business $99.90, Enterprise contractual; no annual prices; Starter capacity 150 unique customers (enforcement behind its own control) | 2026-12-05 | merged (#773), not activated |
| D-02 | Entitlement matrix and locked-feature / capacity UX | 2026-12-05 | merged (#774) |
| D-03 | RBAC-FIX-02 narrow repair for `network:post`, `profile:edit`, `profile:submit` | 2026-12-05 | script merged; production run awaits snapshot, dry run and Owner instruction |
| D-04 | B2B commercial access = Growth+, both parties; discoverability and basic search free; free-preview allowlist | 2026-12-05 | ENT-B2B-01 merged; 05A in #776 |
| D-05 | B2B participation terms (draft only, never auto-accepted or published) | 2026-12-05 | draft in #776; needs legal review |
| D-06 | Branded QR: universal and branch QR, attribution, A6 poster (QR-UX-01..09) | earlier | QR-UX-01/04/07 merged; **QR-UX-02/03 not started** |
| D-07 | CUSTOMER-CAMERA-REPAIR-01 and QR-SCAN-REPAIR-02 (customer scanner, hardware scanner input, bounded loading) | 2026-12-05 | #775 |
| D-08 | **Complete Community Feed and controlled social network (COM-LIVE-01..23)**: customer profiles and Discover, customer follows, customer posts, likes, comments and replies, in-app sharing, customer media, verified-purchase reviews, business review responses, platform satisfaction, loyalty journeys, blocking, reporting, moderation, social notifications, account-deletion integration; customer private messaging permanently prohibited | 2026-12-05 | in progress (section 4); Owner re-issued the full directive 2026-12-05 (no change of scope) |
| D-09 | Commercial deployment safety plan (price transition for existing subscribers, checkout and webhook reconciliation, no live Stripe change) | 2026-12-05 | not started |
| D-10 | Operational housekeeping (staging kiosk credential revocation, production route verification, R2 acceptance prep, physical QR scan prep, feature activation reconciliation) | 2026-12-05 | not started |
| D-11 | B2B-EXT-02..10 (discoverability controls, commercial taxonomy, catalogue, contact cards, inquiries, inbox) | 2026-12-05 | not started (needs migrations) |
| BRAND-01A | Tentaship presentation only: public, business, customer, cashier, admin, communications, QR and PWA; preserve backend and protected visuals | 2026-12-06 | Owner authorized; dedicated review PR only; no release |
| D-12 | Owner instruction (2026-12-05): begin migration and deployment of the developed features ONLY IF THERE ARE NO MORE DEVELOPMENTS. Recorded as conditional: the condition is NOT met while approved COM-LIVE work remains (11 in progress; 09, 12, 13, notifications, deletion integration, web UI and acceptance outstanding), so no shared-database migration, deployment or activation has been started. When all approved development is complete the Owner is asked to confirm the release sequence (migrations 0137..0146 on a shared database need a restore point and the Owner's explicit go) before anything runs. |
| D-13 | **TENTASHIP REWARD-NOTIFY-01: reward and redemption confirmations** (Owner directive, priority HIGH, actual development). Business confirmations: "Rewarded successfully", "Redeemed successfully", "Points awarded", "Stamp awarded", "Coupon issued". Customer notifications: "Reward received", "Redeemed successfully", "Points received", "Stamp received", "Coupon received", each with only business name, reward name or value, and timestamp; selecting one opens the customer loyalty account or reward record. Success shown only after authoritative server confirmation; notifications generated from persisted operations; issuance distinct from completed redemption; unread counts updated; no duplicate rewards or notifications; delivery retryable; existing balances and records preserved; concise actionable errors; pending never reported as success. Reuse existing reward, redemption, ledger and notification infrastructure (no duplicate engine); all authorized business and cashier operations; business/customer isolation kept; customer-to-customer messaging stays prohibited. UI: existing success indicators and tokens, mobile and desktop, Day/Night, en/es/fr/ar with RTL, accessible announcements. Acceptance: both sides of issuance and redemption, failed and pending operations show no success, retries do not duplicate, regression tests, exact-head hosted CI. | 2026-12-06 | **Amended 2026-12-08** (Owner design amendment): one reusable success confirmation dialog across authorized business and cashier operations. Issuance "Rewarded successfully", redemption "Redeemed successfully", body "Customer card updated." ("Customer card will be updated soon." only when the card refresh is genuinely pending), single Done button; shown only after server persistence; customer card refreshes. Customer notifications "Reward received." and "Redeemed successfully." with business name, reward name and timestamp beneath the title; unread counts, no duplicates, retryable; 4 languages incl. Arabic RTL, Day/Night, mobile/desktop. The Owner-provided screenshot was not received; the amendment text was used. **Status (2026-12-08, REWARD-NOTIFY-01 completion): Part A merged (PR #810, CI verified on its head); the success-dialog Done button is raised to a 44px touch target after browser verification. Part B (customer reward inbox: table `customer_reward_notifications`, migration 0153, `/loyalty/me/notifications` list, unread-count, read, read-all; web inbox page and nav unread badge; en/es/fr/ar plus AI-assisted drafts for the 12 priority languages, native review pending, none activated) implemented and tested locally on branch claude/reward-notify-01b: API integration 10/10 on a disposable Postgres, web unit tests, i18n 201/201, real-Chromium Day/Night, RTL, desktop and Pixel 7 checks 24/24. Migration 0153 rehearsed on a disposable local database only; NOT run on any shared database. Draft PR #812. **CI verified on head 0c99b0f (30/30 checks success, after fixing the customer-sidebar acceptance order the new nav entry changed); this register commit is docs-only.** NOT merged, NOT deployed, NOT activated, NOT accepted.** Limits: notifications derive from persisted rows with a 48h retry window (no back-fill of older history); customer-initiated issued coupons, adjustments and separate card-balance/eligibility notifications are not generated; the Owner screenshot was never received. Assumption: "Rewarded" is the staff purchase/Add success; hand-over and code confirmation are "Redeemed" |
| ENT-B2B-01 / B2B-EXT-01..10 | Owner renewed the complete B2B programme: paid commercial boundary including existing history, then discovery/catalogue, engagement, collaboration, and full acceptance. Preserve non-commercial exits and existing prices, roles, legal gates and privacy; no shared writes or activation. | 2026-12-06 | Group 1 implemented; remaining groups tracked below; no release |
| CUSTOMER-MSG-NAV-01 | Owner directive: customer Messages below Community and pinned on mobile. Consolidate existing business conversations and unread counts; preserve staff initiation, customer replies, and the prohibition on customer private messaging. | 2026-12-06 | implemented; hosted CI pending; not merged or deployed |
| GLOBAL-LOGO-01..03 | Owner directive and Day/Night reference: preserve the original bubble outline, five dots and colours, without a rectangular background; use the shared transparent mark and appropriate OS icon derivatives. This is graphical presentation only, not BRAND-01. | 2026-12-06 | Owner authorized for development; no release |
| CUSTOMER-AVATAR-01..02 | Collapse the customer avatar picker after save. Reopen with current selection; cancel preserves it, and a failed save leaves the picker open. Reuse the profile service. | 2026-12-06 | Owner authorized for development; no release |
| CUSTOMER-WALLET-01..10 | Extend customer Cards with independent programme balances/progress, eligibility-backed offer discovery, coupon state/history, authorized redemption locations and cashier guidance. Preserve OD-37 designs and existing redemption authorization; no LP-08 or new settlement. | 2026-12-06 | Owner authorized for development; no release |
| I18N-GLOBAL-01..20 | Owner-approved global language expansion, 40-language catalogue and four controlled batches. Reuse next-intl and existing preferences; no changes to currency, terms authority or activation. | 2026-12-06 | Batch 1 merged (#799). Batch 2 entry/sign-in drafts merged (#800); registration choice, business registration and password-reset drafts merged (#801). Expanded customer email signup, verification and multi-factor recovery slice adds 1,056 strings across 12 offline locales (#802). The separate SMS entry, phone verification, QR join and invitation slice adds 1,008 drafts (3,264 cumulative with #802). No new language activated. |

## 3. Standing restrictions (apply to every item)
No customer-to-customer private messaging; no merges, deployments, shared-database migrations, live Stripe changes, subscriber repricing or feature activation without the Owner's explicit instruction; new social functionality has its own independent controls, default off; no BRAND-01; protected brand assets unchanged except the explicitly authorized GLOBAL-LOGO presentation change, which retains the original outline, five-dot geometry and protected colours; no duplicate identity, feed, messaging, loyalty or feedback engines.

## 4. Schedule from the present (order of execution)
Dependencies are in brackets. Blocks that need a migration are written and rehearsed locally only; the shared-database run is a separate Owner approval.

1. **Now**: keep #775 and #776 green; Owner merges in any order (independent).
2. **COM-LIVE-01** governance and independent controls (no migration) → **COM-LIVE-22** guard expansion as each feature lands.
3. **COM-LIVE-15/16/17/18** discoverability preference, customer Community profile, customer follows, Following feed (first migration set).
4. **COM-LIVE-21** customer blocking and privacy predicates (before any customer content is shown).
5. **COM-LIVE-02/03/04** customer post model, Create Post, feed composition [needs 21].
6. **COM-LIVE-05/19** likes · **COM-LIVE-06** comments and replies · **COM-LIVE-07/20** edit, delete, reshare [needs 02..04, 21].
7. **COM-LIVE-08** reporting and moderation queue extensions · **COM-LIVE-09** customer media [needs 08].
8. **COM-LIVE-10/11** verified purchase reviews and business responses · **COM-LIVE-12** platform satisfaction · **COM-LIVE-13** loyalty journeys.
9. Social notifications · account-deletion integration (alongside each table, verified as a whole here).
10. **COM-LIVE-14/23** integrated acceptance (synthetic accounts, adversarial, concurrency, mobile/desktop, Day/Night, en/es/fr/ar).
11. Then, independently: D-11 B2B-EXT-02..10; D-06 QR-UX-02/03; D-09 deployment safety plan; D-10 housekeeping.
12. **REWARD-NOTIFY-01 (D-13, priority HIGH)**: scheduled for when usage resets, ahead of item 11 (Part A merged via #810; Part B implemented locally on claude/reward-notify-01b, draft PR #812, CI verified on 0c99b0f). First step is a read-only reconciliation of the existing reward, redemption, loyalty ledger, cashier and notification code (including `community_notifications` and any loyalty notification path) to decide what is reused and whether any migration is needed; nothing is assumed here. Any migration is rehearsed locally only; shared-database run, merge, deployment and activation each need the Owner's explicit instruction.

13. **Complete B2B directive (2026-12-06):** Group 1 gates private reads and writes and tightens the free projection; Group 2 B2B-EXT-01..04; Group 3 B2B-EXT-05..08; Group 4 remaining approved Split 09 collaboration; Group 5 B2B-EXT-10 and integrated acceptance. Continue on consecutive branches when dependencies are ready; no shared migration, merge, deploy or activation.
14. **CUSTOMER-MSG-NAV-01** (independent frontend change): verify route, unread, translations, responsive navigation and existing authorization; no migration or release action.
15. **GLOBAL-LOGO-01..03, CUSTOMER-AVATAR-01..02 and CUSTOMER-WALLET-01..10:** independent presentation and customer wallet improvements under the December 6 directive. Verify protected geometry and theme contrast, avatar persistence, and read-only wallet discovery with synthetic users; no merge, deployment, shared migration or activation.

## 5. Open Owner decisions (genuine)
Customer-post moderation model (pre- or post-moderation) and appeal owner; minimum review text length and image count; retention of posts and reviews on account deletion; customer media size and count allowances (none are invented); capacity warning levels; marketing_email / segments_rfm plan placement; B2B terms legal review and verification standard; annual price; Stripe and subscriber transition; when each control is switched on.

## 6. COM-LIVE block status (strict words)

| Block | Status | Evidence / gap |
|---|---|---|
| COM-LIVE-01 controls | implemented, tested | PR #777; unit tests pass locally; CI pending |
| COM-LIVE-15/16/17/21 schema (migration 0137) | implemented, tested (local scratch DB only) | not applied to any shared database |
| Profiles, opt-in discovery, search, suggestions, follow/unfollow, block services | implemented, tested | 6 PG integration tests and 4 route tests pass locally; CI pending |
| Routes at `/community/social` (default off, generic 404) | implemented, tested | mounted in `src/index.ts` |
| COM-LIVE-18 Following feed from customer follows, Discover empty state, web Discover tab | not started | next block |
| COM-LIVE-02/03/04 schema (migration 0138, AMD-COM-01..03) | implemented, tested (local DB probe only) | not applied to any shared database; service, moderation decisions, feed composition and Create Post UI not started |
| COM-LIVE-02/03/04 service (create, edit as pending revision, withdraw, moderator queue and decision, takedown) and feed composition (one page, one cursor; Following reads customer follows; blocks, suspension and opt-out hide posts) | implemented, tested | 5 PG integration tests; existing network-posts integration 31/31 and 548 unit tests pass; routes for Create Post, moderation and the web UI not started |
| Customer post routes `/community/posts` (create, list own, edit, delete) and platform moderator routes `/platform/community-posts` (queue, decision, remove; platform admin `network:moderate`, audited); each generic 404 while its control is off | implemented, tested | 13 route tests; COM-LIVE-22 guard expanded to the new routes and tables (9 tests); web Create Post UI and Discover tab not started |
| COM-LIVE-05/19 likes (migration 0139; shared visibility predicate `customerPostVisibleTo` used by feed and likes; routes `/community/interactions/posts/:handle/like` behind `COMMUNITY_INTERACTIONS_ENABLED`; derived like count and viewer state in the feed; block retracts likes) | implemented, tested | 6 PG integration tests including 25 concurrent likes; 3 route tests; not applied to any shared DB; likes on official and business posts are not built (open question: whether businesses may see like counts) |
| COM-LIVE-06 comments and replies (migration 0140 with a one-level trigger; service, routes on `/community/interactions`, derived `commentCount` in the feed; author-only edit and delete; block hides both ways; hidden posts make every comment unreachable) | implemented, tested | 7 PG integration tests, 5 route tests; not applied to any shared DB; comment reporting arrives with COM-LIVE-08 |
| COM-LIVE-08 reporting and moderation queue for posts and comments (migration 0141; one open report per reporter and subject; visible-content-only, no self-report; platform queue with report counts; remove closes every open report on the subject, dismiss closes one; audited resolution routes on `/platform/community-posts/reports`) | implemented, tested | 5 PG integration tests including 10 concurrent duplicate reports; route tests for both surfaces; reviews join the report subjects with COM-LIVE-10; sanction escalation uses the existing customer sanctions tools; not applied to any shared DB |
| COM-LIVE-07/20 in-app reshare (migration 0142; reshare adds no text so nothing new to moderate; shown only while the original is visible to the viewer and the sharer is a visible discoverable member; no self-reshare, no reshare of a reshare, no recipient column; derived `shareCount`; Following includes reshares by followed sharers or authors; blocks retract reshares both ways; routes `PUT/DELETE /community/interactions/posts/:handle/share`) | implemented, tested | 7 PG integration tests including 20 concurrent shares; route test; not applied to any shared DB; edit and delete of own posts shipped earlier with COM-LIVE-02/03/04 |
| COM-LIVE-10 verified-purchase reviews (migrations 0143 and 0144; one review per confirmed `loyalty_purchase_events` row, re-checked by a database trigger so the reviewer, business and `confirmed` status cannot be forged; QR scan or membership alone is refused; `verified` derived at read time; closed read projection with no amounts, receipts, references or balances; reviewer name only when discoverable; blocks hide both ways; author edit (marked) and withdraw; reports gain a `review_id` subject; platform takedown through the existing report queue; business has no route that can hide or delete a review; routes under `/community/reviews` behind `COMMUNITY_REVIEWS_ENABLED`) | implemented, tested | 7 PG integration tests including 12 concurrent duplicate publishes, forged-anchor and refund probes; 3 route tests; not applied to any shared DB; business responses are COM-LIVE-11 |
| COM-LIVE-11 business responses to reviews (migration 0146; separate row, one per review, trigger requires the same business and a published review; business id comes only from the authenticated tenant and needs business-wide `feedback:manage`; no method or route can alter, hide or delete a review; response shown on the review, reportable by customers (reports gain `response_id`), removable only by platform moderation; routes `/community/business-reviews` behind `COMMUNITY_REVIEWS_ENABLED`) | implemented, tested | 6 PG integration tests including 10 concurrent responses and a direct-SQL cross-business refusal; 3 route tests; branch `claude/com-live-11-review-responses` stacked on PR #777; not applied to any shared DB |
| COM-LIVE-09 customer media (migration 0147; one image per own customer post; bytes validated by the existing image validator and metadata-stripped, stored under a customer-scoped object path in an unprovisioned `CUSTOMER_MEDIA_BUCKET`; row holds no bytes, EXIF or URL; pre-moderated (pending until a platform moderator approves, rejection deletes the bytes); content served only through the post visibility predicate with nosniff/CSP headers; feed gains `mediaHandle` for approved images; content immutable by trigger; routes `/community/media` and `/platform/community-media` behind `COMMUNITY_CUSTOMER_MEDIA_ENABLED` + Feed) | implemented, tested | 4 PG integration tests (in-memory store) and 3 route tests; no bucket exists or is bound; not applied to any shared DB. Image-level reporting, a per-customer media quota and the deletion of bytes on account deletion are not built; they are Owner decisions (no numeric allowance invented) |
| COM-LIVE-12 platform feedback (read-only `GET /community/platform-feedback/campaigns` over the existing survey engine: platform-owned active campaigns the customer has not answered; answering stays on the existing survey routes; answers are private, no public sharing built) | implemented, tested locally (route and integration tests); not CI verified, not merged, not deployed, not activated | Independent control `COMMUNITY_PLATFORM_FEEDBACK_ENABLED` (default off); no new table and no duplicate survey engine. |
| COM-LIVE-13 feedback journeys (migration 0148 `community_journey_shares`; a customer may share or withdraw their own customer-type Tentaship badge awards; `/community/journeys`; localized en/es/fr/ar; visible only for published, non-blocked profiles) | implemented, tested locally; migration applied to local scratch DB only; not CI verified, not merged, not deployed, not activated | Share-by-choice only; needs `COMMUNITY_PROFILES_DISCOVERY_ENABLED` and `TENTASHIP_BADGES_ENABLED`; both default off. |
| COM-LIVE-24 social in-app notifications (migration 0149 `community_notifications`, `community_notification_preferences`; `/community/notifications` inbox, unread count, mark read, per-kind preferences; emitted for new followers, likes, comments, replies, business review responses and moderation outcomes; blocks and opt-outs enforced at emit and at read; deduplicated; in-app only) | implemented, tested locally (integration 6/6, route 2/2); migration applied to local scratch DB only; not CI verified, not merged, not deployed, not activated | Open while any customer social control is on; each source stays behind its own control. No email, SMS or push is sent: the TSH-05 notification policy still blocks every new class until the Owner approves one. |
| COM-LIVE-25 anonymized customers hidden from the Community (every community, feed, journey and notification predicate now requires `anonymized_at is null`; integration test anonymizes as the privacy owner role and checks profile, feed, search, suggestions, comments, likes and notifications) | implemented, tested locally; not CI verified, not merged, not deployed, not activated | Closes a real gap: the D2-FINAL shell keeps `status = active`, so before this change an anonymized customer's profile name, posts and comments stayed visible. This HIDES content; it does not ERASE it. |
| COM-LIVE-25b erasure of community rows and customer-media bytes on account deletion | NOT STARTED, blocked on an Owner decision | Erasure needs migration 0150 extending the privileged `privacy_anonymize_customer` function (the application runtime cannot delete these rows by design) plus an operator-run step for media bytes, and the treatment of every community table is still `UNDECIDED_REQUIRES_OWNER_POLICY` (AMD-COM-03: proposed default is delete, not anonymize). Corrects my earlier statement that this "needs no migration". |
| REL-MIG-STAGING / REL-MIG-PROD migrations 0137-0149 | staging: migrated (run 47570168265), verified ledger 150, restore point snap-flat-silence-au1mhpju; production: migrated (run 47570787262), verified ledger 150, restore point snap-autumn-fog-atwuqdx5. Owner approved both gates. NOT activated | Runtime role (echogrid_app_runtime) exists on neither environment; the API runs on the existing login. |
| REL-DEPLOY staging deploy | deployed from main 336114e4 (run 47571175729), workflow smoke passed, unauthenticated probes show every community route off; authenticated smoke NOT run | |
| REL-DEPLOY production deploy (API, web, cashier) | dispatched 2026-12-06 for main 336114e4 (runs 47594887186, 47594888979), awaiting completion; not CI verified post-deploy; not smoke tested | Owner instruction "Dispatch all to production". |
| OWNER DIRECTIVE 2026-12-06 "All controls on", production, including TENTASHIP_BADGES/SHUFFLE/DROPS_ENABLED, the seven COMMUNITY_* controls and NETWORK_FEED_ENABLED | NOT activated: awaits deploy completion and Owner setting the controls out of band (no Cloudflare credentials in the session; the repo rule is that these are not set in wrangler.toml or workflows) | Known gaps at activation: erasure of anonymized customers is hidden-not-erased (COM-LIVE-25b), moderation model undecided, Reviews and Platform-feedback UI not built, no authenticated smoke, no real-browser check. |
| REL-PREP-0137-0149 release preparation (read-only ledger and restore-point preflight of staging and production, 0137-0149 rollback evidence, ordered plan) | prepared and tested locally (rollback + re-apply on a disposable PostgreSQL 16 with 150 migrations); NOT executed against any shared environment; no restore point taken; not merged | `RELEASE_PREPARATION_0137_0149_2026-12-05.md`. Awaits the Owner: restore points, staging go, then production go. |
| COM-LIVE-26 customer web UI (Community > People, New post with optional picture, Notifications with per-kind preferences, Journeys; customer-post cards in the Feed with like, share, comment, report and block; same-origin approved-image proxy; en/es/fr/ar; shared Day/Night tokens, logical CSS for RTL; the People tabs exist only while the API reports a social control open) | implemented, tested (web unit suite 255 files / 2057 tests, typecheck and eslint clean); CI verified on the merge head (30/30) and merged (#786); NOT browser verified (no real-browser Day/Night, mobile/desktop or RTL run); not deployed; not activated | Not built: UI for writing Reviews and for Platform feedback campaigns (their APIs exist). |
| COM-LIVE-14/23 integrated acceptance (API level) | implemented, tested locally: 4 integration tests with a separate database connection per actor (adversarial access, 8-way concurrent follow/like/comment/share with exact counts and one notification per distinct action, block racing a like, concurrent duplicate reports, inbox isolation, no private-channel table) | Not run: real-browser mobile/desktop, Day/Night and en/es/fr/ar acceptance. |
| web UI for Reviews and Platform feedback, deletion-engine extension | not started | per section 4 order |

## 7. Approved architectural amendments (COM-LIVE; recorded before implementation)

| ID | Amendment | Reason |
|---|---|---|
| AMD-COM-01 | Customer posts live in `community_customer_posts` and `community_customer_post_revisions` (migration 0138), not in `network_posts`. The Community Feed query composes official, business and customer content in one page and one cursor. | `network_posts` is staff-authored (`author_user_id` NOT NULL, migration 0077 approver triggers). Loosening those frozen guards for customers would weaken official and business publishing. One feed, one endpoint, one visibility discipline are preserved. |
| AMD-COM-02 | Customer posts are pre-moderated by default: a revision is `pending` until a platform moderator approves it. Nothing a customer writes is visible to others before approval. | Directive: do not activate unrestricted customer publication until moderation is operational. Post-moderation or trusted-author fast paths remain an Owner decision. |
| AMD-COM-03 | Customer post rows cascade-delete with the customer account for now. | Retention of posts and reviews on account deletion is an open Owner decision; cascade is the privacy-safe default and can be tightened to anonymization later. |
| AMD-COM-05 | Comments and replies publish immediately and are post-moderated (report, platform takedown), unlike posts which are pre-moderated. Replies are one level deep (database trigger) and always on the parent's own post (composite foreign key). | Pre-moderating every comment would defeat conversation. This is a proposed default needing Owner confirmation before activation; the controls are default off. |
| AMD-COM-06 | Verified-purchase reviews publish immediately and are post-moderated (report, platform takedown). A review is anchored to one confirmed purchase event; the business can never hide, delete or edit it; the author may edit (marked as edited) or withdraw. Withdrawn and removed reviews leave the public count and average. | Pre-moderating reviews would let delay suppress negative feedback. Proposed default needing Owner confirmation before activation; the control is default off. |
| AMD-COM-07 | Customer media is attached to a customer post (one image per post, replaceable), validated by the existing image validator under its `illustration` safety profile (an existing technical cap, not a commercial allowance), pre-moderated like posts, stored in a separate customer-scoped bucket binding that is not provisioned by this change. | Reuses the one image pipeline instead of a second engine; keeps customer content out of the business asset namespace. Proposed default needing Owner confirmation (image count per post, quota, retention of bytes on deletion). |
| AMD-COM-08 | Social notifications are in-app only, one per distinct action (a like, unlike, like never notifies twice), never to the actor, never across a block (hidden at read time too), and each kind except moderation outcomes can be switched off. Moderation outcomes about the customer's own content cannot be switched off. Business review responses notify the reviewer without naming a customer actor. | Keeps the inbox useful and non-spammy and reuses no private channel. Proposed default needing Owner confirmation (whether like notifications should be batched, and a retention period for read notifications). |
| AMD-COM-04 | Customer profile identifier in URLs is the customer UUID (no contact data). | Avoids a second handle table; an opaque handle can replace it before activation if the Owner prefers. |

## Cashier visual redesign follow-up (Owner directive, 2026-12-06)

Main inspected: `5e912e8`. Identifiers checked against the development register. Independent from unrelated Community and customer-wallet development. The approved mockup is the design reference; no operational service replacement is authorized.

| ID | Scope |
|---|---|
| CASHIER-UI-01 | Approved navy/mint point-of-sale design and shared tokens |
| CASHIER-UI-02 | Reuse the five-dot transparent global mark from GLOBAL-LOGO-01–03; never use the mockup's illustrative three dots |
| CASHIER-UI-03 | Full-width header with session business, branch and signed-in cashier |
| CASHIER-UI-04 | Equal desktop Serve panels and stacked mobile layout |
| CASHIER-UI-05 | Inactive scanner and live camera viewfinder using the existing scanner lifecycle |
| CASHIER-UI-06 | Country-aware customer lookup, unchanged scanner input and bounded error/loading states |
| CASHIER-UI-07 | Exactly Serve customers, Redeem code and This device as primary destinations |
| CASHIER-UI-08 | Redeem code styling with existing confirmation and single-use authorization |
| CASHIER-UI-09 | This device styling with existing session, install and sign-out controls |
| CASHIER-UI-10 | Continue the existing customer service and programme-specific flow |
| CASHIER-UI-11 | Desktop, tablet, mobile and installed-app responsive presentation |
| CASHIER-UI-12 | Shared Day and Night appearance |
| CASHIER-UI-13 | Existing English, Spanish, French and Arabic RTL localization |

Execution order: shared shell and Serve; the parallel Redeem, Device and service continuation views; integrated browser and regression verification. Review GLOBAL-LOGO-01–03 before this redesign if the logo is still an open dependency. Real camera/PWA/USB/Bluetooth device acceptance remains separate from synthetic browser and existing integration tests. No merge, deployment, shared migration, activation, role change or BRAND-01 work is authorized here.

## COMMUNITY-FINAL-01 — Customer Community tab final completion (Owner directive, 2026-12-08)

Main inspected: `fb786dc`. Completes the existing Community tab without rebuilding it: the approved top-level Community entry with its internal Points & Membership and Feed sections is unchanged. No migration, no deployment, no feature activation; the Community controls stay off wherever they are off today.

| ID | Requirement | Status (strict) |
|---|---|---|
| CF-01-DISCOVER | Discovery and following, with paged search and suggestions, a Following and blocked page (own lists only; unfollow and unblock from one place) | implemented, tested (unit, PostgreSQL integration, real-browser W4 spec) |
| CF-01-FEED | Feed: posts, likes, comments page (list, add, delete own, report others'), share with undo (`viewerShared`), My posts with review state and withdraw | implemented, tested |
| CF-01-POINTS | Points & Membership remains the first section inside the single Community entry | unchanged; asserted in the real-browser spec |
| CF-01-SAFETY | Report (post and comment), block, privacy (non-discoverable never found), own-data-only lists | implemented, tested |
| CF-01-NO-DM | No customer-to-customer private messaging: no control in any Community page and no such endpoint on the API (404/405); business-to-customer Messages untouched | tested (real-browser spec) |
| CF-01-ABUSE | Authorization, customer isolation, strict paging and the existing per-customer and per-address rate limits | tested |
| CF-01-I18N | English, Spanish, French, Arabic (RTL) published; 12 offline draft locales extended (AI-assisted, native review pending, none activated) | implemented, tested |
| CF-01-DEFECT-1 | A `'use server'` module exported constants, which Next.js forbids; every Community social Server Action failed in a real browser. Constants moved to a plain module; a static test now guards every `'use server'` file | implemented, tested |

Browser acceptance ran against a disposable local stack (real API worker, real Web server, disposable PostgreSQL), not a deployed environment. Customer post moderation is simulated by SQL in that spec; the moderator tooling already exists on the platform side. Not CI verified, merged, deployed, activated or accepted.

## SURVEYS-FINAL-01 — Business Surveys tab completion (Owner directive, 2026-12-09)

Main inspected: `20bd100`. Completes the existing Surveys destination on the SPLIT-04 survey engine without rebuilding it. No migration (templates are code-defined; points are read from the existing `community_point_rules`; no second ledger), no deployment, no feature activation.

| ID | Requirement | Status (strict) |
|---|---|---|
| SF-01-SECTIONS | One Surveys destination with six internal sections: Overview, My Surveys, Templates, Distribution, Responses, Analytics | implemented, tested (unit, real-browser W4 spec) |
| SF-01-INSIGHTS-API | Read-only insights API (overview, campaign summaries, survey detail, responses, analytics), business-scoped; individual responses need `survey:responses:view`; no customer identity returned; free text never aggregated | implemented, tested (PostgreSQL integration, 7 tests) |
| SF-01-BUILDER | Six-step guided builder (Identity, Questions, Audience, Distribution, Preview desktop/mobile, Publication: draft or publish) over the existing version, publish, campaign and activate routes | implemented, tested (unit) |
| SF-01-TEMPLATES | Four editable starter templates, code-defined | implemented, tested |
| SF-01-DISTRIBUTION | Survey link and QR for open campaigns, eligibility, availability and partner-QR exposure shown; no email, SMS or WhatsApp is sent (no new provider, no new cost) | implemented, tested (unit) |
| SF-01-LOYALTY | Points shown read-only from the existing platform rules. DEFECT REPAIRED: nothing called the existing award service when a survey completed; the customer submit route now asks it (best effort, idempotent, never fails the submission). Without Community membership the decision is recorded as `pending_membership` and no points are issued (existing rule) | implemented, tested (real-browser W4 spec: one decision, no duplicate) |
| SF-01-DEFECT-2 | The new insights routes were nested inside the list handler and never registered; found by the real-browser run and repaired. A create-version response shape mismatch in the save action was repaired and is now unit-tested | implemented, tested |
| SF-01-I18N | English, Spanish, French, Arabic (RTL) published keys under `dashboard.surveys` (AI-assisted, native review pending) | implemented |
| SF-01-NOT-DONE | Response export (no export route exists; now SURVEYS-EXPORT-01 below), Purpose field is UI-only (no storage column), delivery by email/SMS/WhatsApp | response export: see SURVEYS-EXPORT-01; Purpose column and delivery: not implemented, disclosed |

Not CI verified, merged, deployed, activated or accepted until the report says so.

## I18N-B2-PART-B — 12-language offline draft rollout, Part B (Owner directive, 2026-12-09)

Scope: `dashboard.*`, `platform.*`, `landing.*`, `common.*`, `branches.*` in hi, ur, fil, bn, sw, lg, tr, de, pt, ru, id, zh-Hans. Drafts under `apps/web/localization-drafts/batch-2-claude/`; no runtime, loader, batch-2-entry or Dot-owned change; no merge, deployment, migration or activation. Only English, Spanish, French and Arabic stay published; the 12 locales stay offline. Details: that folder's `README.md`.

| ID | Requirement | Status (strict) |
|---|---|---|
| I18N-B2-B1 | Shared UI drafts, 185 keys × 12 locales, validator and tests | implemented, tested, CI verified, merged (#816) |
| I18N-B2-B2/B3 | Dashboard (552) and branches (63) drafts | implemented, tested, CI verified, merged (#817) |
| I18N-B2-B4 | Landing drafts, 297 keys × 12 locales | implemented, tested, CI verified (25 of 25 checks at head 3f2d323), merged (#818, `3177605`); not deployed, not activated |
| I18N-B2-B5 | Platform drafts, 255 keys × 12 locales; Part B total 1,352 keys, 16,224 entries | implemented, tested, CI verified (25 of 25 checks at head 3f2d323), merged (#818, `3177605`); not deployed, not activated |
| I18N-B2-B6-README | Scope README: catalogue, locales, ownership, exclusions, procedures, review limits | implemented, CI verified (25 of 25 checks at head 3f2d323), merged (#818, `3177605`); not deployed, not activated |
| I18N-B2-B6-INVENTORY | Outside-catalogue inventory: 277 findings (190 missing-localization, 67 legal held in English, 18 invariant, 2 brand asset); heuristic lower bound; nothing moved into the catalogue | implemented, tested, CI verified (25 of 25 checks at head 3f2d323), merged (#818, `3177605`); not deployed, not activated |
| I18N-B2-B6-BROWSER | Offline specimen page and Playwright check, desktop 1280×800 and mobile 390×844, Day and Night, Urdu RTL: 4 of 4 PASS; Devanagari, Arabic-script and Han glyphs inspected by eye | implemented, tested (offline specimens only, not the real screens), CI verified (25 of 25 checks at head 3f2d323), merged (#818, `3177605`); not deployed, not activated |
| I18N-B2-B6-VERIFY | Focused validation: validator, scope check, 7 batch tests, `src/i18n` 201 tests, eslint, `tsc --noEmit` | implemented, tested, CI verified (25 of 25 checks at head 3f2d323), merged (#818, `3177605`); not deployed, not activated |
| I18N-B2-NATIVE | Native-language review of all 12 locales (Luganda needs a translator) | not started |
| I18N-B2-LEGAL | Legal review of consent, QR/data, verification, suspension, billing and impersonation wording; legal pages not translated | not started |
| I18N-B2-BRAND | Brand review of split headlines (fil, de word order), "Partner Program", terminology, loanword allow-list | not started |
| I18N-B2-LIVE | Live-route review in the real screens with real data and truncation | not started |
| I18N-B2-GAP | Localize copy outside the catalogue (platform admin 64, dashboard 46, shared 12, public/error 19; Dot-owned 49 for Dot) | not started, needs Owner authorization |

Part B (b1 to b6) is merged to `main` (b1 #816, b2 and b3 #817, b4 to b6 #818). It is not deployed, not activated and not accepted. The 12 drafts are AI-assisted and are not approved translations; native, legal, brand and live-route review remain not started.

## SURVEYS-EXPORT-01 — Business Surveys response export (Owner instruction "Continue with survey tab development", 2026-12-09)

Smallest undelivered item from SF-01-NOT-DONE. No migration, no new permission, no new provider or cost, no deployment, no feature activation.

| ID | Requirement | Status (strict) |
|---|---|---|
| SE-01-API | `POST /surveys/campaigns/:id/responses/export` returns one campaign's completed responses as CSV text; business-scoped (another business is a plain 404); permission `survey:responses:view`; capped at 5,000 newest rows with `truncated` reported | implemented, tested (unit, PostgreSQL integration on a disposable local database) |
| SE-01-PRIVACY | Same fields as the Responses list: 8-character anonymous reference, completion time, source, answers. No customer id, name, phone or email | implemented, tested |
| SE-01-AUDIT | A POST on purpose (the audit middleware records only mutating requests): action `survey.responses_exported` with row count and truncation | implemented; audit row not asserted by a test (middleware path) |
| SE-01-CSV-SAFETY | RFC 4180 quoting, CRLF, UTF-8 byte order mark for Arabic/Urdu/Hindi in Excel; text cells starting with = + - @ tab CR are prefixed with an apostrophe (spreadsheet formula injection) | implemented, tested (8 unit tests) |
| SE-01-WEB | Same-site download route and an Export button on the Responses section; same-origin check; failed or refused exports return to the page with a visible message; button hidden without permission or without responses | implemented, tested (route 6 tests, view 3 tests) |
| SE-01-I18N | Four keys (`dashboard.surveys.responses.exportButton/exportHint/exportFailed/exportForbidden`) in English, Spanish, French, Arabic; offline drafts in the 12 draft locales (AI-assisted, not approved, not enabled) | implemented, tested |
| SE-01-CI | W4 browser acceptance failure `ar customer Messages inbox, replies and recovery` (429 "Could not load messages"): reproduced on this PR head and on base `3177605`, so not caused by the export. Cause: the W4 stack sends every browser's traffic to the disposable API from one address, where the global floor is 300 requests per 60 s; the two signup journeys send about 150 requests each, so the next test is refused. Repair is harness-only (`local-proxy.mjs` reports its 60 s request count, each spec waits for room; no limit raised or bypassed) | implemented, tested (full W4 suite 24 of 24 on a disposable local stack); CI verified (26 of 26 checks at head `7ab5ebe`), merged (#821, `305bd37`), deployed to production 2026-12-09 (see RELEASE-2026-12-09) |
| SE-01-NOT-DONE | Dedicated export permission (needs a provisioning migration), per-business export rate limit (needs a new binding), streaming for more than 5,000 rows, real-browser acceptance of the download, GET-request audit gap in the audit middleware (pre-existing, also affects business-verification evidence views) | not implemented, disclosed |

Not CI verified, merged, deployed, activated or accepted until the report says so.

## CUSTOMER-PHONE-02 — "Use a different number" (Owner directive, 2026-12-09)

Root cause: on the code step the control was a link to the same URL, and the server-action state (sent flag and number) lives in the client component, so the page re-rendered the same code step: the button did nothing.

| ID | Requirement | Status |
|---|---|---|
| CP-01 | "Use a different number" returns to editable number entry in place, clears the stale error, keeps the session and does not reload. | implemented, tested (focused unit) |
| CP-02 | Safe retry/expiry handling, rate limits, unique phone ownership and OTP security unchanged; no account merge and no reassignment of a verified number. | unchanged |
| CP-03 | An approved recovery path when the customer legitimately owns a number already verified elsewhere (ownership verification and authorization). Owner decision required; not implemented. | blocked on Owner decision |
| CP-04 | Browser journey and hosted CI. | not started |

## COMMUNITY-PROFILE-ELIGIBILITY-01 — Business profile publication and Community post eligibility (Owner directive, 2026-12-09)

Source: Owner production acceptance screenshots. Status words are strict; nothing here is merged, deployed or activated.

| ID | Requirement | Status |
|---|---|---|
| CPE-01 | Community and B2B are separate: Community posting reads the business public-profile publication state and business status; B2B participation, terms, verification and plan are NOT Community requirements. Finding: both share `business_public_profiles.publication_state` as the profile source, but only B2B adds participation/terms/verification. | implemented, tested (API integration 13/13 local) |
| CPE-02 | Drafts need an active business, not a published profile (the unpublished profile row, which the post FK requires, is created on first use; no migration). Submit for review still needs a published profile and an active business; the database go-live trigger and platform moderation are unchanged. | implemented, tested |
| CPE-03 | Exact unmet-requirement errors (`NETWORK_BUSINESS_INACTIVE`, `NETWORK_PROFILE_NOT_PUBLISHED`) and `GET /network/business-posts/eligibility`; My Posts shows status, missing requirements and a link to the profile. | implemented, tested |
| CPE-04 | Obvious publication action: Overview quick action "Public listing" (existing draft, review, publish workflow at /dashboard/profile/public, profile:edit / profile:submit). Publication remains platform-reviewed. | implemented |
| CPE-05 | Business Network "partially unavailable" warning: expected 403 gates (`B2B_PARTICIPATION_REQUIRED`, `B2B_VERIFICATION_REQUIRED`) are no longer reported as an outage; the restrictions themselves are unchanged. | implemented, tested |
| CPE-06 | Browser journey and hosted CI on the exact PR head; Owner merge, release and acceptance. | not started |

## COMMUNITY-POST-02 — Business post composer (Owner directive, 2026-12-09; stacked on COMMUNITY-PROFILE-ELIGIBILITY-01)

Finding: the composer offered only "Save draft" and "Cancel"; "Submit for review" existed only on a saved draft's card in the list, so the Owner saw no way to submit. There is no image field anywhere in the post model (no column on `network_post_revisions`, no `post_image` asset kind).

| ID | Requirement | Status |
|---|---|---|
| CP2-01 | Explicit "Save and submit for review" in the composer beside "Save draft" (the label says it goes to platform moderation; no "Post" button, which would imply bypassing review). The draft is kept and the exact unmet requirement is shown if submission is refused; a retry edits the same draft. | implemented, tested (focused unit), CI verified (#828 at head `3a6bbb57`, 25 of 25), merged (#828, `2d0a4957`); not deployed, activated or accepted |
| CP2-02 | Image attachment, preview, replace and remove in the composer. Built: `post_image` asset kind (3 MB, 200–3200 px, bytes validated and metadata stripped through the existing pipeline), migration `0154_network_post_image.sql` (adds `network_post_revisions.image_asset_id`, extends the kind check, and extends the submitted-revision immutability guard to the image), image included in the content digest, tenant-scoped upload and own-preview routes under `/network/business-posts/images`, moderator preview of SUBMITTED revisions only, web composer (upload, preview, replace, remove) and list preview, en/fr/es/ar strings. Migration rehearsed ONLY on the local disposable Postgres; NOT applied to any shared database. Requires `ASSET_BUCKET` (none provisioned: uploads answer 503 and the composer says so). Customers can NOT see post images yet: public/feed serving of approved images is CP2-03. | implemented, tested (unit + PG integration on disposable DB), CI verified (#831 at head `bcaf3f61`, 29 of 29), merged (#831, `f9469b5a`); migration 0154 NOT applied to any shared database; not deployed, activated or accepted |
| CP2-03 | Customer-visible images for approved business posts. Built: optional `imageHandle` on `business_post` Feed items (present only when the approved live revision has a READY same-business `post_image`); `GET /network/post-images/:handle/content` (customer session, verified phone, Feed AND business-distribution controls, one SQL visibility decision re-evaluated on every request: published + approved live revision + unexpired + profile published + business active + image ready and owned by the same business; otherwise one generic 404; private, no-store, nosniff, sandboxed); same-origin web proxy `/api/network-post-image/[handle]`; responsive feed-card image with publisher-naming alt text and a text fallback on load failure; en/fr/es/ar. Also FIXED a defect in the CP2-02 stack: moderation approval recomputed the content digest without the image and would have refused every image post (found by the new integration test). No new migration (reuses 0154). Moderator UI preview in the platform queue page is not built (the preview API exists). | implemented, tested (unit + PG integration; local Playwright 8 of 8 on a disposable stack), CI verified (#831, 29 of 29), merged (#831, `f9469b5a`); not browser accepted on a shared environment, not deployed, activated or accepted |
| CP2-04 | Moderator image preview and stack validation (Owner directive 2026-12-09, release authorization NOT GRANTED). Built: `GET /platform/network-moderation/revisions/:id/image` (`network:moderate`, submitted revisions only) behind a same-origin proxy and a `ReviewImage` panel in the moderation workspace (missing image shows a visible "do not approve" alert; approve/reject workflow and the 2-approval rule unchanged). Integration journey steps 1–10 against PostgreSQL (`community-post-image-journey.integration.test.ts`). Local browser acceptance (desktop, mobile, Night, Day; revocation and restoration) 8 of 8 on a disposable local stack (`apps/web/e2e-local`, not in CI). Hosted CI via temporary draft PR #832 into `main` (head `3009be9c`): 29 of 29 checks passed. #832 is not to be merged; #831 is not retargeted. | implemented, tested, CI verified (integration PR #832, 29 of 29, since closed unmerged; and #831, 29 of 29), merged with #831 (`f9469b5a`); not deployed, activated or accepted |
| CP2-05 | Independent control `COMMUNITY_POST_IMAGES_ENABLED` (exact `"true"`, default closed, deliberately absent from every `wrangler.toml` `[vars]`). Closed: no upload/preview route, a post cannot reference a picture (422), the Feed carries no `imageHandle`, the customer image route is 404. Why: the `ASSET_BUCKET` binding already exists in `wrangler.toml` (production `tentaship-production-media`, staging `tentaship-staging-media`; both buckets exist) and production already sets publishing on, so deploying without this control would have enabled uploads. Correction: an earlier statement that `ASSET_BUCKET` was not provisioned was wrong. Bucket public-access settings not inspected. Readiness, ordering and rollback: `CP2_IMAGE_RELEASE_READINESS.md`. | implemented, tested, CI verified (#831, 29 of 29), merged with #831 (`f9469b5a`); control unset everywhere (closed); not deployed, activated or accepted |


| CP2-02 | Image attachment, preview, replace and remove. Needs: new `post_image` asset kind and DB check extension, an image reference column on post revisions included in the content digest, server-side validation through the existing business-asset pipeline, moderator preview, and public serving of approved media only. Requires a migration (next number after 0153, to be reconciled with open PRs); no shared migration without Owner authorization. | merged (#831, `f9469b5a`); see the CP2-02 design row above |
| CP2-03 | Browser journey and hosted CI. | hosted CI verified (29 of 29 on #831); browser journey executed locally only (8 of 8 on a disposable stack), not on a shared environment |

SURVEYS-EXPORT-01 status as a whole: implemented, tested, CI verified (26 of 26 checks at head `7ab5ebe`), merged (#821, `305bd37`), deployed to production (2026-12-09). Not accepted: the export was not exercised signed in on production. No feature control exists for it (it uses the existing `survey:responses:view` permission).

## RELEASE-2026-12-09 — Production release of main `305bd3767b514375ed2bf4c8d10b4f9f552ab7ed` (Owner instruction "go", staging first, include #821)

Every gate below was approved by the Owner on the protected GitHub environment. Previous production release: `336114e` (2026-12-06). This release changed no control value and no locale. The committed production `[vars]` in `apps/api/wrangler.toml` already set every feature control to `"true"` (Owner authorization OD-38, 2026-12-04; unchanged since `336114e`), so released code behind those controls is live as deployed, not dormant. Activation of those controls pre-dates this release.

| ID | What | Status (strict) |
|---|---|---|
| REL-0912-RESTORE | Neon snapshots of production before the release (`snap-late-pine-atr8ctid`, `pre-release-0150-0153-2026-12-09`) and before RBAC-FIX-02 (`snap-steep-darkness-atdobnxf`) | implemented |
| REL-0912-REHEARSAL | Migration 0153 applied to the disposable child `br-still-cloud-ata71git` through the Neon SQL tool (ledger 153 to 154, table empty, 13 constraints, 3 indexes); 0150 to 0152 had been rehearsed there earlier | tested (disposable branch only) |
| REL-0912-STAGING | `migrate-staging` run 48306956881 (success, state verified) and `deploy-staging` run 48307589375: API, web and cashier deploys and the general smoke succeeded; the cashier host-isolation step failed on a stale assertion (see REL-0912-STALE) | deployed (staging); workflow run red on the stale assertion; the same checks passed by hand |
| REL-0912-MIGRATE | `migrate-production` run 48310037725 applied 0150 to 0153 (B2B commercial profiles, contacts, inquiry threads; customer reward notifications). Production ledger 150 to 154, verified independently | applied, verified |
| REL-0912-RBAC | RBAC-FIX-02 executed once as one transaction after a read-only dry run: +3 permissions (`network:post`, `profile:edit`, `profile:submit`), +18 grants, held only by the system Owner and Admin roles of active businesses (permissions 38 to 41, grants 315 to 333) | applied, verified |
| REL-0912-DEPLOY | `deploy-production` run 48310800176 (API then web, same-run CI gate, Blocks 2E to 2H) and `deploy-cashier-production` run 48316223780 | deployed (production API, web, cashier) |
| REL-0912-SMOKE | Unauthenticated read-only production smoke: API health, web home and login, cashier login and manifest (`Tentaship Cashier`), host isolation (web `/cashier/login` 404; staff routes on the cashier host end at `/cashier/login`), new routes gated (401) | tested |
| REL-0912-STALE | `deploy-staging.yml` greps the cashier manifest for `"Echo Grid Cashier"`; BRAND-01A (#789) renamed it. Fix is one line, PR #824 | implemented, open (not merged) |
| REL-0912-ACCEPT | Signed-in acceptance on production of the released features (B2B workspace, reward dialog, survey export, Messages, Surveys and Community tabs) | not started; not accepted |

Activation: this release did not switch any control on or off. Controls were already `"true"` in production (see above), so the newly deployed behaviour behind them is reachable by users. That behaviour has not been accepted on production (REL-0912-ACCEPT). The 12 draft locales are offline source only; no locale is enabled.

Not CI verified, merged, deployed, activated or accepted until the report says so.

## SURVEY-WIZARD-UX-01 — Survey Builder navigation repair (Owner directive, 2026-12-09)

Root cause (from code and design tokens, not yet reproduced in a browser): the builder's Next and Publish buttons were styled `bg-neutral-900 text-white`. Night mode inverts the neutral scale (`--color-neutral-900` = #eef7fb), so the buttons rendered white on near-white (contrast about 1.1:1) and looked disabled. They were never `disabled`: Identity and Audience have no blocking rules (only name and title are required; Description and Purpose are optional; Audience has none).

| ID | Requirement | Status |
|---|---|---|
| SWUX-01/02 | Next/Publish use the theme-aware `ws-solid` style (also fixed in the campaign composer, kiosk pairing and feedback form); regression guard test bans `bg-neutral-900` with `text-white`. | implemented, tested (focused unit) |
| SWUX-03 | Unsaved-content guard (browser confirms before leaving with typed content). Reopening a saved draft still restores only name, title, description and questions (audience, frequency, branch, dates are not reloaded). | partially implemented |
| SWUX-04..05 | Backend validation, consent, branch authorization and publication permission unchanged. | verified unchanged |
| SWUX-06 | Browser journey (Night and Day, mobile, RTL) and hosted CI on the PR head. | not started |

## LEGAL-CENTER-01 — Global Legal Center and consent system (Owner directive, 2026-12-10, CRITICAL, pre-public-launch)

Directive: build the technical system for 14 public legal documents, a DRAFT → IN_REVIEW → APPROVED → PUBLISHED → SUPERSEDED lifecycle, version-bound acceptance and withdrawal records, programme-specific loyalty consent, Community and B2B acceptance, a preferences page and contextual legal links, without treating unapproved drafts as effective. Reconciliation and roadmap: `LEGAL_CENTER_01_RECONCILIATION_AND_ROADMAP.md`. Stop before publication, merge or deployment without Owner authorization.

| ID | Requirement | Status (strict) |
|---|---|---|
| LC-00 | Reconciliation against existing legal and consent code, and block roadmap 01A to 01J | implemented (documentation) |
| LC-01A | Governance data model and API (migration 0155): documents, versions, lifecycle, two-person publication, audit events, public reads (published only) | implemented; tested on a disposable local database (13 integration, 4 unit); CI verified (28/28 at c6535c549974); migration not applied to any shared database |
| LC-01B | Public Legal Center (/legal, per-document pages, history, version-matched download, footer, i18n, Day/Night, RTL) | implemented; tested (unit + component); browser-checked locally against a stub API with synthetic text; CI verified (28/28 at c2c63025a4cb); not merged, not deployed |
| LC-01C | Platform legal administration UI | not started |
| LC-01D | Global acceptance at registration, version-bound, re-acceptance | not started |
| LC-01E | Programme-specific loyalty consent | not started |
| LC-01F | Community joining bridged to published terms | not started |
| LC-01G | Business SaaS and B2B acceptance, separate | not started |
| LC-01H | Preferences and privacy page | not started |
| LC-01I | i18n, translation approval status, governing-version notice, contextual links | not started |
| LC-01J | Browser acceptance, hosted CI, production readiness checklist | not started |
| LC-LAWYER | Approved texts, approvals, effective dates, translations, Community D1 to D5 | blocked on the lawyers |


## BILLING-UNLOCK-ALL-2026-12-10 — Owner-directed production unlock of every business (testing)

Owner instruction (2026-12-10): unlock all features for all businesses in production, until the Owner relocks, because the Owner is currently the one testing. Executed once as a single transaction through the Neon SQL tool on the production project `divine-voice-54333763`, branch `br-blue-paper-atrcoge1`. Only `plan_id` and `status` (and `updated_at`) of the three existing `business_subscriptions` rows changed: plan `business` (Growth plus integrations and the sandbox), status `active`. Trial dates, Stripe fields and billing interval were not touched. No code, migration, deployment or feature-control change. The queued-feedback trigger ran and had nothing to unlock (0 queued rows).

| ID | What | Status (strict) |
|---|---|---|
| BUL-RESTORE | Neon snapshot `snap-round-hall-atgj4zqx` (`pre-billing-unlock-all-2026-12-10`) taken before the change | done |
| BUL-APPLY | 3 of 3 rows updated and read back (INFINICUS, INFINITE, INFINICUS_USERS now `business` / `active`) | applied in production; not accepted |
| BUL-RELOCK | Not yet performed. Exact prior values for an exact relock: INFINICUS row `0503cbbf-7601-458f-b751-b2e027a7554b` was plan `free`, status `active`; INFINITE row `d094e188-0aa7-474b-a374-72dfefec2f78` was plan `starter`, status `trialing` (trial ends 2026-12-11T07:12:55Z); INFINICUS_USERS row `972bbd96-554b-4dd6-890a-9ec752005771` was plan `starter`, status `trialing` (trial ends 2026-12-13T15:59:19Z). Relock = set plan and status back to these values. | awaiting the Owner's instruction |
| BUL-RISK | `business_subscriptions` mirrors Stripe and has no Stripe ids on these rows, so no webhook should overwrite them; a future Stripe sync for a business would. Any billing report will show these as paid-tier active until relocked. | noted |

## OWNER-RULINGS-2026-12-10 — Community terms review and phone-recovery policy

| ID | Ruling or request | Status (strict) |
|---|---|---|
| COMTERMS-REVIEW | Owner asked to see the Community terms draft before deciding. The English draft (`docs/legal/community/drafts/community-terms.en.md`, sections A to G; fr/es/ar drafts and `BUNDLE.draft.json` alongside) is marked "DRAFT — NOT LEGALLY APPROVED". Five points remain open as `[[LEGAL-DECISION D1..D5]]`: dispute procedure and timelines (C3), Community Points balance after leaving and on rejoin (D4), retention period for consent evidence (E1), retained categories, durations and legal-hold procedure (E4), treatment of existing members when terms change (F3). The draft still says "Echo Grid"; legal references are protected under the brand policy, so any renaming of legal text needs the Owner's and counsel's approval. No text was invented, edited or published. | draft only; not approved, not published; awaiting the Owner's review and legal decisions |
| PHONE-RECOVERY-RULING | Owner ruling: keep phone recovery as is. Phone-assisted recovery stays high risk with the existing 24-hour hold, phone possession alone is never sufficient, and phone-number replacement stays unsupported (`PHONE_CHANGE_NOT_SUPPORTED`). No recycled-number signal or recency threshold is invented; one would need the Owner's approved threshold and signal source and its own independent control. No code change. | decided (Owner); no change required |
