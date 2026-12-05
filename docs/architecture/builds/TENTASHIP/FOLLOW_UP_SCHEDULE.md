# Tentaship follow-up schedule and design register

**Standing rule (Owner, 2026-12-05):** every new design, directive or requirement the Owner gives is recorded here the same session, with its date and source, before or as work on it starts. The schedule below is ordered from the present state of development. This file is a register, not a release: nothing here is merged, deployed or activated unless its status says so. Status words are used strictly: **implemented** (code written) · **tested** (local suites pass) · **CI verified** (exact-head hosted CI green) · **merged** · **deployed** · **activated** · **accepted** (operational acceptance).

Last updated: 2026-12-05. Main at last inspection: `cf27ab6`.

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
| D-12 | Owner instruction (2026-12-05): begin migration and deployment of the developed features ONLY IF THERE ARE NO MORE DEVELOPMENTS. Recorded as conditional: the condition is NOT met while approved COM-LIVE work remains (11 in progress; 09, 12, 13, notifications, deletion integration, web UI and acceptance outstanding), so no shared-database migration, deployment or activation has been started. When all approved development is complete the Owner is asked to confirm the release sequence (migrations 0137..0146 on a shared database need a restore point and the Owner's explicit go) before anything runs. |

## 3. Standing restrictions (apply to every item)
No customer-to-customer private messaging; no merges, deployments, shared-database migrations, live Stripe changes, subscriber repricing or feature activation without the Owner's explicit instruction; new social functionality has its own independent controls, default off; no BRAND-01; protected brand assets unchanged; no duplicate identity, feed, messaging, loyalty or feedback engines.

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
| COM-LIVE-09..14, 23, notifications, deletion integration | not started | per section 4 order |

## 7. Approved architectural amendments (COM-LIVE; recorded before implementation)

| ID | Amendment | Reason |
|---|---|---|
| AMD-COM-01 | Customer posts live in `community_customer_posts` and `community_customer_post_revisions` (migration 0138), not in `network_posts`. The Community Feed query composes official, business and customer content in one page and one cursor. | `network_posts` is staff-authored (`author_user_id` NOT NULL, migration 0077 approver triggers). Loosening those frozen guards for customers would weaken official and business publishing. One feed, one endpoint, one visibility discipline are preserved. |
| AMD-COM-02 | Customer posts are pre-moderated by default: a revision is `pending` until a platform moderator approves it. Nothing a customer writes is visible to others before approval. | Directive: do not activate unrestricted customer publication until moderation is operational. Post-moderation or trusted-author fast paths remain an Owner decision. |
| AMD-COM-03 | Customer post rows cascade-delete with the customer account for now. | Retention of posts and reviews on account deletion is an open Owner decision; cascade is the privacy-safe default and can be tightened to anonymization later. |
| AMD-COM-05 | Comments and replies publish immediately and are post-moderated (report, platform takedown), unlike posts which are pre-moderated. Replies are one level deep (database trigger) and always on the parent's own post (composite foreign key). | Pre-moderating every comment would defeat conversation. This is a proposed default needing Owner confirmation before activation; the controls are default off. |
| AMD-COM-06 | Verified-purchase reviews publish immediately and are post-moderated (report, platform takedown). A review is anchored to one confirmed purchase event; the business can never hide, delete or edit it; the author may edit (marked as edited) or withdraw. Withdrawn and removed reviews leave the public count and average. | Pre-moderating reviews would let delay suppress negative feedback. Proposed default needing Owner confirmation before activation; the control is default off. |
| AMD-COM-07 | Customer media is attached to a customer post (one image per post, replaceable), validated by the existing image validator under its `illustration` safety profile (an existing technical cap, not a commercial allowance), pre-moderated like posts, stored in a separate customer-scoped bucket binding that is not provisioned by this change. | Reuses the one image pipeline instead of a second engine; keeps customer content out of the business asset namespace. Proposed default needing Owner confirmation (image count per post, quota, retention of bytes on deletion). |
| AMD-COM-04 | Customer profile identifier in URLs is the customer UUID (no contact data). | Avoids a second handle table; an opaque handle can replace it before activation if the Owner prefers. |
