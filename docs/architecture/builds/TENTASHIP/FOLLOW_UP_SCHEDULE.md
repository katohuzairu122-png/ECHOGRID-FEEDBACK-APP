# Tentaship follow-up schedule and design register

## UX-BUSINESS-PRO-01 — grouped navigation, profile and settings increment

Owner instruction (2026-12-13): group related unfinished developments to reduce integration time. This increment groups already-permitted business navigation destinations across desktop and mobile, preserves mobile primary pins and cashier restrictions, displays authoritative business name in menu, and keeps unmatched destinations reachable. Settings separates business configuration from personal account/security with permission-filtered Team/Billing links; Profile displays existing business identity and regional defaults before the existing listing, verification and account controls. Existing translation keys, forms, routes, RBAC and brand tokens reused. Two navigation regression tests authored. Implementation committed; hosted CI and browser acceptance pending. No schema change, deployment or activation. Full profile assets, wider settings categories and final mockup fidelity remain open.


**Standing rule (Owner, 2026-12-05):** every new design, directive or requirement the Owner gives is recorded here the same session, with its date and source, before or as work on it starts. The schedule below is ordered from the present state of development. This file is a register, not a release: nothing here is merged, deployed or activated unless its status says so. Status words are used strictly: **implemented** (code written) · **tested** (local suites pass) · **CI verified** (exact-head hosted CI green) · **merged** · **deployed** · **activated** · **accepted** (operational acceptance).

Last updated: 2026-12-06. Main at last inspection: `d2f6183`.

## GOV-ENG — Platform governance and engineering control

Owner directives 2026-12-13: establish private engineering control distinct from administration, independent technical ownership/recovery, support escalation, direct complaints and a platform constitution; upload plan first, then proceed. [Development plan](GOV_ENG_DEVELOPMENT_PLAN.md), [draft constitution](GOV_ENG_01_CONSTITUTION_V0_1.md), [foundation runbook](GOV_ENG_02_TECHNICAL_ACCESS_RUNBOOK.md). GOV-ENG-01 constitutional draft prepared, ratification pending. GOV-ENG-02 offline registry implemented at apps/api/scripts/acceptance/engineering/technical-registry.ts, regression tests authored, execution and exact-head CI pending; independent provider verification outstanding. GOV-ENG-03/04 first slice: isolated default-off engineering Worker, independent signed Access assertion verification, expiring read-only subject grants, twelve protected catalogue pages, seven regression tests authored; hosted CI pending. Provider MFA policy, grants provisioning/revocation, private hostname, durable audit, browser and staging acceptance remain pending. GOV-ENG-05/06 first slice implemented: fixed Cloudflare read metadata and separate read-only Hyperdrive diagnostics (branch/database/role match, bounded catalog and migration ledger), independently disabled; eight synthetic tests authored. Previous head CI/CD Typecheck API failure in TextDecoder corrected; exact-head CI pending. Provider/role provisioning, uptime/backlog/cron telemetry, restore verification and staging acceptance pending. GOV-ENG-07–14 pending. No new runtime route, role grant, migration, provider mutation, merge, deployment, activation or policy publication.

## LOY-CAM-01 — Comprehensive Customer Account Management

