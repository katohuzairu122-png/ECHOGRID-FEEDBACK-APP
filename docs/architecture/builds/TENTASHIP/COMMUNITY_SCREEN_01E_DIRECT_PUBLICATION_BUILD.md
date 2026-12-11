# SCREEN-01E — Direct-publication build

Status: implemented and tested locally; not merged, not deployed, not activated. Migration 0160 has been applied only to disposable local databases.
Authorization: Owner, 2026-12-11 ("Authorize SCREEN-01E"). Build only.
Basis: `COMMUNITY_SCREEN_01D_DEPENDENCIES_AND_ACCEPTANCE.md` section 4 (E-1 to E-7), `COMMUNITY_DIRECT_PUBLICATION_ELIGIBILITY_SPEC.md`, `COMMUNITY_ENFORCEMENT_AND_APPEALS_MATRIX.md`, `COMMUNITY_SCREEN_01D_ARCHITECTURE_AMENDMENT_PROPOSAL.md`.
Every threshold, duration, wording list and cap in this build is a PROPOSED DEFAULT from 01D. None is Owner-approved. The built-in parameters are used only when an active bundle supplies none, and an active bundle is required before anything can publish.

## 1. Purpose and scope

A business post that satisfies every eligibility condition (EL-01 to EL-12) can be published by rule, without a platform approver. Everything else keeps today's path. The feature is off unless two independent things are true at once: the control `COMMUNITY_DIRECT_PUBLICATION_ENABLED` is exactly `"true"`, and an active, valid publication policy bundle exists. The bundle can only be activated with Owner and counsel references recorded. Both are off everywhere today.

## 2. Architecture

```
submit (business route)
  -> NetworkBusinessPostService.submit            (unchanged checks: active business, published profile, digest, picture)
       revision -> submitted
       CommunityPublicationService.attempt        (savepoint; control off => returns immediately, reads nothing)
         facts reader (server only): business, profile, verification (0135, absent = not verified), ledger level,
                                    direct counts 24h/7d, prior rejection of this post, screening verdict, risk tiers, terms
         evaluatePublication (pure, shared-types)  -> correction_required | route_to_review | publish_direct
         decision row (append-only, snapshot, hash, expires_at)
         publish_direct only: revision approved (decision_basis=direct_publication, decided_by NULL), post published
  DB guards (migration 0160), independent of the service:
       network_revision_guard   approval by decision needs a matching publish_direct decision (inline check, inside its window, bundle active)
       network_post_guard       second evidence path, business posts only; official posts keep two approvers
```

Outcomes: `correction_required` aborts the submission (422 `NETWORK_CORRECTION_REQUIRED`, the draft stays a draft); `route_to_review` leaves the revision `submitted` for a platform approver exactly as before; `publish_direct` publishes. Any error while deciding routes to review. Unknown facts never publish.

## 3. What was built

| Item | Where |
|---|---|
| E-1 bundle table | `publication_policy_bundles`; immutable document, one active (partial unique index), activation needs `activated_by`, Owner reference, counsel reference; never deleted; no truncate |
| E-2 ledger and levels | `community_enforcement_actions` (append-only); `computeEnforcementLevel` (pure); moderation reject and suspend of a business post append events in the same transaction; reversal is a `voided` row (one per event) |
| E-3 risk tiers | `BUILTIN_RISK_TIER_RULES` RT-01 to RT-09 (en, fr, es), RT-10 picture, RT-11 uncovered language, RT-12 resubmission; matches only route, never reject |
| E-4 decision | `evaluatePublication`; `community_publication_decisions` (append-only, facts snapshot and hash, no post text, unique per revision and digest) |
| E-5 publication | `CommunityPublicationService`; submit wiring; trigger change; flag `isCommunityDirectPublicationEnabled`; `rollback/0160_rollback.sql` |
| E-6 terms | `business_posting_acknowledgements` (append-only), `CommunityPostingTermsService` (published GLOBAL `community-standards` only; stale or draft refused); not enforced |
| Runtime role | manifest regenerated: decisions, ledger, acknowledgements INSERT and SELECT; bundles SELECT only |

## 4. Security properties (all tested on PostgreSQL)

