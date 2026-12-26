# COMMUNITY-AUTO-01 — Screened publishing for businesses and customers

Status: IMPLEMENTED IN EXISTING SOURCE — CONSOLIDATED ACCEPTANCE CONTRACT; VALIDATION PENDING
Scope: Tentaship Community (Echo Grid repository). Not Digital Commerce, ACG, JARVIS, or Project Zero.

## Owner directive
Both permitted business authors and eligible customers should be able to publish routine Community posts without an administrator reviewing each post. The authoritative server screens each creation and revision. A direct PASS publishes without manual approval; a correction or block does not publish; a review-required or uncertain case remains held for exception review. Existing appeals, notices, reports and retrospective moderation remain usable.

## Existing runtime paths verified in the repository
- Business: `networkBusinessPostRoutes` requires an authenticated business-wide `network:post` permission. `NetworkBusinessPostService.submit()` calls `CommunityPublicationService.attempt()`. It checks an active approved publication policy bundle, published business profile, verified business status, content digest, recent enforcement, post frequency, topic, locale and screening results. Direct publication requires `COMMUNITY_DIRECT_PUBLICATION_ENABLED=true`. The database guard in migration 0160 binds a decision to the revision and validity window.
- Customer: `communityCustomerPostRoutes` requires a verified phone and Community terms, and `CommunityCustomerPostsService.create/edit()` requires an active account and opted-in discoverable profile. The screening uses the existing shared MEDIA-01 rules. A PASS can publish directly when `COMMUNITY_CUSTOMER_DIRECT_PUBLICATION_ENABLED=true`, with digest-linked evidence under migration 0165; corrections and blocks return a 422, unavailable screening a 503, and review-required content remains pending.
- Both posting capabilities have distinct launch switches. The Feed switch alone grants no posting capability.

## Decision table
| Server result | Business behaviour | Customer behaviour | Administrator work |
| --- | --- | --- | --- |
| Clean / eligible and policy authorized | Publish directly | Publish directly | None per routine post |
| Correctable problem (format, contact information, known duplicate) | Return correction; preserve the editable draft | Return 422; do not store the invalid new text | None |
| Prohibited/blocked customer content | Never publish | Reject with screening reason | Only if appealed/reported |
| Ambiguous content, restricted claims, insufficient language coverage | Hold for exception review | Hold pending | Exception queue |
| Screening or server facts unavailable | Never infer approval; hold or fail safely | 503 without storing invalid new submission | Operational investigation as needed |
| Published content later reported | Preserve notice, report, takedown and appeal processes | Same | Review reports, not every post |

## Operational safeguard
Do not enable flags or change policy bundles, database state, deployments, permissions or existing approvals in this development block. Any activation requires the Owner's explicit go-live authorization and migration preflight. The built-in screening policy is provisional and cannot guarantee detection of every harmful post; the exception queue and after-publication reports are not optional.

## Essential acceptance evidence
1. Business verified+approved+ordinary English text publishes after an authoritative screening decision with no human action; the stored digest and policy version match exactly.
2. Customer with verified phone, terms and opted-in Community profile publishes ordinary text after authoritative PASS, retaining the moderation audit trail.
3. Business and customer edits are re-screened; previously published text is not silently replaced with an unreviewed revision.
4. Duplicate spam, forbidden content, private contact details and unsafe links receive the expected correction/block/review result.
5. Unknown, unsupported locales, attachments not covered by screening, failed screening, stale decision, ineligible role, wrong tenant or expired permission never auto-publish.
6. A reported post can still be removed, appealed and audited; customer posts award **no Community Points**.
7. The interface shows clear statuses: Published, Fix before posting, Awaiting review, Screening unavailable. Never imply that automated PASS equals legal or safety certification.
8. Feature switches remain closed until staging database guards and real-browser, API and production flag checks are approved.

## Follow-up implementation opportunities
- Add customer-facing pre-submit screening preview and specific actionable error messaging using the existing reason codes; do not trust a browser-computed verdict.
- Add an exception-only moderator dashboard showing held, escalated and reported content, with searchable rule, language and decision evidence.
- Provide reviewer workload and false-positive metrics before tuning thresholds. Do not silently auto-approve high-risk content to reduce queue size.
