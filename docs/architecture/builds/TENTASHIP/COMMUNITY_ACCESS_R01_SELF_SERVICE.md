# TSL-COMMUNITY-ACCESS-R01: Community self-service access (Blocks B to G)

Status words are strict. This block is **implemented and tested locally; nothing is merged, deployed or activated.** Migration 0217 is a FILE only.

## What changed
| Item | Where | Effect |
|---|---|---|
| Automatic paid-plan entitlement | `entitlements/entitlement-gate.ts` (`community_publishing`), `communications/approved-plans.ts`, `network/community-access.ts` | Every approved paid plan (Starter, Growth, Business) carries `community_publishing`. Free, enterprise (contractual) and unknown plans do not. Read fresh from the database on every check; no application, enrolment, B2B participation, B2B terms or verification is involved. |
| One paid-access rule | `b2b/b2b-commercial-entitlement.ts` `allowsFeatureSubscription` | The existing B2B rule (status, trial, stale `active` past its period end) is reused for Community; B2B behaviour is unchanged. |
| Policy flags on the existing bundle | `packages/shared-types/src/community-publication.ts` | Optional `requirePaidPlan`, `requirePublishedProfile`, `requireVerification`, `pictureRoutesToReview`. Absent = the original stricter behaviour, so existing bundles evaluate exactly as before. New route reason `plan_not_eligible`. |
| Gate at publication | `network-business-post.service.ts` (`policy`, `readEligibility`, `submit`, `restore`) | With an active bundle that sets `requirePaidPlan`, an ineligible business gets 403 `ENTITLEMENT_REQUIRED` at submit/restore; drafts stay possible. Eligibility reports `missing: ['paid_plan']` and `planRequired` (no plan detail). |
| Decision evidence | `community-publication.service.ts` | The `entitled` fact is recorded in the append-only decision snapshot (no text, no customer data). |
| Checklist parity | `community-screening.ts` / `.service.ts`, routes | The profile check is "not applicable" only when the same active bundle says so. |
| Database guard | `drizzle/0217_community_self_service_guard.sql` (FILE ONLY) | `network_post_guard()` keeps every rule; a published profile is waived ONLY for a recorded `publish_direct` decision made under a bundle whose parameters state `requirePublishedProfile = false`. The business must still be active. The FK to `business_public_profiles` is untouched (`createDraft` already creates the unpublished row). |
| Interface | `eligibility-panel.tsx`, `lib/business-posts.ts` | Shows "No active plan" and a "See plans" link (existing billing strings; no new wording, so no locale pin change). |

## What stays (not removed, by directive)
Authentication, `network:post` and business-wide access, tenant isolation (every query is scoped by business id), suspension and enforcement levels, the screening checks (correction, restricted subjects, language coverage), the daily and 7-day rate caps, post-publication moderation and reporting, append-only evidence.

## Still required before anything is immediate in any environment (all Owner gates, none done)
1. Apply migration 0217 (Owner, governed migrate workflow).
2. Approve and activate a publication policy bundle carrying the self-service flags (independent approver, counsel and owner references are enforced by a database check).
3. Open `COMMUNITY_DIRECT_PUBLICATION_ENABLED` and `NETWORK_BUSINESS_PUBLISHING_ENABLED` for the environment.
With any of these missing the behaviour is exactly the previous one (review by a platform approver).

## Evidence (local)
- `apps/api` vitest: entitlement, plan baseline, network suites passed (335 tests); new `community-access.test.ts` covers paid, ineligible, trial, expiry, cancellation, downgrade, upgrade, suspension, restoration, safety controls, snapshot privacy, no customer-table access, tenant scoping.
- Database guard exercised against the local `echogrid_w4_test` database inside a rolled-back transaction with 0217 applied (`evidence/COMMUNITY_ACCESS_R01_guard_test.sql`): self-service bundle + unpublished profile + active business: PUBLISHED; same with a suspended business: REFUSED; same under a bundle without the flag: REFUSED.
- Web: tsc, eslint and vitest for the touched areas passed; the panel test covers the paid-plan state.

## UWS-05: routine publication
Create post (START: entry with the permission/plan reason when unavailable) -> Enter content (INPUT: server validation, values preserved) -> Automatic validation (REVIEW: the rules checker) -> Publish (EXECUTE: one submission, `SubmitButton`, idempotent at the service: a second submit finds no draft) -> Return to Community (FINISH: live stage shown in My posts). Cancellation returns to My posts; a refusal shows the reason and keeps the draft.
Not yet browser-verified end to end: an authenticated run needs migration 0217, an active bundle and the controls on a shared environment.

## Owner decisions still open (no pricing or legal invented)
- C1 eligible plans: implemented as every approved paid plan; confirm or narrow.
- C2 picture posts publish immediately (flag `pictureRoutesToReview: false`).
- C3 rate caps (default 2 per 24 h, 7 per 7 days) for the approved bundle.
- C4 verification not required for Community (flag `requireVerification: false`).
- C5 lifecycle: new posting stops on expiry, cancellation, downgrade or suspension; existing posts are never deleted; restoration needs only the subscription again. Existing posts stay visible while the business stays active.
- C6 migration 0217 and the bundle approval.
- Editing window: own posts stay editable for 24 hours after first publication (existing rule); delete is archive. Confirm or change.
- Arabic and other locales outside en/fr/es route to review (no reliable screening lists); unchanged.

## Not done in this block
Removal of the separate participation notices and the responsibility notice component (they do not gate publishing; left for a follow-up once the Owner confirms which wording to retire); authenticated browser acceptance; staging deployment.
