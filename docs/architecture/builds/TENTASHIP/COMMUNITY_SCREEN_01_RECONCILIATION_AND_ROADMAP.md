# COMMUNITY-SCREEN-01 — Smart screening and direct publication: reconciliation and roadmap

**Status: DESIGN AND RECONCILIATION ONLY (block COMMUNITY-SCREEN-01A). No code, schema, migration, flag, rule or production setting is changed by this document.** Owner directive 2026-12-10. Nothing here is legal advice; obligations that depend on jurisdiction are listed as questions for counsel.

## 1. Purpose and scope

Replace routine manual approval of business Community posts with a live, server-authoritative Community Rules Checker and risk-based publication, keeping targeted human review, reports, appeals and enforcement. This block records what exists, what the directive conflicts with, the exact changes needed, and an ordered roadmap. It stops for Owner rulings before any publication authority changes.

## 2. What exists today (verified in the repository)

| Area | Current behaviour | Where |
|---|---|---|
| Post lifecycle | Revisions: `draft`, `submitted`, `approved`, `rejected`, `superseded`. Posts: `unpublished`, `published`, `suspended`, `withdrawn`. Immutable revisions with a SHA-256 content digest; live-revision pointer; 30-day default expiry. | `db/schema/network-posts.ts`, `network/network-post.service.ts` |
| Publication authority | **Pre-moderation.** A business post goes live only with one distinct platform approver who is not its author; official posts need two. Enforced in the service **and by database triggers**, so a direct SQL session cannot publish an unapproved revision. Going live also requires a published profile and an active business, again in a trigger. | migrations 0077 and 0091; `network_post_guard_trg`, `network_approval_guard_trg` |
| Business side | Create, edit, submit, withdraw. The business can never approve, reject, suspend or publish. Writes need `NETWORK_BUSINESS_PUBLISHING_ENABLED` and are refused for impersonation sessions. Daily cap per business. | `network/network-business-post.routes.ts`, `network-business-post.service.ts` |
| Content checks | Deterministic only: 1 to 2000 characters, no markup or control characters, no mentions or hashtags, no email or phone patterns, supported locale (en, fr, es, ar), one https link without credentials, link host must match the business website, image must be a ready asset of the same business. The code states that nothing here approves or rejects content by itself. | `network/network-post.ts`, `assertLinkAllowed` |
| Reasons | Code-owned list of 11 reason codes, also a database CHECK. | `NETWORK_REASON_CODES` |
| Moderator actions | Approve, reject (reason code), suspend, lift, withdraw, queue, history. Permission `network:moderate`, re-resolved per request, audited. | `platform/network-moderation.routes.ts` |
| Reports | Customer reports exist only for customer posts, comments, reviews and review responses. **There is no report subject for a business network post.** | `db/schema/community-reports.ts` (`one_subject` check) |
| Appeals | None. NETWORK-00 decision D-15: resubmission is the path; no promised timeframe. | `NETWORK_00_MODERATION_AND_GOVERNANCE.md` §2 |
| Policy versions / configurable rules | None for posts. The reason list and content limits are code constants. | n/a |
| Automated or contextual assessment | None. NETWORK-00 §2: "no automated approval or rejection decisions; any future assistance is advisory and logged". | `NETWORK_00_MODERATION_AND_GOVERNANCE.md` §2 |
| Community terms at post time | Business post authoring does not consult any Community terms acceptance. (Customer membership terms are a separate, draft-only flow.) | `network-business-post.service.ts` (no terms check) |

## 3. Conflicts with approved architecture (stop and rule)