- Control closed, or `"TRUE"`, or any non-exact value: no decision, post waits for an approver.
- No active bundle: routed with `policy_inactive`.
- A decision authorises go-live only if: outcome `publish_direct`, same revision, digest equal to the revision's digest, same business, post is a business post, bundle still active, inside `expires_at` (default 300 s). A route decision, an expired one, another revision's, a stale digest, another business's, an official post's and a retired bundle's are all refused by the database.
- Lifting a suspension of the same live revision does not depend on the window (a moderator's act is never blocked by it); a different revision cannot reuse an expired decision.
- Human approval is unchanged (author cannot approve; `decision_basis` stays `human`).
- Decision, ledger and acknowledgement rows cannot be updated, deleted or truncated; bundles are immutable and never deleted.
- Double submit: exactly one decision, the other call is refused (409).
- Cross-tenant submit is a generic 404; the response carries no decision data.

## 5. Residual risks and limits (stated, not hidden)

1. The database cannot re-run the evaluation. The runtime role holds INSERT on decisions, so a defect or compromise of the API could write a `publish_direct` row. The guard bounds the damage (active bundle, short window, digest binding) but does not remove it. Mitigation to consider later: a dedicated role or a SECURITY DEFINER function owning decision inserts.
2. The control is an environment variable and is invisible to the database. The database-level kill switch is retiring the bundle (immediate); the control is the API-level switch.
3. Trigger authority changes (N-03 and D-14 in 01D): the amendment proposal still needs Owner ratification before migration 0160 can be applied to any shared database.
4. Verification state depends on migration 0135 in each environment (unconfirmed for shared environments, check D-C). A missing table or row reads as not verified, so the safe direction holds.
5. Picture screening, Arabic wording lists and the wording lists RT-01 to RT-09 are not reliable; those posts route to review (RT-10, RT-11) or are matched broadly.
6. E-7 web copy deferred (section 7).

## 6. Verification evidence (local)

- Shared module unit tests: `apps/api/src/network/community-publication.test.ts` 43 tests passed.
- Real PostgreSQL integration: `community-direct-publication.integration.test.ts` 21 tests passed on a fresh database. Regression on the same database: community-screening 10, network-business-posts 16, network-posts 31, network-business-distribution 13, network-draft-publication 30 (21 skipped by the suite), network-engagement-insights 8, network-moderation-history 2, network-saved-drafts 2, runtime-role-security 16, legal-document-governance 13: all passed.
- API unit suite: 5580 passed; one test (`migration-governance`, journal count) reads the committed journal with `git show HEAD:` and cannot pass until the migration is committed.
- Rollback rehearsal on two disposable databases: schema dump of (0159 baseline) identical to (0160 applied, then `0160_rollback.sql`).
- Tenant-reference precheck (Gate 2 R21) failed in hosted CI on the first push (two ledger foreign keys unclassified). Fixed: `community_enforcement_tenant_check_trg` (a void, post or revision must belong to the same business, tested) and both keys classified GUARDED_BY_TRIGGER; precheck now `NO_TENANT_MISMATCH_FOUND`, specification covers the catalog.
- `tsc --noEmit` clean; ESLint 0 errors; runtime-role generator `--check` clean.

## 7. Not done, by decision

- E-7 (UI copy conditional on outcome): screens already show the real stage from the server; the static review sentences in My Posts are unchanged and accurate while the control is off. New wording touches the user-responsibility and moderation statements the Owner is finalising and needs 12-language drafts and the i18n gate update. Proposed as SCREEN-01E-W.
- No bundle was created. No terms published. No route or screen for acknowledgement. No administrator console for bundles or the ledger (bundles are written through reviewed migrations until then).
- Not touched: SCREEN-01F, 01G, 01H; shared databases; deployment; feature controls.

## 8. Activation prerequisites (for the Owner, not performed)

Owner ratification of the 01D amendment; Owner approval of thresholds and wording lists; counsel review and published Community Standards (for EL-06); a bundle created and activated with both references; migration 0160 applied through the governed process; D-C verification check; pilot allow-list decision; staffed review queue; then the control. Rollback: retire the bundle, then close the control; full schema rollback only per `rollback/0160_rollback.sql` and only if no directly published revision exists.