Owner directive 2026-12-13: expand Business Account → Loyalty → Accounts → Manage through LOY-CAM-01A–G, preserving purchase/adjustment, the existing loyalty and consent systems, business scope and permission gates. First slice (01A, parts of 01B/F): business-scoped workspace read, membership state, existing purchase/adjustment actions and paginated ledger history; regression tests authored, execution and hosted CI pending. Batch 02 (01B): business-specific read-only eligibility and reward history implemented using the customer wallet rules and a single-account tenant-scoped query; existing QR/code handover remains the only operational path linked here. Integration and RBAC tests authored; hosted CI and browser validation pending. Batch 03 (01C, first slice): authoritative existing membership lifecycle timestamps in the management workspace, membership mapping validation, purchase presentation guard, and existing membership gate rechecked inside the earned-entitlement handover transaction using membership-first row locking. Tests authored for all five inactive states, preservation of reward/points and restricted workspace rendering. CI and browser validation pending. Existing adjustment authority remains unchanged. New staff warning/suspension/revocation/restoration transitions, their reason and notice requirements, retention and consent policy are not implemented or activated; the current repository only provides customer leave and consented rejoin, not an approved staff enforcement contract. Existing lifecycle dates are not a complete immutable enforcement history. Batch 04+05 (01DE first combined slice): dedicated business/account-scoped report intake, bounded reason taxonomy reused from existing moderation (proposed), optional owned purchase evidence, request replay protection, independent platform admin queue/detail/review and atomic case-only audit events. Initial submitter is business-wide system Owner; manager delegation requires a separate approved permission. Draft migration 0168 (renumbered after main's 0167 locale preference migration), journal and Drizzle schema committed, never applied to shared databases. LOYALTY_ACCOUNT_REPORTS_ENABLED defaults off; no global sanction, membership or balance writes. Test cases authored for validation, route RBAC, tenant/evidence isolation, replay, conflict-of-interest, review finality, audit privacy and value preservation. No customer notices, appeals, UI or approved report retention/erasure implementation yet; report is an allegation and review outcome does not impose discipline. Report retention (including RESTRICT FKs), runtime grant and migration validation, privacy, delegated management, localization and customer notice/appeal contracts must close before activation. Remaining: direct in-workspace authorized handover subject to existing proof requirements; membership warnings, restrictions, revocation and consent-safe restoration; business reports, notices/appeals and administrative audit; browser/mobile/RTL and cross-tenant acceptance. No policy activation, shared migration, main merge or deployment. Do not assume new enforcement authority.

Recovery 2026-12-13: PRs #882, #883 and #884 were squash-merged into successive development branches, not main. #881 at 53ebde7 passed 25/25 hosted workflows, covering 01A/B only. 01C/DE reconciled onto #881; latest main integrated, including 0167 locale preferences. Report migration renumbered to 0168. Validate new exact head. CI, migration rehearsal, runtime grants, interfaces, notices/appeals and retention decisions remain release gates. No merge to main or deploy authorized.

## I18N-GLOBAL-FINAL — Controlled global-language runtime

Owner directive, 2026-12-13: integrate the twelve existing priority drafts beside English, Spanish, French and Arabic; preserve the established locale preferences, legal documents, and business safeguards; and keep all new production choices off pending technical, native-language and Owner approval. [Runtime preparation and per-language evidence](I18N_GLOBAL_FINAL_RUNTIME.md). No merge, deploy, activation or shared migration authorized.

## BRANCH-PRO-01 — Professional Branch Management and Operational Workspace

Owner supplied the BRANCH-PRO-01 brief on 2026-12-12 and authorized implementation via “Implement both.” First independent slice: professional tenant branch directory and detail, explicit branch location/status, staged creation review, scope-safe team and cashier summaries, branch reporting and existing QR/settings controls. [Authoritative implementation scope and outstanding work](BRANCH-PRO-01_WORKSPACE.md). No merge, deploy, shared migration or feature activation.

## BRANCH-PRO-03 — Branch access details and cashier credential management (Owner directive 2026-12-13; development and testing only)

Persistent, owner-accessible Access Details on every authorized branch card and the branch workspace: the existing business access code and the cashier usernames assigned to that branch, masked by default with Show, Hide and Copy, fetched only after the section is opened (never in the initial page payload), plus Set new password. It reuses the existing `/cashier-accounts` API unchanged (`cashier:manage`, business-wide access, the 5-minute administrator password proof, audit without secrets, session revocation on reset); no branch-level shared credential exists or was invented, and no password is stored in recoverable form or returned. Replacing a password keeps the account, its branch assignments and its history. Dependency note: no BRANCH-PRO-02 work is present on main; this block builds on BRANCH-PRO-01 and CASHIER-AUTH-02. No migration, no runtime-role change. Nothing merged, deployed or migrated on a shared database.

| Id | Item | Status |
| --- | --- | --- |
| BRANCH-PRO-03-A | `AccessDetails` component on the branch card and workspace, shown only with `cashier:manage`; web server actions forward to the existing API; en, fr, es, ar and the 12 offline drafts | implemented, tested (unit, local) |
| BRANCH-PRO-03-B | Authorization and tenant isolation, reauthentication, audit without secrets: covered by the existing managed-cashier integration suite; new test that a replacement keeps the account, assignments and history | implemented, tested (PostgreSQL integration, local) |
| BRANCH-PRO-03-C | Browser acceptance (owner journey, Show/Hide/Copy, set password, cashier signs in with the new password, Arabic RTL, mobile) | see release record |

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
| CP2-04 | Moderator image preview and stack validation (Owner directive 2026-12-09, release authorization NOT GRANTED). Built: `GET /platform/network-moderation/revisions/:id/image` (`network:moderate`, submitted revisions only) behind a same-origin proxy and a `ReviewImage` panel in the moderation workspace (missing image shows a visible "do not approve" alert; approve/reject workflow and the 2-approval rule unchanged). Integration journey steps 1–10 against PostgreSQL (`community-post-image-journey.integration.test.ts`). Local browser acceptance (desktop, mobile, Night, Day; revocation and restoration) 8 of 8 on a disposable local stack (`apps/web/e2e-local`, not in CI). Hosted CI via temporary draft PR #832 into `main` (head `3009be9c`): 29 of 29 checks passed. #832 is not to be merged; #831 is not retargeted. Re-run 2026-12-10 on `main` `4b520512` (Owner request): integration journey 3 of 3, focused unit tests (API 476, web 88), local browser 8 of 8 after fixing a race in the spec (the moderator step closed the browser before the text-only approval finished); no product defect found. | implemented, tested, CI verified (integration PR #832, 29 of 29, since closed unmerged; and #831, 29 of 29), merged with #831 (`f9469b5a`); not deployed, activated or accepted |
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
| LC-01A | Governance data model and API (migration 0155): documents, versions, lifecycle, two-person publication, audit events, public reads (published only) | implemented; tested on a disposable local database (13 integration, 4 unit); CI verified (28/28 at c6535c549974); merged (#839); migration not applied to any shared database |
| LC-01B | Public Legal Center (/legal, per-document pages, history, version-matched download, footer, i18n, Day/Night, RTL) | implemented; tested (unit + component); browser-checked locally against a stub API with synthetic text; CI verified (28/28 at c2c63025a4cb); merged (#840); not deployed |
| LC-01C | Platform Legal Administration Console (/platform/legal: registry of the 14 documents, draft editor with plain-text preview, submit / return / approve / publish with separation of duties, translation approval shown separately, external review reference, version history, audit history); additive read routes only, no migration | implemented; tested (API route integration on a disposable local database, web unit + component); browser-checked against the REAL API and a disposable local database with synthetic text (68/68); merged (#841, Owner, 2026-12-10) |
| LC-01D | Global acceptance at registration (customer email sign-up): Terms checkbox, Privacy presented separately, unchecked optional marketing, version-bound records in the existing `consent_grants` ledger (migration 0156 widens the purpose check only; NOT applied to any shared database), server-enforced, gate `LEGAL_ACCEPTANCE_ENABLED` off by default and inert while Terms/Privacy are unpublished, re-acceptance page. Business (staff) sign-up deliberately left to LC-01G. | implemented, tested (API unit + real-Postgres integration 7/7, web unit); browser acceptance run locally against the real API and a disposable Postgres with SYNTHETIC documents (gate off, gate on and inert, gate on with Terms/Privacy published, stale version, re-acceptance, mobile, Night, Arabic RTL: all checks passed; record in docs/architecture/builds/TENTASHIP/LEGAL_CENTER_01D_ACCEPTANCE.md); CI verified (28/28 at 623a2a3de0ff); merged (#842, Owner, 2026-12-10); migration 0156 not applied to any shared database; not deployed |
| LC-01E | Programme-specific loyalty consent disclosure: the join shows and records business identity, active programme (type, version, expiry), and the published Terms/Privacy versions in the existing `join_loyalty` consent metadata (digest-pinned, server-enforced, gate `LOYALTY_JOIN_DISCLOSURE_ENABLED` off by default, no migration, no new wording; QR and invitation joins). See docs/architecture/builds/TENTASHIP/LEGAL_CENTER_01E_PROGRAMME_CONSENT.md | implemented; tested (real-Postgres integration 7/7, API unit 5498, web unit 2410); browser acceptance run locally against the real API with synthetic documents (QR join, 13/13); not CI verified; not merged |
| LC-01F | Community joining bridged to published terms | implemented; tested (API integration 8/8, web 7 new, full suites green); not CI verified; not merged. See `LEGAL_CENTER_01F_COMMUNITY_BRIDGE.md` |
| LC-01G | Business Services Agreement acceptance at business creation (`business_agreement_acceptances`, migration 0157 NOT applied to any shared database; gate `BUSINESS_AGREEMENT_ENABLED`, off, not in wrangler.toml) kept separate from customer Terms and B2B terms; read-only B2B terms status | implemented; tested (API integration 10/10, web 9 new, full web unit green); not CI verified; not merged. See `LEGAL_CENTER_01G_BUSINESS_AND_B2B.md` |
| LC-01H | Customer Privacy and Consent Preferences page reconciled with the existing `consent_grants` ledger (no second ledger): platform marketing grant/withdraw with stale/duplicate/reactivation protection, business marketing and loyalty withdrawals via existing routes, Community hide-only, rights-request intake (`privacy_rights_requests`, migration 0158 NOT applied to any shared database), honest cookie statement; gate `PRIVACY_CENTER_ENABLED` (off, not in wrangler.toml) | implemented; tested locally; not CI verified; not merged; not deployed; not activated; not accepted. See `LEGAL_CENTER_01H_PRIVACY_PREFERENCES.md` |
| LC-01I | Per-language translation approval status panel on Legal Center pages (from recorded approvals only; additive `translationStatus` on the public index), contextual legal links (Community Standards at the business post composer, Privacy Policy on the customer feedback form), 7 keys with unapproved 12-locale drafts | implemented; tested locally; not CI verified; not merged; not deployed; not activated; not accepted. See `LEGAL_CENTER_01I_TRANSLATION_STATUS_AND_CONTEXT_LINKS.md` |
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

## COMMUNITY-SCREEN-01 — Smart screening and direct publication (Owner directive, 2026-12-10, HIGH, development only)

Owner directive: replace routine manual approval of business Community posts with a live Community Rules Checker (password-strength style, per-check Passed / Needs correction / Checking / Review required, progress indicator, actionable text, never presented as legal or safety certification) and server-authoritative direct publication for eligible posts, keeping targeted review for uncertain, serious, reported or high-risk content. Workflow DRAFT → VALIDATING → ELIGIBLE → PUBLISHED, with CORRECTION_REQUIRED, REVIEW_REQUIRED → APPROVED / REJECTED and PUBLISHED → REPORTED → REASSESSMENT. Server validates every request independently (never trusts client checklist results), idempotent and concurrency-safe, fails safe on timeout, records decisions with policy versions and reasons without retaining sensitive content. Administrators keep policy, flagged posts, reports, appeals, serious violations and enforcement. My Posts redesign keeps image, link and language support, branding, mobile, RTL and Day/Night. Routine approval may be removed only after the replacement policy is authorized and validated. Reconcile the approved moderation architecture first; do not bypass the platform-controlled approval rule by changing a button or frontend state. Dedicated draft PR; no merge, deploy or activation without explicit Owner authorization; no change to production moderation rules.

Full reconciliation, conflicts, required changes and roadmap: `COMMUNITY_SCREEN_01_RECONCILIATION_AND_ROADMAP.md`.

| ID | Block | Status (strict) |
|---|---|---|
| SCREEN-01A | Reconciliation of moderation architecture, conflicts C-1 to C-6, exact server/database/policy changes, Owner decisions SCR-D1 to D9, roadmap | implemented; merged (documentation only, PR #849) |
| SCREEN-01B | Shared deterministic checker, versioned policy and decision tables (migration 0159), server preview and recorded-screening routes behind `COMMUNITY_SCREENING_ENABLED` (off); no publication authority change (`COMMUNITY_SCREEN_01B_CHECKER_AND_POLICY_TABLES.md`) | implemented; tested (local disposable PostgreSQL); CI verified; merged (PR #850) |
| SCREEN-01C | Live checklist, progress, preview and corrections in My Posts (manual approval unchanged) (`COMMUNITY_SCREEN_01C_LIVE_CHECKLIST.md`) | accepted (Owner directive 2026-12-11); implemented; tested (local web suite, real-server browser acceptance incl. Arabic/RTL, Night and Day, control closed); CI verified (25/25 on 39597846); PR #853; not merged at time of writing |
| SCREEN-01D | Content Policy and Eligibility Specification (Owner naming, 2026-12-11): policy, eligibility, enforcement and appeals, architecture amendment proposal, dependencies (`COMMUNITY_SCREEN_01D_DEPENDENCIES_AND_ACCEPTANCE.md`). The earlier 01D engineering scope (risk tiers, fail-safe, escalation-only assessment) moves to SCREEN-01E items E-3 and E-4 | implemented (documentation only); draft PR; not accepted |
| SCREEN-01E | Direct-publication path, trigger migration, idempotency, independent control (off) | implemented and tested locally (see the SCREEN-01E section); CI pending on the draft PR; not merged; migration 0160 not applied to any shared database; control `COMMUNITY_DIRECT_PUBLICATION_ENABLED` not activated; web copy item E-7 deferred |
| SCREEN-01F | Reports on business posts, reassessment, suspension | implemented; tested; CI verified; merged (#856, squash `0b9c2e4d`). Not deployed, not activated; migrations 0160 and 0161 not applied to any shared database |
| SCREEN-01G | Appeals and administrator policy/enforcement console | implemented; tested; CI verified; merged (#856). Not deployed, not activated |
| SCREEN-01H | Browser and regression acceptance in a disposable environment | implemented (API integration and regression only); tested; CI verified; merged (#856). Browser acceptance of the web screens: see COMMUNITY-SCREEN-WEB-01 |

## SCREEN-01B closure and SCREEN-01C readiness (Owner directive, validation and release preparation only)

Directive: confirm required hosted checks on the latest heads of #847, #848 and #850, investigate failures, reconcile with `main`, verify no conflicts, no missing migration dependency, no duplicated stacked commits, no change to publication authority and no activation of `COMMUNITY_SCREENING_ENABLED`; preserve the existing moderation system as authoritative; prepare the SCREEN-01C plan (`COMMUNITY_SCREEN_01C_IMPLEMENTATION_PLAN.md`); no new development block, merge, deploy, shared migration, activation or legal publication.

| ID | Item | Status (strict) |
|---|---|---|
| SCREEN-01B closure | CI on latest heads of #847, #848, #850; mergeability and stack checks | CI verified; merged (PRs #846 to #851) |
| SCREEN-01C plan | Implementation plan for the live checklist in My Posts | implemented; merged (documentation only, PR #851); implementation not authorized |

## SCR-OWNER-2026-12-11 — Owner rulings on SCR-D1 to D4 and D8 (recorded 2026-12-11)

Record: `COMMUNITY_SCREEN_01_OWNER_DECISION_RECORD.md` (status: proposed for Owner confirmation; contains the Owner-supplied draft "User Responsibility and Platform Moderation" text, unreviewed and unpublished).

| ID | Item | Status (strict) |
|---|---|---|
| SCR-D1 | N-03 amended to risk-based direct publication of eligible, clean text posts; human moderation retained; approval triggers not bypassed | Owner ruling recorded (conditional); nothing implemented |
| SCR-D2 | NETWORK-00 section 2 amended for deterministic, policy-versioned eligibility; model may only escalate | Owner ruling recorded (conditional); nothing implemented |
| SCR-D3 | Versioned Community content policy for Owner approval and legal review | Owner ruling recorded; policy drafted 1.0.0-draft.1 (SCREEN-01D); not approved, not legally reviewed |
| SCR-D4 | Direct-publication eligibility: active account, published profile, verified identity, no suspension, no disqualifying enforcement history | Owner ruling recorded; specified in SCREEN-01D with proposed thresholds, expiry and appeal effects; thresholds not approved; enforcement ledger not built |
| SCR-D8 | Community terms acknowledgement validation, enforcement off until terms approved | Owner ruling recorded; acknowledgement record and validator implemented and tested locally (SCREEN-01E, `business_posting_acknowledgements`, `CommunityPostingTermsService`); enforcement off (`termsAcknowledgementRequired=false`); no route or screen; terms not approved or published |
| SCREEN-01C | Live checklist in My Posts (step 1 of the Owner's implementation order) | accepted (Owner directive 2026-12-11); implemented; tested; CI verified; PR #853 not merged at time of writing |

## SCREEN-01D — Community screening policy finalization (Owner directive 2026-12-11; policy and architecture preparation only)

Directive: reconcile SCR-D1/D2/D3/D4/D8 with the Community architecture; define objective requirements and prohibited categories; eligibility and clean-enforcement-history rules; deterministic verdicts, policy versions and audit; targeted human review; author responsibility; Tentaship's authority to restrict or remove (subject to applicable law, without claiming that user responsibility removes every Tentaship obligation); reporting, notices, appeals, reinstatement; Community terms and the Legal Center; the exact N-03 and NETWORK-00 amendments. Restrictions: no direct-publication implementation, no SCREEN-01E, no merge, deployment, shared migration, activation or publication-policy change.

| ID | Item | Status (strict) |
|---|---|---|
| SCR-01D-P1 | Community Content Policy 1.0.0-draft.1 (`COMMUNITY_CONTENT_POLICY_V1_DRAFT.md`) | implemented (documentation only); not approved; not legally reviewed |
| SCR-01D-P2 | Direct-Publication Eligibility Specification (`COMMUNITY_DIRECT_PUBLICATION_ELIGIBILITY_SPEC.md`), thresholds proposed | implemented (documentation only); thresholds not approved |
| SCR-01D-P3 | Enforcement and Appeals Matrix (`COMMUNITY_ENFORCEMENT_AND_APPEALS_MATRIX.md`) | implemented (documentation only); not approved |
| SCR-01D-P4 | Architecture amendment proposal: N-03, D-14, NETWORK-00, trigger authority change, terms reconciliation (`COMMUNITY_SCREEN_01D_ARCHITECTURE_AMENDMENT_PROPOSAL.md`) | implemented (documentation only); not ratified; existing documents not edited |
| SCR-01D-P5 | Dependencies, acceptance criteria and approvals register (`COMMUNITY_SCREEN_01D_DEPENDENCIES_AND_ACCEPTANCE.md`) | implemented (documentation only) |
| SCR-01D-OA | Owner approvals OA-1 to OA-12 | not decided |
| SCR-01D-L | Legal dependencies L-1 to L-11 | not started (counsel) |
| SCR-01D-D | D-C read-only confirmation of `business_verifications` in shared environments | not started; needs Owner-approved read access |
| SCREEN-01E | Direct-publication path | authorized by the Owner 2026-12-11 ("Authorize SCREEN-01E"); implemented and tested locally; see the SCREEN-01E section |

## SCREEN-01E — Direct-publication build (Owner authorization 2026-12-11; build only, control off, nothing activated)

Closure document: `COMMUNITY_SCREEN_01E_DIRECT_PUBLICATION_BUILD.md`. Rollback evidence: `rollback/0160_rollback.sql` (rehearsed on a disposable database: schema identical to the 0159 baseline).

| ID | Item | Status (strict) |
|---|---|---|
| SCR-01E-E1 | Publication policy bundle table (`publication_policy_bundles`; immutable, one active, Owner and counsel references required to activate) | implemented; tested locally (real PostgreSQL); not applied to a shared database; no bundle exists, none activated |
| SCR-01E-E2 | Enforcement ledger (`community_enforcement_actions`, append-only) and deterministic level computation; business rejections and removals recorded | implemented; tested locally; ledger rows are written by moderation once 0160 is applied; thresholds are the proposed defaults, not approved |
| SCR-01E-E3 | Risk-tier wording lists RT-01 to RT-09, structural RT-10 to RT-12, language-coverage rule, fail-safe on unknown facts | implemented; tested locally; wording lists are proposed and not approved |
| SCR-01E-E4 | Pure `evaluatePublication`, server-side facts reader, decision record with facts snapshot and hash (`community_publication_decisions`, append-only, no post text) | implemented; tested locally |
| SCR-01E-E5 | Publication service wired into business submit, idempotency, trigger change (second evidence path, business posts only), independent control `COMMUNITY_DIRECT_PUBLICATION_ENABLED` (default off, exact "true", not in wrangler `[vars]`), rollback migration | implemented; tested locally; trigger authority change still needs Owner ratification of the 01D amendment proposal before any shared migration; not activated |
| SCR-01E-E6 | Terms acknowledgement record and validator (SCR-D8), enforcement off | implemented; tested locally; no route, no screen; terms not approved or published |
| SCR-01E-E7 | UI copy conditional on the real outcome | PARTIALLY COMPLETE: the existing screens already show the real server outcome (live or awaiting review) and an aborted correction maps to the existing validation message; the static sentences that say every post is reviewed are unchanged (accurate while the control is off); rewording needs Owner-approved copy in 12 languages (follow-up SCREEN-01E-W) |
| SCR-01E-W | Web copy for direct publication (intro, footnote, post-submit message), 12-language drafts and i18n gate update | not started; not authorized; needs Owner-approved wording |
| SCR-01E-CI | Hosted CI on the draft PR | CI verified (29/29 on head 0456b526); merged by the Owner (#855). Not deployed, not activated |
| SCR-01F-1 | Reports on business posts: `business_post_reports` (customer reporter, code-owned reasons, urgent/normal, duplicate collapse, per-customer daily limit, no post text, reporter never exposed), `POST /network/reports/:handle` behind the Feed and distribution controls and a verified phone | implemented; tested locally (real PostgreSQL); migration 0161 not applied to any shared database |
| SCR-01F-2 | Moderator triage (`/platform/network` reports queue, stateless re-screen with the current policy, hide pending review for urgent reports with NO enforcement event, dismiss with restore, confirm with ledger event) | implemented; tested locally |
| SCR-01G-1 | Statements of reasons: `community_moderation_notices` (append-only; rejection, removal, level change, appeal outcome) written in the same transaction as the ledger event by the existing reject/suspend paths and by report confirmation; business reads them at `GET /network/business-posts/notices` | implemented; tested locally; no web screen; the registered-contact channel is not built |
| SCR-01G-2 | Appeals: `community_appeals` and `community_appeal_decisions` (append-only), one per notice, 30-day deadline (proposed; trigger enforced), reviewer separation by trigger (not the decider, filer or any approver of the post), administrator required for S1 or level 2, overturn voids the event and restores a removed post only if still live and freshly screened clean, modify records a replacement that can be appealed again | implemented; tested locally; deadline, timeframe and S1 rule are PROPOSED, not approved |
| SCR-01G-3 | Administrator reinstatement route | NOT BUILT: the matrix says S1 clears only by explicit reinstatement and "minimum 365 days", but the ledger already expires an S1 after 365 days, so the two statements conflict. Needs an Owner ruling |
| SCR-01F-4 | Reports by business users on other businesses' posts | NOT BUILT: only signed-in customers can report in this block. Needs authorization |
| SCR-01F-W / 01G-W | Web screens and copy: report button, moderator triage and appeal queues, business notices and appeal form, 12-language copy, i18n gate | superseded by COMMUNITY-SCREEN-WEB-01 below (customer report button and business notices and appeal built; moderator queues NOT built) |
| SCR-01H | Acceptance: real-PostgreSQL integration (12 tests), regression suites, rollback rehearsal | implemented; tested locally. Browser acceptance NOT RUN: no web screen exists to test |
| SCR-01FGH-CI | Hosted CI on the batch PR | CI verified (29/29 on head `0a8f7c35`); merged by the Owner (#856, `0b9c2e4d`). Not deployed, not activated |

## COMMUNITY-SCREEN-WEB-01 (Owner directive, authorized 2026-12-11; development only)

Directive: web experience for direct publication (SCREEN-01E-W), reports (01F-W) and notices and appeals (01G-W) in one batch and one PR. Do not merge, deploy, activate controls, apply shared migrations, activate direct publication or publish the Community Terms. Server stays authoritative. Machine-assisted drafts are not legally approved.

| ID | Item | Status (strict) |
|---|---|---|
| WEB-01-1 | Dependency validation of #856 | CI verified (29/29); merged (`0b9c2e4d`) |
| WEB-01-2 | Server-side addition: the author's post view carries the recorded publication decision as codes only (`publication`); empty and read-free while migration 0160 is absent | implemented; tested locally (real PostgreSQL); CI verified (30/30 on head `d05c8a34`); not merged |
| WEB-01-3 | Direct-publication states in My Posts: Ready to publish, Correction required, Targeted review required (reason groups, no raw codes), Published, Publication unavailable, Terms acknowledgment required (display only; no enforcement), Business ineligible | implemented; tested locally (unit and component); CI verified (30/30 on `d05c8a34`); not merged |
| WEB-01-4 | Customer Report Post (accessible form, ten permitted reasons, optional note, generic confirmation, rate-limit message, reporter never shown) | implemented; tested locally; CI verified (30/30 on `d05c8a34`); customer screens only; not merged |
| WEB-01-5 | Business Notices page and tab: action taken, rule, statement of reasons, date, automated-check disclosure, appeal availability and deadline, appeal form and status; limits stay server-enforced | implemented; tested locally; CI verified (30/30 on `d05c8a34`); not merged |
| WEB-01-6 | Responsibility notice in My Posts and Notices (Owner's exact principle; no claim that the platform has no responsibility) | implemented; tested locally; CI verified (30/30 on `d05c8a34`); not merged |
| WEB-01-7 | Copy: 77 keys in en, fr, es, ar and the 12 draft locales (hi, ur, fil, bn, sw, lg, tr, de, pt, ru, id, zh-Hans); i18n gate pinned to 3325 keys and 39900 strings | implemented; tested locally; CI verified (30/30 on `d05c8a34`); machine-assisted drafts, NOT legally approved, NOT activated |
| WEB-01-8 | Real-Chromium acceptance: en, fr, es, ar, Day and Night, desktop and mobile (static fixtures; the open Report form and the live appeal submission are covered by jsdom component tests, not by the browser spec) | tested locally (16 specs); CI verified (30/30 on `d05c8a34`) |
| WEB-01-9 | Moderator triage and appeal queues in the platform console | superseded by COMMUNITY-SCREEN-WEB-02 below |
| WEB-01-10 | Reinstatement route, business-user reporters, registered-contact notices | NOT BUILT: need a ruling or authorization |
| WEB-01-CI | Hosted CI on the draft PR (#858) | CI verified (30/30 on head `d05c8a34`); not merged; not deployed; not activated |

## COMMUNITY-SCREEN-WEB-02 (Owner authorization 2026-12-11; development only)

Authorization: "Authorize COMMUNITY-SCREEN-WEB-02". Scope as proposed in the WEB-01 report: the English-only platform moderator queues for reports and appeals on business posts. Stacked on the WEB-01 branch (#858). No API change. Do not merge, deploy, activate or apply migrations.

| ID | Item | Status (strict) |
|---|---|---|
| WEB-02-1 | Reports queue (`/platform/network-moderation/reports`): urgent first, reasons, counts, re-screen with the current policy, hide pending review (urgent only, no enforcement recorded), dismiss, confirm violation and remove; confirmation required; no reporter or post text | implemented; tested locally; not merged |
| WEB-02-2 | Appeals queue (`/platform/network-moderation/appeals`): statement, original reason, required reviewer, uphold, overturn or modify (replacement reason), reason shown to the business, confirmation; reviewer separation and the administrator rule stay server-enforced | implemented; tested locally; not merged |
| WEB-02-3 | English only, like the rest of the platform console (no translation keys added) | implemented |
| WEB-02-CI | Hosted CI (carried by #861) | CI verified (27 of 27 checks, head `9f519d7f`, PR #861 based on `main`); not merged on `main`; not deployed; not activated |

## COMMUNITY-SCREEN-WEB-03 (Owner authorization 2026-12-11; development only)

Authorization: "Authorize COMMUNITY-SCREEN-WEB-03". Scope as proposed in the WEB-02 report: a real-browser acceptance spec for the platform moderator queues. Test-only; no product change. Stacked on WEB-02 (#859).

| ID | Item | Status (strict) |
|---|---|---|
| WEB-03-1 | Real-Chromium spec of the reports and appeals queues (static fixtures, desktop and mobile): groups and urgency, conditional Hide control, labelled controls, decision fieldset, long and bidirectional text, empty states, no overflow | implemented; tested locally (6 specs); not merged |
| WEB-03-2 | Live-API and submit-flow browser run of the console (needs wrangler, Next dev server, seeded Postgres) | NOT RUN: not part of this block |
| WEB-03-CI | Hosted CI (carried by #861) | CI verified (27 of 27 checks, head `9f519d7f`); not merged on `main`; not deployed; not activated |


## COMMUNITY-SCREEN-WEB-04 (Owner authorization 2026-12-11, "Option A: Live-API browser acceptance testing"; development only)

Authorization: complete the Community moderation journey in real browsers against a live local API and a disposable PostgreSQL database (migrations 0160 and 0161 applied to that disposable database only); verify persistence, authorization, tenant isolation, audit and disabled controls; fix demonstrated defects; run regression tests. Restrictions recorded: no production customer data; no shared-database migration; direct publication not activated; no merge or deployment. Stacked on WEB-03 (#860).

| ID | Item | Status |
|---|---|---|
| WEB-04-1 | Live journey spec `apps/web/e2e/acceptance/community-moderation-live.spec.ts` (opt-in) and disposable seed `apps/api/scripts/community-moderation-live-seed.ts` (refuses any non-local, non-`e2e*` database): owner posts, one platform approval (a business post needs one), verified customer reports, moderator confirms removal, notice, appeal, independent administrator overturns, post restored | implemented; tested locally (7 of 7, desktop Chromium, live API, disposable DB); not merged |
| WEB-04-2 | Negative paths verified live: anonymous 401, unverified customer 403 (no row), support role and business owner refused on the moderator routes, repeat approval refused, another business gets 404 on the notice and appeal and sees no notices, header spoofing refused, blank appeal refused, duplicate appeal 409, original reviewer refused on the appeal (403), Feed off or distribution off gives 404 on reports, publishing off gives 404 on post creation while notices stay readable | tested locally; not merged |
| WEB-04-3 | Defect fixed: the report confirm, dismiss and hide audit rows were lost because the 22-character post handle was passed as the uuid `audit_log.entity_id`; the handle now goes in the audit details (`apps/api/src/platform/network-moderation.routes.ts`) | implemented; tested locally (live spec asserts the row and its handle); not merged |
| WEB-04-4 | Not covered by this block: the customer report is not written to `audit_log` (it is in `business_post_reports`); level-2 appeal needing administrator, report rate limit and hide-pending-review are covered by the existing PostgreSQL integration suite, not re-driven in a browser; mobile viewport not re-run live; business-user reporters, reinstatement route and registered-contact notices remain unbuilt | recorded |
| WEB-04-CI | Hosted CI | CI verified (27 of 27 checks, head `9f519d7f`); PR #861 is a draft based on `main`; not merged; not deployed; not activated |

## COMMUNITY-SCREEN FINAL RELEASE READINESS (Owner directive 2026-12-11; preparation only)

Directive: verify the latest remote commit and hosted CI, confirm WEB-02/03/04 are in the diff against `main`, check the stacked merges lost nothing, prepare the production migration assessment, inventory deployable work, keep unapproved features inactive. No merge, no shared-database migration, no deployment.

| ID | Item | Status |
|---|---|---|
| REL-0161-1 | Head `9f519d7f` of #861 verified remote; hosted CI 27 of 27 green; diff against `main` is 15 files containing WEB-02, WEB-03 and WEB-04; every file of the stacked branches is present, nothing deleted against `main` (`main` holds WEB-01 only: the stacked merges of #859 and #860 landed in their base branches) | CI verified; not merged |
| REL-0161-2 | Pending range on production and staging is 0154-0161 (8 migrations), not 0155-0161: ledger is 154 rows (0000-0153) on both, read-only `SELECT` only | verified (read-only) |
| REL-0161-3 | Migration assessment `RELEASE_PREPARATION_0154_0161_2026-12-11.md` with sequential-upgrade rehearsal from ledger 154, clean-replay schema equality, rollback script `rollback/0154_0161_rollback.sql` (single transaction, data-loss guard), rollback-to-schema equality, re-apply | prepared and tested locally (disposable PostgreSQL 16); NOT executed against any shared environment; no restore point taken |
| REL-0161-4 | Inventory of the 34 commits on `main` since the last production deploy (`305bd376`), their controls and posture on deploy | recorded; nothing deployed or activated |
| REL-0161-5 | Open questions for the Owner: restore point and staging first; whether Report Post, Notices and the queues need their own control (they follow the already-enabled Feed controls); reinstatement route, business-user reporters, registered-contact notices; legal text and draft-locale approval | open |

#### REL-0161 staging release (Owner authorization 2026-12-12; staging only)

| ID | Item | Status |
|---|---|---|
| REL-0161-6 | #861 merged by the Owner as `fdffb85d`; hosted CI/CD on that main commit succeeded | merged; CI verified |
| REL-0161-7 | Staging restore point `snap-sweet-hat-aub6tvhu` (Neon, staging branch `br-bold-water-aukjlvw3`, LSN `0/D098DB0`, full_size 51339264) taken before migration, ledger was 154 rows | tested (listed with size) |
| REL-0161-8 | Migrations 0154-0161 applied to staging by `migrate-staging.yml` run `48919250169` on `fdffb85d`; ledger read back 162 rows, last created_at 1796982243311, 15 new tables present; `db:verify:production` reported 162 applied (149 exact hash matches; the 13 differences are historical files 0000-0006, 0011, 0012, 0018-0021, none in this release; all eight new migrations match exactly) | deployed to staging; tested |
| REL-0161-9 | Runtime role `echogrid_app_runtime` provisioned on staging as NOLOGIN only (no login, no password, no Hyperdrive cutover); executed through a generated compact copy of the reviewed grant list because staging credentials are not available in the session; staging per-table grant digest equals the digest produced by the reviewed `provision-runtime-role.sql` on a disposable database at ledger 162 (240 tables, md5 `1cedb4387a433fa7276a2f9794b96710`); the full `verify-runtime-role.sql` returned zero violations on that disposable database and flagged a deliberately added extra privilege | tested on a disposable database; staging checked by catalog and digest, the full verify script was not run against staging itself |
| REL-0161-10 | `deploy-staging.yml` run `48948647928` on `fdffb85d` (API, web, cashier Workers): staging smoke and cashier host-isolation smoke succeeded; the earlier attempt `48947284326` failed at the API deploy because R2 was not enabled on the Cloudflare account (code 10136), which the Owner enabled before the retry | deployed to staging; tested |
| REL-0161-11 | Unauthenticated staging probes: health 200; routes for feed, reports, business posts, post images, moderator queue, platform legal and community answer 401 without a token; public legal terms answers 200 with published null | tested |
| REL-0161-12 | The four new controls (`COMMUNITY_DIRECT_PUBLICATION_ENABLED`, `COMMUNITY_SCREENING_ENABLED`, `COMMUNITY_POST_IMAGES_ENABLED`, `LEGAL_ACCEPTANCE_ENABLED`) are absent from every wrangler config and were not activated; read from source configuration, not from live Worker settings | tested (source) |
| REL-0161-13 | Authenticated staging journeys (posting, reporting, notices, appeals, post images, customer and cashier operations) NOT exercised on staging: no staging credentials, new publication path closed by design. Evidence remains the 7 of 7 disposable-database journey and CI | not run on staging |
| REL-0161-14 | Production go/no-go: no-go pending the Owner ruling on Report Post, Notices and moderator queues (they ride the already-true Feed and distribution controls and open on a production deploy), a production restore point and the Owner's explicit migrate and deploy instruction. Production untouched | open |

### CUSTOMER-FLOAT-ANDROID-01 — Native Android floating customer card

Owner authorized isolated development and emulator testing on 2026-12-11. Baseline `e8edcf7`: installable web app, no Android wrapper. A standalone native Android companion reuses first-party rotating customer sessions, wallet and signed identity QR. Scope: opt-in overlay, minimize/move/stop, business and reward status, explicit QR reveal, screen-lock and permission cleanup, no customer transaction authority. Track implementation, host gate, Android checks and release readiness independently. No merge, deployment, shared migration, activation or publication authorized.


#### CUSTOMER-FLOAT-ANDROID-01 follow-up — Universal customer card at the counter (2026-12-12)

Owner approved a QR-only presentation: the optional Android bubble and standalone home-screen entry both require explicit reveal of the same Tentaship customer identity. No merchant chooser, balance, or reward status on either native entry. The authorized cashier’s own business/branch determines the scanned membership; show only that business’s read-only card with its published design or default and its reward status. Keep points and redemption in their existing authorized cashier controls and never enroll by scanning alone. Retain the existing off-by-default Android control and existing feature/authorization gates. Separate synthetic emulator evidence from signed-in physical acceptance; no merge, deployment, activation, or publication.

## BUSINESS-PUBLISH-01 — Business publication and Community publishing (Owner directive 2026-12-12; development only)

Principle recorded verbatim: "One registered business, one authoritative business identity, multiple publication channels." Owner authorization: development only; no merge, shared migration, production deployment or unapproved feature activation. Branch `claude/business-publish-01` from main `cae52084`. No database migration was created (journal stays at 162 entries). No control was added or activated.

Reconciliation (existing capability validated and extended, nothing rebuilt):

| Area | Existing on main | Gap closed here | Still absent / out of scope |
|---|---|---|---|
| Business profile publication | BDPN draft, submit, pre-moderation approval, withdraw, republish, suspend; profile:edit and profile:submit; en/fr/es/ar | BP-01 derived owner stage (Draft, Incomplete, Ready to publish, Published, Unpublished, Restricted), missing-field checklist, owner preview of the saved draft | Logo and cover upload depends on media storage controls (unchanged) |
| Public directory | `GET /public/businesses` (published, approved, unsuspended only), `/b/[handle]`, category filter | BP-02 city and country filters, places facet, `/businesses` page with SEO metadata, sitemap entry, noindex on filtered views | Directory visibility never authorizes enrollment (unchanged) |
| Community business publishing | Composer, image, submit, edit, archive, publication notices, moderation notices and appeals, screening and direct-publication controls (closed) | CP-01 live post preview in the composer; link from My Posts to notices and appeals | Direct publication stays closed; no moderation bypass |
| Unified dashboard | Separate profile and Community pages | BP-03 `/dashboard/publishing`: profile stage, loyalty-listing choice and post counts as three separate states | No new nav item (reached from the profile and publishing links) |
| Customer discovery and enrollment | Join hub, business QR plus consent, universal identity, wallet | BP-04 directory copy and wallet link; listing never enrolls | Per-handle "already a member" state needs a new handle-to-membership API; not built, recorded as follow-up |
| Security and acceptance | Cashier denial tests, profile permission integration tests | BP-05 lifecycle, restriction and audit integration test; directory privacy tests (BP-02) | Opt-in live acceptance spec for Journeys A to E not written; hosted CI pending |

| ID | Design or requirement | Status |
|---|---|---|
| BUSINESS-PUBLISH-01-0 | Reconciliation of main, branches, PR #861 (merged as `fdffb85d`), migration journal (162) and the matrix above | implemented (recorded here) |
| BP-01 | Business Profile Publication: derived stage, missing-field checklist, owner preview | implemented, tested (unit, local) |
| BP-02 | Public Business Directory: place filters, places facet, `/businesses`, SEO, sitemap | implemented, tested (unit, PostgreSQL integration, local) |
| CP-01 | Community Business Publishing: composer preview, notices and appeals link | implemented, tested (local) |
| BP-03 | Unified Publishing Dashboard `/dashboard/publishing` | implemented, tested (local) |
| BP-04 | Customer discovery and enrollment: no new enrollment path, wallet link, QR plus consent copy | implemented, tested (local) |
| BP-05 | Security and acceptance: lifecycle, restriction and audit integration test | implemented, tested (PostgreSQL integration, local) |
| BP-I18N | 12-locale offline draft translations for the new copy (batch b7a, 81 keys); drafts are not approved translations | implemented, tested (local) |
| BP-FOLLOWUP-1 | Handle-scoped "already a member" state on `/b/[handle]` (needs a new API) | open, not authorized |
| BP-FOLLOWUP-2 | Opt-in live browser acceptance spec for Journeys A to E | open, not authorized |

## MEDIA-01 / MEDIA-01-UNIFIED — Unified publishing and content governance (Owner directives 2026-12-12; development only)

Architecture amendment: `MEDIA_01_UNIFIED_PUBLISHING_AMENDMENT.md`. Branch `claude/media-01`. Owner authorization: development only; no merge, shared migration, production deployment, production data change or feature activation. Acceptance fixture "WELCOME TO TENTASHIP" is used in disposable test databases only and is never published to production.

| ID | Design or requirement | Status |
|---|---|---|
| MEDIA-01-0 | Reconciliation of main, open PRs, NETWORK-01, Community screening, RBAC, triggers, controls and migration journal | implemented (recorded in the amendment) |
| MEDIA-01A | Official direct publication: permission `network:publish_direct`, screening-gated, append-only evidence, narrow trigger amendment (migration 0163), edit, withdraw, archive, restore, pin, history | implemented, tested (unit and PostgreSQL integration, local) |
| MEDIA-01B/E | Hashtags (Unicode, normalised, limited) and controlled business mentions, official posts | implemented, tested (local) |
| MEDIA-01C/D | Structured content format, safe renderer, 4,000-character limit across editor, API, validator and database | implemented, tested (local) |
| MEDIA-01F/K | Official publishing workspace: composer, preview, honest status, lists by status | implemented, tested (component and unit, local) |
| MEDIA-01-DESIGN | Owner mobile Create Post mock-up (Post as, category, title 0/120, toolbar editor 0/4,000, media, hashtag and mention chips, audience, schedule, guidelines, Save Draft, Publish). Implemented parts listed in the amendment section 7; media, scheduling, audience targeting and category are designed and shown as switched off | partly implemented; remainder open, not authorised |
| MEDIA-01-VIDEO | Owner constraint: videos are **10-second clips only**; video is a separately controlled capability and is not built | recorded; open, not authorised (cost decision) |
| MEDIA-01-UNIFIED-GROUP2 | Business publishing extension (hashtags, categories, delegated roles) | open, not authorised (MEDIA-02) |
| MEDIA-01-UNIFIED-CUSTOMER | Customer risk-based direct publication | open, not authorised (MEDIA-03) |
| MEDIA-01-UNIFIED-MODERATION | Automated rescreening and proportionate enforcement for official content beyond existing report, suspend and appeal services | open, not authorised |

## MEDIA-01-RBAC-01 - Official publishing authority and delegation governance (Owner directive 2026-12-12; development only)

Owner decision D1 is RESOLVED and mandatory: official direct publishing belongs only to the verified platform owner and explicitly delegated official media publishers; administrator, moderator, support, billing and technical access never confer it.

| Id | Item | Status |
| --- | --- | --- |
| MEDIA-01-RBAC-01-A | Authority reconciliation: no trusted owner mechanism existed (gap recorded); admin no longer inherits `network:publish_direct` | implemented, tested (unit and PostgreSQL integration, local) |
| MEDIA-01-RBAC-01-B | `platform_owner_designations` (migrator-only) and `network_publishing_delegations` (owner-only, terminal revocation, never deleted), migration 0164 | implemented, tested (local clean replay and integration) |
| MEDIA-01-RBAC-01-C | Per-request and in-transaction authority resolution, evidence bound to an authorized actor, activation control `NETWORK_OFFICIAL_DIRECT_PUBLISHING_ENABLED` (closed) | implemented, tested (local, including concurrent revocation) |
| MEDIA-01-RBAC-01-D | Official Media Access screen (owner-only management, audit reader) and capability-aware publishing workspace | implemented, tested (component, local); signed-in browser acceptance not run |
| MEDIA-01-RBAC-01-OWNER | Owner designation: run `scripts/ownership/designate-platform-owner.sql` per environment on the Owner's instruction | not performed; Owner action required before anyone can publish directly |
| MEDIA-01-RBAC-01-E | Hosted CI, signed-in browser acceptance, staging rehearsal | open |

## MEDIA-02 - Business and customer publishing, navigation and professional content experience (Owner directive 2026-12-12; development only)

| Id | Item | Status |
| --- | --- | --- |
| MEDIA-02A | Customer publishing visibility: cause analysis and activation matrix (`MEDIA_02_ACTIVATION_MATRIX.md`); live production values not verifiable from the session | analysed in code; production blocker unverified, evidence needed |
| MEDIA-02B | Community sections decoupled from the notifications request; per-capability probes | implemented, tested (component, local) |
| MEDIA-02C | New post and My posts entry on the Feed | implemented, tested (type and component, local); signed-in browser check not run |
| MEDIA-02D | Customer profile reconciliation: the discoverable-profile rule is kept; the composer routes to the profile form; account-name or avatar reuse needs an Owner privacy decision | implemented (routing only), tested (local); identity reuse open |
| MEDIA-02E | Customer direct publication on the shared screening contract, closed control `COMMUNITY_CUSTOMER_DIRECT_PUBLICATION_ENABLED`, migration 0165, append-only evidence | implemented, tested (unit and PostgreSQL integration, local); customer numeric limits (D5), media and rich formatting open |
| MEDIA-02F | Business publishing integration (categories, titles, hashtags, rich text, preview) | implemented, tested (unit, PostgreSQL integration, local browser); migration 0166 (additive `network_post_revisions.category`, closed 11-value CHECK, category immutable after submission); business titles (120) and categories bound to the content digest and screened with the body; Feed shows category label and icon, headline and rich text for business and customer posts; mentions still refused (D2); body stays at the 2,000-character policy length until D5; CI verified on head 48b858b4 (30/30 hosted checks, PR mergeable); migrations renumbered 0163-0166 after main took 0162 (not applied anywhere shared); not merged, deployed or activated |
| MEDIA-02G | Shared editor for official, business and customer publishers | implemented, tested (unit, local browser): one formatting toolbar and one publisher-identity card (Tentaship Media only on the official screen, business name on the business screen, Community display name on the customer screen, initials never invented pictures); 16-locale editor strings (4 published, 12 offline drafts); scheduling, video, audience options and mentions omitted because they do not exist; CI verified on head 48b858b4 (30/30 hosted checks, PR mergeable); migrations renumbered 0163-0166 after main took 0162 (not applied anywhere shared); not merged, deployed or activated |
| MEDIA-02H | Activation governance matrix | implemented as a document; live values UNKNOWN |
| MEDIA-02-ACCEPT | Signed-in browser acceptance | partly executed locally (disposable stack): platform owner, delegated publisher then revoked, ordinary administrator, moderator, business owner, eligible customer, customer without profile. Not executed: cashier and business manager in a browser (API-level SEC-MEDIA-13 covers cashier), installed PWA, RTL browser run, staging; W4 community browser journeys (en, ar) pass after the capability-probe memo fix; hosted CI verified on 48b858b4 |


## MEDIA-FINAL-01 - Media series final development and Owner rulings (Owner directive 2026-12-13; development only; no merge, shared migration, deployment or unapproved activation)

Rulings registered. Status words below are strict.

| Id | Ruling or block | Status |
| --- | --- | --- |
| MEDIA-D1 | Authoritative business identity: every business Community publication identifies the business through its existing Tentaship business account (name, logo where available, existing verified status, link to the public profile). No independent publisher identities, no impersonation | approved (Owner); implemented, tested (unit, PostgreSQL integration, local) in 01A |
| MEDIA-D2 | Existing business logo everywhere with one initials fallback; the badge only when the authoritative verification record (`business_verifications`, state verified, unexpired) confirms; payment, subscription or profile completion never confers it | approved (Owner); implemented, tested (local). Public media storage is not bound (`PUBLIC_MEDIA_BASE_URL` unset), so the initials fallback is what shows until storage is approved |
| MEDIA-D3 | Customer avatars private by default; the existing public-profile visibility and consent rules; no new public-avatar opt-in | approved (Owner); preserved; tested (PostgreSQL integration, 01D); no new avatar rendering added |
| MEDIA-D4 | Five server-derived publishing-eligibility states (eligible, missing requirements, pending review, restricted, unavailable) with no enforcement details, risk scores or thresholds | approved (Owner); implemented, tested (unit, PostgreSQL integration, local) in 01C |
| MEDIA-D5 | Moderation and appeals: post status, permitted explanation, corrective-action guidance, appeal progress; reviewer separation, deadlines and audit unchanged; no automatic reinstatement | approved (Owner); implemented, tested (unit, local) in 01B |
| MEDIA-D6 | Authority: owners and authorized managers per existing permissions; cashiers none; moderators by assigned permission; nothing auto-granted | approved (Owner); preserved, no change |
| MEDIA-D7 | Business profile publication and Community post publication stay separate; a post never enrolls customers | approved (Owner); preserved |
| MEDIA-D8 | Official direct publication unchanged, closed control, human review where disabled; AI screening never overrides deterministic policy | approved (Owner); preserved; not activated |
| MEDIA-D9 | Localization on the established architecture; en, fr, es, ar published; 12 draft locales stay offline drafts | approved (Owner); implemented, tested (i18n suite) for the new strings; drafts not approved and not active |
| MEDIA-D10 | Platform-owner designation: the Owner named the account in-session on 2026-12-13 (staging and production; the address is kept out of the repository). Runbook prepared in `D10_PLATFORM_OWNER_DESIGNATION_RUNBOOK.md`; read-only checks show the account is the only active platform administrator and the owner table does not yet exist (migrations 0163–0168 not applied). Nothing executed | account named (Owner); runbook prepared; designation not performed, awaiting migration authorization |
| MEDIA-D11 | Numeric limits: no new or increased limits introduced; none required by this block | approved (Owner); preserved |
| MEDIA-D11b | Owner directive 2026-12-13: "one administrator and two delegates"; Owner confirmed: cap delegates only (max 2 non-revoked official-publishing delegations, revocation frees a slot); administrator count NOT capped (would disable the two-approver path). Migration 0169 trigger + service error DELEGATION_LIMIT_REACHED + integration tests | implemented; tested locally (disposable PostgreSQL); CI pending; not merged; migration not applied to any shared database |
| MEDIA-D12 | Release governance: no merge, shared migration, deployment or unapproved activation by the agent | approved (Owner); observed |
| MEDIA-FINAL-01A | Business identity (logo, verified status, fallback, consistent identity on Feed, composer, eligibility) | implemented, tested (local); no migration |
| MEDIA-FINAL-01B | Moderation experience (corrective-action guidance, appeal tracker) | implemented, tested (local) |
| MEDIA-FINAL-01C | Publishing eligibility (server-derived state and identity in the existing eligibility route) | implemented, tested (local) |
| MEDIA-FINAL-01D | Customer privacy (regression coverage; no new exposure) | implemented (tests only), tested (PostgreSQL integration, local) |
| MEDIA-FINAL-01E | Browser acceptance (disposable local stack, `e2e-local/media-02-publishing.local.spec.ts`, 10 of 10 journeys): platform owner, delegated publisher then revoked, administrator, moderator, business owner (eligible state, initials fallback, verified badge only while the authoritative record confirms it, restricted state after profile suspension), customer Feed identity link on mobile, Arabic RTL, customer without profile. Cashier authority (D6) checked at API level in the local acceptance run: a managed cashier session is denied the credential, publishing, eligibility and notices routes. Not executed as browser journeys: business-manager and cashier UI sessions (need staff provisioning), installed PWA, a live logo image (public media storage unbound) | tested (local browser); hosted CI pending |
| MEDIA-FINAL-01F | Integration and regression on merged main plus BRANCH-PRO-03: API unit 5688, web unit, the media-01-rbac-authority, media-02e, community-screening, network-business-posts, managed-cashier and business-directory integration files (each on a fresh disposable database), type checks, runtime-role and migration-drift checks; hosted CI 30 of 30 on the merged MEDIA head | tested (local), CI verified |

### BP-06 — Public listing form: required and optional markers, and the account-opening language (Owner directive 2026-12-12)

Owner report, with a screenshot of the production Public listing page: the form does not show which fields are required and which are optional, skipped required fields are not highlighted, and the publisher should adopt the language chosen when the account was opened. Development only; no migration, no control change.

| ID | Design or requirement | Status |
|---|---|---|
| BP-06-1 | Every section of the Public listing form carries a Required or Optional tag; a legend explains the rule | implemented, tested (local) |
| BP-06-2 | Required fields are exactly the API's submission rules: name, summary and description in the default language, and a city and country for each place; category is shown in the status checklist | implemented, tested (local) |
| BP-06-3 | Send for review with a required field skipped is blocked on the client, the skipped fields are highlighted (red border, inline message, summary banner) and focus moves to the first one; Save draft is never blocked; the API still enforces every rule | implemented, tested (local) |
| BP-06-4 | The listing form lists the business default language (set at account opening) first and marks it Required; other languages are Optional translations | implemented, tested (local) |
| BP-06-5 | The Community post composer opens in the business default language when it is one of the supported publishing languages | implemented, tested (local) |
| BP-06-6 | 12-locale offline drafts for the 7 new strings (batch b7b); fr, es and ar added to the live catalogue | implemented, tested (local) |
| BP-06-7 | Hosted CI, Owner merge, staging and production deployment | open; not done |

### BUSINESS-PUBLISH-01 — release record (2026-12-12)

Owner merged #864 (main `d713793f`) and instructed staging, then production migration and deploy, with each environment approval gate approved by the Owner. No new controls were activated. No migration was part of #864; production took REL-0161 migrations 0154 to 0161.

| ID | Item | Status |
|---|---|---|
| BUSINESS-PUBLISH-01-R1 | #864 (BP-01, BP-02, CP-01, BP-03, BP-04, BP-05, 12-locale drafts) hosted CI on head `00bb66ae`: 26 of 26 checks passed | CI verified |
| BUSINESS-PUBLISH-01-R2 | #864 merged by the Owner as `d713793f` | merged |
| BUSINESS-PUBLISH-01-R3 | Staging deploy run `48975374186` on `d713793f`, all steps succeeded | deployed (staging) |
| REL-0161-15 | Production restore point `snap-square-morning-atpfb3ag` taken at ledger 154, then production migration run `48979652122` on `d713793f` succeeded; ledger read back 162 rows, last created_at 1796982243311, equal to staging | deployed (production, database) |
| REL-0161-16 | Production deploy run `48980244343` on `d713793f`: CI gate, API, web and blocks 2E to 2H (including production deployment smoke) succeeded. An earlier dispatch used a wrong confirmation phrase and stopped at its first guard without effect | deployed (production) |
| REL-0161-17 | Read-only production probes after deploy: public directory API 200 with the places field (no businesses published yet); `/businesses`, `/loyalty/join` and sitemap 200; `/dashboard/publishing` redirects signed-out visitors. Authenticated journeys not run on production | tested (unauthenticated only) |
| REL-0161-18 | Report Post, Notices and moderator queues are open on production through the already-true Feed and distribution controls (decision B5). The four Community and legal controls are absent from every wrangler config and not activated | deployed; not activated |
| BUSINESS-PUBLISH-01-R4 | `/businesses` page title carried the brand twice ("| Tentaship · Tentaship"); fixed with an absolute title | implemented, tested (local); awaiting PR CI and merge |

### LOYALTY-REDEEM-SCHEDULE-01 — Scheduled Reward Redemption and Continuous Points Collection

Development authorized 2026-12-12. Programme-level redemption policy is independent of earning, off until explicitly activated, and defaults to anytime. Local-zone dates govern start/end, closing is exclusive, overnight closes the following day, invalid DST endpoints skip that occurrence, and repeated DST endpoints span the repeated hour. Code issuance and handover remain distinct; honour already committed codes from before a schedule edit; no expiration extension, balance reset, marketing announcement, or automatic communications. Migration rehearsal, default-preserving write coverage, tenant isolation, and exact-head validation precede any release. Scoped configuration follows reward-and-branch, reward, branch, programme, then anytime. Only business-wide reward managers can write same-tenant configurations; removing an override restores inherited behavior. A requested branch for code creation must belong to the business; the cashier's bound branch is authoritative at handover. Expiry-conflict remedies require separate approval; never imply a branch may configure an independent programme.

## LOY-CAM-06B — Consent-safe membership rejoin

Owner instruction (2026-12-13, “Next”): independent first enforcement-safety slice, based on current main so no stacked CI dependency. Implemented a customer/business/id-scoped left-to-active compare-and-set in the existing membership repository; stale or restricted state refuses before consent/account writes. A returning member revokes any stale join consent and records a fresh grant within the existing serialized join transaction. Existing loyalty account, points, ledger, and restrictions remain intact. Six service test cases and two disposable database regression cases authored; execution/CI pending. No new staff enforcement authority, duration or notification policy, migration, shared release, or activation. Full warning/restriction/revocation/restoration action, privacy-preserving history and owner policy still outstanding. PR #881 remains independently gated.

## I18N-LEGAL-01A/G — Footer and legacy legal route reconciliation

Owner instruction (2026-12-13): continue unfinished post-deployment developments. Independent first slice: localize shared footer and legacy legal navigation via existing catalogue keys, distinguish English interim text from approved translations, route the existing Terms/Privacy/Cookie URLs to a published Legal Center replacement only when available, and prevent unsupported interface preview languages from being passed to the legal document API. Preserve English contractual wording, existing fallback URLs, legal approval/consent authority, jurisdiction and legal locale constraints. Regression cases authored for published replacement, absent replacement, API error and unsupported preview locale. Implementation committed; local test execution and hosted CI pending. No migration, translation publication, deployment, or language activation. Remaining: complete support localization, approved full legal document translations, language registry extension and end-to-end acceptance.

## MEDIA-04B/D — official media preparation and ten-second video preflight

Owner instruction (2026-12-13): group MEDIA-04B official attachments and MEDIA-04D controlled ten-second videos. This increment implements a bounded, stateless official media preparation API under /platform/network-moderation/media/preflight, author permission, existing platform authentication and independent default-closed NETWORK_OFFICIAL_MEDIA_PREFLIGHT_ENABLED. PNG/JPEG/WebP reuse existing post-image validation and metadata sanitization; MP4 preflight checks movie, track, media and sample timing, rejects unsupported complex container layouts and durations greater than ten seconds; it is NOT a trusted decoder, moderation decision or permission to publish. Existing image cap 3 MiB and object-store ceiling 5 MiB are used as provisional technical preflight caps, not commercial storage quotas. No bytes persisted, no asset references created, no provider or binding provisioned, no migration, no public attachment delivery. Tests authored for exact duration boundary, inconsistent timing, malformed files, byte cap and authorization. Hosted validation and browser acceptance pending. Remaining: separate official asset registry, immutable revision/digest binding, moderator and feed retrieval, authoring interface, trusted video decoding/transcoding, metadata stripping, moderation and authorized storage/bandwidth quotas. Keep existing two-approver and owner/delegation gates unchanged; do not activate or publish media merely because preflight passed.


### MEDIA-04BD continuation — Owner directive “Complete them” (2026-12-13)

Implemented on PR #893 (not CI verified, merged, deployed or activated): correct AppError 413/415 support; author-only preflight capability in access/me; authenticated same-origin bounded web proxy and accessible official Create Post file-check panel; shared bounded preparation and private revision/author/content-digest/checksum-scoped R2 quarantine adapter with synthetic regression tests (not an attached asset registry, no runtime bucket bound, no storage-write endpoint); offline FFmpeg reference processor in tools/official-media/normalize_video.py, with actual local generated ten-second MP4 accepted and a 10.2-second MP4 refused, source title metadata removed on the normalized sample. The processor is not a deployed or sandbox-certified service; it reports moderation NOT_EVALUATED and readyForPublication false. The reference uses provisional technical limits 5 MiB, up to 1920 pixels per side and 60fps; these are not approved commercial quotas or a production policy. No authorization, direct publishing or two-approver paths weakened. No migration, provider purchase or activation.

Outstanding before completion: database-backed official asset registry with runtime RBAC, atomic revision/digest attachment evidence and immutable submitted revisions; quota, retention, storage/provider and processing decisions under D4; authenticated staging/attachment/removal/moderator preview, trusted isolated processor integration and malware/content moderation; Feed retrieval/playback only for the visible approved live revision, complete authoring UI and accessibility/browser acceptance. Full MEDIA-04B/D remain incomplete; passing preflight or the offline normalization is not moderation or publication approval.

## MEDIA-04C — customer post image management and recovery

Owner directive (2026-12-13): continue grouped media development. Implement private session-owned media listing (up to 100 live images associated with own pending/published posts), preview, attach/replace/remove from My Posts using the existing per-post endpoints and moderation. Fix the partial-create journey: when a text post exists but the image fails, the composer shows the saved-post recovery message and links to My Posts instead of allowing a duplicate submit. All attachments remain post-scoped and replacement is reviewed anew; no cross-post reuse, storage key disclosure, new bucket, schema change, approval bypass or live activation. Added API route, integration and web action regression cases; execution and browser acceptance pending. Recovery copy translated in en/fr/es/ar; twelve preview-language drafts require translation review. Official attachments, video and publication scheduling remain open.

## MEDIA-04A — reusable business post images

Owner directive (2026-12-13): continue grouped unfinished developments. Reuse the existing validated post_image registry, tenant-scoped network:post permission, existing image feature control and private preview proxy. Add bounded recent ready-image metadata listing and lazy composer selection with preview, reuse, remove and upload. Only the existing business can select its own ready post images; selection does not approve or publish anything. Existing single-image contract, digest, screening and moderation unchanged; no storage keys exposed, no new storage or migration. Regression cases authored for tenant isolation, closed control, missing storage, metadata projection and server-action validation; execution and hosted CI pending. Official media attachments, customer media library, full pagination, deletion policy, 10-second video validation/transcoding/moderation and scheduling remain separate outstanding work. No new infrastructure costs or production activation authorized.


### MEDIA-04BD-02A — quarantine registry (Owner directive “Continue”, 2026-12-13)
Added additive migration 0170 (renumbered from 0169 after the MEDIA-D11b delegation cap merged as 0169) and Drizzle schema for immutable official quarantine metadata keyed by exact author, revision, content digest and file checksum. Database checks enforce supported type and provisional byte ceilings; the insert trigger locks post then revision and requires own editable official draft with its current digest; updates, deletes and truncation are denied. Manifest explicitly classifies the new relation NO_ACCESS until separate runtime grant, quota and retention approval. This is evidence only, not attachment selection, screening or publication. No live migration, infrastructure, or activation. Hosted validation pending.

Added PostgreSQL integration regression cases for wrong author, wrong/stale digest, type and byte ceilings, duplicate rows, immutable evidence, and submitted-revision refusal. Added server-only injectable processor/moderator orchestration: independent input/output checksum verification, image sanitation recheck, normalized MP4 duration bound, checksum-bound malware and content PASS required; all errors fail closed. Synthetic adapter tests authored; no real provider or production grants. No route or publication side effect; hosted tests pending.