| ID | Conflict | Why it cannot be handled in code alone |
|---|---|---|
| C-1 | Directive removes routine approval; N-03 chose **pre-moderation in v1** and NETWORK-01 states nothing is visible before approval, "enforced by trigger as well as service". | The database trigger refuses publication without an approver. Changing a button or frontend state cannot and must not bypass it. A migration plus an Owner amendment of N-03 is required. |
| C-2 | NETWORK-00 §2 forbids automated approval or rejection decisions (assistance advisory only). | Direct publication on an automated "eligible" verdict is an automated approval. Needs an explicit Owner amendment of that rule. |
| C-3 | NETWORK-00 §3 requires a content policy approved by the Owner, with counsel's finalisation, **before any business can publish**; prohibited classes are "illustrative; counsel to finalize". | Heuristic screening must not be presented as legal or safety certification, and the policy it enforces must exist as an approved, versioned document first. |
| C-4 | The checker's "applicable legal and Community terms acknowledgment" depends on Community terms that are still drafts (open points D1 to D5). | A check cannot enforce an acknowledgment of terms that are not approved. It can only be built, kept off, and activated after approval. |
| C-5 | `REPORTED → REASSESSMENT` needs reports on business posts, which do not exist; appeals do not exist. | New tables, routes and an operator process, not a UI change. |
| C-6 | G-1 (auto-hide after N reports) and G-5 (account suspension thresholds) are recorded as open governance decisions. | Owner decisions. |

## 4. Mapping the requested workflow onto the existing lifecycle

Principle: reuse the existing revision and post states; add only what cannot be expressed.

| Directive state | Proposed representation | New persisted state? |
|---|---|---|
| DRAFT | revision `draft` | no |
| VALIDATING | a screening run on the server (transient; result stored as a screening decision) | no (decision record only) |
| CORRECTION_REQUIRED | screening decision `correction_required`; revision stays `draft`; reasons shown to the business | no |
| ELIGIBLE | screening decision `eligible`, bound to the revision digest and policy version | decision record, not a revision status |
| PUBLISHED | post `published` through a **new, narrowly scoped publication path** (section 5) | no |
| REVIEW_REQUIRED | revision `submitted` (the existing moderation queue), with the screening reasons attached | no |
| APPROVED / REJECTED | existing `approved` / `rejected` | no |
| REPORTED / REASSESSMENT | report on a network post, then a re-screening and, where needed, `suspended` (existing) | report subject and reassessment record are new |

## 5. Exact server, database and policy changes needed to authorise direct publication

1. **Policy model (additive tables):** `community_screening_policies` (versioned, Owner-authorised, immutable once active; rule parameters, thresholds, risk tiers) and `community_screening_decisions` (revision id, content digest, policy version, outcome, reason codes, per-check results; **no post text, no excerpts**). Append-only, no deletes.
2. **Shared deterministic checker:** one module reused by the browser (immediate guidance) and the API (authoritative). The client never reports its own verdict; the server recomputes everything from the stored revision.
3. **Publication path:** a service method that publishes a revision only if (a) the server just produced an `eligible` decision for exactly this digest and the current active policy version, (b) business, profile, account, terms and rate-limit checks pass inside the same transaction, (c) a row lock plus a unique constraint on (revision, digest, policy version) makes the publish idempotent so a double click or retry cannot publish twice.
4. **Trigger change (the only place authority really moves):** `network_post_guard_trg` currently requires an approver. It would accept a second, explicit evidence path: a matching `eligible` decision from the screening service, honoured only while its own independent control is on. Human approval stays valid. Official posts keep two human approvers (unchanged).
5. **Fail safe:** any timeout, error or unavailable check yields `review_required` (or `correction_required`), never `eligible`. A screening failure never publishes and never silently approves.
6. **Risk tiers:** deterministic hard failures give `correction_required`; ambiguous, serious or high-risk categories (for example claims, health, finance, legal, minors, images until image screening exists) give `review_required`; only clean, low-risk text gives `eligible`.
7. **Contextual assessment:** a separate, later block. Any model-based assessment is advisory input to a risk tier, can only escalate, cannot approve alone, and needs its own data-protection review (what content leaves the platform, retention, provider).
8. **Reports and reassessment:** extend the report subject to network posts; a report or a threshold (only if G-1 is approved) triggers re-screening and can suspend pending review.
9. **Appeals:** new appeal record against a rejection, suspension or removal, reviewed by a different administrator; reason shown to the business; no public timeframe unless the Owner sets one.
10. **Controls:** two new independent controls, proposed as `COMMUNITY_SCREENING_ENABLED` (checker and preview only, no authority change) and `COMMUNITY_DIRECT_PUBLICATION_ENABLED` (authority change). Both default off. Never `NETWORK_FEED_ENABLED`.
11. **Audit and retention:** every decision and administrator action audited with actor, action, policy version and reason codes; screening records keep reasons and digests, not text.
12. **Runtime-role manifest and migration governance:** every new table classified (append-only: INSERT, SELECT); a migration needs the normal governance and, for shared databases, the Owner's explicit instruction.

