# HFR-12A to H: final operational reconciliation and staging readiness

Owner directive 2026-12-24. Start: main 7885b442 (PR #1042 merged by the Owner). Status words are strict (implemented, tested, CI verified, merged, deployed, activated, accepted). Nothing in this block is merged, deployed to production, activated or applied to a shared production database.

## A. Post-merge verification
| Item | Evidence | Status |
|---|---|---|
| GitHub Actions on main 7885b442 | Static/typecheck/unit, Integration (real Postgres), Browser acceptance, aggregator: all success | CI verified |
| CircleCI / Azure DevOps | Standby only, not required; CircleCI ran green on the previous head | standby |
| Staging migrations 0204 and 0205 | Preflight (read-only): staging customers 4 rows / 56 kB, kiosk_checkins 1 row, 204 applied, journal holds exactly 0204 and 0205 beyond that, one active session. Governed `migrate-staging` run 51661661366 at main 7885b442, approved through the staging environment, success. Verified afterwards: 206 applied, last timestamp equals 0205, both indexes valid, 4 customers unchanged. | deployed to staging (database only) |
| Production table size (read-only count) | customers 4 rows / 64 kB. A non-concurrent index build on this table is negligible; re-check size before any production promotion. | assessed; production NOT migrated |

## B. Legacy UAT findings against the current architecture
The original UAT document is not in the repository; the five findings named in the directive were reproduced against the code.
| Finding | Reproduced? | Action | Evidence |
|---|---|---|---|
| Survey publication failure | Yes. Publication is four calls (create survey, add version, publish, create and activate campaign). If a later call failed, the wizard reported the error but its next attempt sent no survey id, so a retry created a SECOND survey. | The wizard now reuses the saved survey id on retry | Unit test fails before the fix and passes after |
| Feedback editor reset | Yes. The create and version actions threw on any API error, so the page error boundary replaced the editor and the owner's draft was lost; after a successful create only the name reset (questions stayed). | Actions return a result; the editor keeps the whole draft and shows an alert on failure; a saved new form resets name and questions together | Unit test (failed, rejected, then saved) |
| Responsive layout | Not reproduced. | Existing overflow checks cover the survey builder at 390 px and the moderation screen at 320 to 1920 px, en and ar, light and dark | W4 surveys and moderation specs (hosted CI) |
| Obsolete points messaging | Not rendered. The survey screens never show a points reward; the strings and the `pointsPerCompletion` data field exist but are unreferenced by any screen. | Guard tests added (customer Community copy in four locales; survey screens) | `community-points-no-earning-claims.test.ts` 6 of 6 |
| QR distribution | Not reproduced. Each survey campaign has its own link and QR on the Distribution view; the branch QR dialog offers the feedback QR and the join link. | Item-specific sharing confirmed by the existing W4 survey acceptance | W4 surveys spec (hosted CI) |

## C. Survey and feedback acceptance
Existing W4 acceptance (`surveys.spec.ts`) drives: template, edit, audience, distribution, mobile preview, publish, customer start and submit through the real API, duplicate and ineligible refusal, response retrieval, analytics and closing. Feedback form lifecycle: `feedback-form-lifecycle` and `feedback-idempotency` integration suites. Both run in hosted CI.

## D. QR, enrolment and identity
| Rule | Finding | Evidence |
|---|---|---|
| Business-level loyalty enrolment, permanent customer identity | A membership and a loyalty account are unique per customer and business (database unique indexes) and carry no branch column. Joining through two different branch QR codes of one business yields ONE membership and ONE account. | `loyalty-business-identity` integration 3 of 3 |
| Branch attribution without branch identities | The branch is recorded only as onboarding attribution (`customer_onboarding_events.branch_id`); the first join branch is kept when the same customer scans another branch QR. No branch-level loyalty table exists. | same suite |
| Item-specific QR and link sharing | Survey campaign link and QR are per campaign; feedback QR per branch and form version; enrolment link per business QR. | W4 surveys spec; existing QR suites |
| Cashier-only customer service | Counter operations require `loyalty:serve`, and the cashier role holds it. By earlier Owner decision (MOBILE-LOYALTY-NAV-01) owners and managers also reach Serve customers inside Loyalty. **Conflict with the directive wording: not changed; Owner decision needed.** | RBAC sweep tests (existing) |

## E. Drops atomic reservation protocol (activation disabled)
`drops/origin-reservation.ts` (origin port and coordinator) and `drops/tcsa-origin-port.ts` (TCSA offer as the first origin). The originating service decides availability, capacity, eligibility and expiry; Drops adds no second counter. Idempotent per customer and offer; an unsupported origin is redirect-only (`promise: none`); the control off, an origin error or an ambiguous answer is never reported as a reservation. No route; `TENTASHIP_DROPS_ENABLED` unchanged (absent, OWNER_APPROVAL_REQUIRED).
Evidence: 6 unit tests; 5 real-PostgreSQL tests (8 customers race for 3 units gives exactly 3 reservations; 5 parallel requests by one customer hold one reservation; not-open, expired, non-member and unknown offers reserve nothing; a reservation ends with the offer; control off and unsupported origin). The existing synthetic harness (own inventory, 8-way concurrency test) and its isolation test are unchanged. | tested

## F. Operator-assisted identity reconciliation
Isolated implementation, closed, no route: see `IDENTITY_RECONCILIATION_OPERATOR_FLOW.md`. Migration 0206 (`identity_merge_cases`) is new and NOT applied to any shared database; the migrator will apply it with the next governed run once this branch is merged. **Finding: no operator MFA facility exists**, so execution cannot be authorised until the Owner approves one. Evidence: 8 integration tests, 2 isolation unit tests, customer-data inventory classification. | implemented; tested; not enabled

## G. Network (Community) Points
| Item | Result |
|---|---|
| Issuance | Permanently closed in every deployed environment IN CODE (honoured only where `ENVIRONMENT` is unset or `development`); also classified PROHIBITED_RUNTIME_WRITE in the configuration registry. Reopening needs a code change and an Owner decision. |
| Historical records | Untouched: accounts, balances, ledger rows, decisions, reversals and negative reconciliation stay available. |
| Liability reconciliation | `CommunityPointLiabilityService` (read-only, aggregate-only, no identifiers) and `scripts/community-point-liability-report.ts` (read-only transaction). Read-only aggregate queries on staging and production: **0 accounts, 0 balance, 0 ledger rows, 0 award decisions, 0 pending, 0 drift in both**. Classification: `no_recorded_obligation`. |
| Evidence | integration test (aggregates only, drift reported but not corrected, no identifier in output); issuance unit tests including every deployed environment. |
| Owner decision | None required for the recorded balances (none exist). Do not extinguish or adjust anything; if balances ever appear, the Owner decides. |

## H. Translation, migrations, acceptance
| Item | Result |
|---|---|
| Reviewed locales | English 6,724 keys in 15 namespaces; Spanish, French and Arabic: 0 missing, 0 extra (parity test). |
| Draft locales | 12 machine-drafted locales stay AI_TRANSLATED and unreviewed (classification test); nothing released. |
| English-only strings | Staff moderation screen (14 labels in `customer-posts/copy.ts`) and the unused survey point strings; both wait for the translation process. |
| Migration integrity | Empty database to 0206 migrates in 5.4 s on PostgreSQL 16 (207 applied, new table present); migration drift check OK; 0204 and 0205 additive, rollback-tested (R05); 0206 additive (new table only). |
| Local tests | API unit 6,194 (2 stale-journal failures before commit, fixed); web unit 416 files / 3,426 tests all passed; targeted integration suites for every changed area passed. A full local integration run was stopped after 21 of 300 files (about 2 hours); the 4 local failures (forensic reader and stripe evidence tooling: file-permission checks) are environmental (root user) and unrelated to this change. Hosted CI is the authority. |
| Browser, PWA, responsive, security, performance | Acceptance suites unchanged and run by hosted CI; R05 results stand (PWA 4/4, TCSA 1/1, Community 18/18, moderation 5/5, bundle +0.53 percent, lookup 0.6 ms). |

## Owner decisions outstanding
1. Promote 0204, 0205 and 0206 to production (and whether to apply 0206 to staging).
2. Operator MFA facility (method, enrolment, recovery); required before any identity merge can run.
3. Whether to authorise the operator-assisted merge at all, and the rollback window (30 days proposed).
4. Cashier-only service wording versus the existing owner and manager access.
5. Translation review of the staff moderation copy and the 12 draft locales.
6. Staging activation of moderated Community publication (runbook: `HFR_12_COMMUNITY_STAGING_ACTIVATION_RUNBOOK.md`) and `deploy-staging`.
7. Drops: approval to build the customer-facing Drops screens on top of the protocol, and any further origin kinds.
8. Final public-release signature.

## HFR-12-R01A-F: security hardening and post-merge reconciliation (follow-up PR)
Start: main 28ca1836 (PR #1043 merged by the Owner). Nothing activated, deployed or applied to a shared database.
| Stage | Result | Status |
|---|---|---|
| A separation of duties | Three distinct operators enforced in the service and by new database CHECK constraints (migration 0207; 0206 unchanged). Every prohibited combination tested. | implemented; tested |
| B proof and MFA freshness | Re-validated inside the execution transaction; inclusive 30 / 15 minute boundaries; renewal path; concurrent execution tested. | implemented; tested |
| C governed emergency rollback | Available while execution is closed; needs permission, fresh MFA, justification; refuses unauthorised, duplicate, concurrent, stale-window and conflicting rollbacks; evidence is final (trigger). Without an Owner-approved MFA facility and authorizer it is refused in production, as is execution. | implemented; tested |
| D Drops capacity integrity | **Correction to the PR #1043 review: finding 4 was wrong.** The authoritative origin (`TicketService.claim`) caps ISSUED tickets in any state (`countIssued`), so a cancelled, expired or revoked ticket does NOT recover capacity. The pre-check already matched; it was a second copy of the rule. Now one function (`countIssuedTickets`) serves both the atomic claim and the availability check. Tested for claimed, active, expired and revoked, held-limit recovery, duplicate and last-unit races. | implemented; tested |
| E observability | The coordinator logs one structured record per origin failure (kind, stage, error class, machine code, 12-character digest of the reference); never customer ids, references, messages or proofs; a failing logger changes nothing; still fails closed. | implemented; tested |
| F acceptance | See the PR report: docs reconciled, 0206 byte-identical, 0207 additive and upgrade-tested on a rolled-back scratch schema, full chain migrates on a fresh PostgreSQL 16 database, hosted GitHub Actions run. Survey and feedback UAT defects re-checked (unit regressions plus hosted W4 survey acceptance). | see PR |

Owner decisions still open (unchanged by this block): operator MFA facility and the `identity_merge:rollback` permission model; whether to authorise the merge flow at all; the 30-day window; promotion of 0204-0207 to production.