## 6. Owner decisions required before authority changes

| ID | Decision | Recommendation |
|---|---|---|
| SCR-D1 | Amend N-03 from universal pre-moderation to risk-based publication | Yes, but only for clean text posts of eligible businesses |
| SCR-D2 | Amend NETWORK-00 §2 to allow a deterministic, policy-versioned "eligible" verdict to publish | Yes, deterministic rules only; model assessment may only escalate |
| SCR-D3 | Approve and version the post content policy (C-3) with counsel | Required before activation |
| SCR-D4 | Eligibility of a business for direct publication (published profile, active account, verified identity, tenure, prior rejections, suspensions) | Require published profile and active account; add a clean-history rule |
| SCR-D5 | Images | Always `review_required` until image screening exists |
| SCR-D6 | Auto-hide threshold on reports (G-1) | Pilot first; start with human triage |
| SCR-D7 | Appeals model: reviewer separation, whether to promise a timeframe | Separate reviewer; internal target only |
| SCR-D8 | Community terms acknowledgment check (C-4) | Build, keep off until terms are approved |
| SCR-D9 | Contextual (model) assessment: allowed at all, provider, data sent, retention | Decide after deterministic phase |

## 7. Roadmap (one block at a time; each needs authorization)

| Block | Scope | Changes publication authority? |
|---|---|---|
| SCREEN-01A | This reconciliation, register entry | no |
| SCREEN-01B | Shared deterministic checker, versioned policy and decision tables, server preview endpoint | no |
| SCREEN-01C | Live checklist, progress, preview and correction guidance in My Posts (manual approval unchanged) | no |
| SCREEN-01D | Risk tiers, fail-safe, optional contextual assessment as escalation only | no |
| SCREEN-01E | Direct-publication path, trigger migration, idempotency, independent control (off) | **yes, behind its control; needs SCR-D1 to D4 and D8 rulings** |
| SCREEN-01F | Reports on business posts, reassessment, suspension | no |
| SCREEN-01G | Appeals and administrator policy and enforcement console | no |
| SCREEN-01H | Browser and regression acceptance in a disposable environment | no |

## 8. Test plan mapping (directive section 9)

1. Real-time validation: shared-checker unit tests, component tests, browser.
2. Correctable violations: each hard rule returns an actionable correction.
3. Eligible direct publication: integration test through the publication path with the control on.
4. Business eligibility failures: inactive account, unpublished profile, missing terms.
5. Server-side bypass: forged client verdict, stale digest, wrong policy version, direct SQL publish, replayed request, cross-tenant revision.
6. Spam and duplicates: near-duplicate and rate-limit tests, concurrent submissions.
7. High-risk escalation: risk categories, images, screening timeout or error becomes review.
8. Reported published content: report, reassessment, suspension, history preserved.
9. Appeals: reviewer separation, reason shown, outcome recorded.
10. Mobile, RTL, accessibility: real-browser run with Day and Night, labelled progress, non-colour-only status.

## 9. Risks

- Heuristic checks are guidance, not legal or safety certification; the interface must say so.
- Removing pre-moderation raises exposure to unlawful or harmful posts; mitigated by risk tiers, reports, reassessment, suspension and appeals, and by activating only after SCR-D1 to D4.
- Any model assessment adds a data-processing and cost question (SCR-D9).
- Moving authority into a database trigger must be tested against direct SQL, replay and race conditions.

## 10. Assumptions and not verified

- Business-post reporting and appeals were confirmed absent by reading the schema and routes, not by exhaustive runtime test.
- Whether Community terms acknowledgment can be tied to a business is not yet designed; Community terms are drafts.
- Nothing was run against a shared environment. Production moderation rules are untouched.

## 11. Changelog

- 2026-12-10: COMMUNITY-SCREEN-01A created (reconciliation, conflicts, roadmap).
