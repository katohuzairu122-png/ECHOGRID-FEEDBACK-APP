# PCA-06–08 — Attribution, candidate economic policy, and acceptance boundary

**Status:** Partial implementation; internal executable foundations only. Not a production-ready Partner Continuity and Acquisition Program.

## PCA-06 — Attribution and analytics

The existing durable source of a join is customer_onboarding_events. Its current source enumeration is business_qr, cashier_assisted and remote_invitation; none proves continuity acquisition. The existing loyalty_purchase_events record contains tenant/customer/membership references, confirmed/refunded/reversed status, amount and timestamps. The recorded original amount alone does not prove current positive net value after corrections. Do not retroactively attribute existing ordinary joins or purchases to continuity.

The candidate preview in acquisition-attribution-preview.ts accepts typed, synthetic or future server-resolved evidence only. It distinguishes joined, first purchase pending, first purchase confirmed and repeat purchase confirmed, excludes missing consent, reversed exits, pre-existing relationships, erased/test/fraud-held records, foreign or out-of-window purchase events, refunded/reversed events and events with unverified net value. Duplicate snapshots collapse; inconsistent event snapshots or multiple inconsistent acquisition claims for a customer/destination relationship fail closed. The optional measurement refund-review interval is an explicit test/preview parameter, not an approved policy. An empty denominator yields null, not a fabricated conversion rate. The aggregate returns counts and conversion ratios for a specified destination only; it is not exposed through an API.

Remaining: approved exit/cohort, transactionally linked offer selection and new join, approved onboarding source/attribution persistence, current refund/correction reconciliation, data retention and erasure, tenant permissions, aggregate privacy and actual dashboard. No acquisition cost, revenue, incremental gross margin or satisfaction metrics are manufactured. Future analytics must use approved business-funded cost evidence and a currency-consistent measurement period, not reward face value or subscription discounts.

## PCA-07 — PC-ECON/2 decision register

PC-ECON/1 remains unchanged: 1 unit per qualifying verified fulfilled orphan settlement, cap 10 per business per UTC month, 14-day provisional hold and 12-calendar-month expiry after vesting. No acquisition conversion under that contract and no implied billing benefit. The exact PC-ECON/1 terms SHA-256 is regression-pinned.

Candidate PC-ECON/2 is a proposed identifier, not a published policy. The internal economic gate denies all acquisition awards even when a synthetic preview reports a mature purchase. No credit quantity, monetary rate, financial action or activation flag is implemented.

| Decision | Recommended design direction — not approval |
|---|---|
| E1 qualifying outcome | Genuine first confirmed positive-net purchase after an approved review window; exclude a join, click, free offer alone, tests, fraud and refunds. Determine separately whether a repeat purchase earns anything. |
| E2 earning unit/cap | Choose a new rate and aggregate business-wide cap only after pilot unit economics; no branch multiplication. |
| E3 timing | Approve measurement window, vesting, expiry and handling of partial refunds/reversals before implementation. |
| E4 duplication | One qualifying new customer/destination relationship, with an explicit rule for overlaps with orphan settlement awards. |
| E5 compensation | Destination bears disclosed offer cost; no implied platform reimbursement, cash-out or transfer. |
| E6 accounting | Keep immutable policy versions and original awards; separately approve reversal, recovery and dispute dispositions. |
| E7 benefits | No invoice reduction, payment method or Stripe effect without distinct billing authorization and validation. |
| E8 pilot | Approve scope, cap/budget, verified participating businesses, measurement horizon, fraud thresholds and stop conditions. |

## PCA-08 — Acceptance and evidence matrix

Current additions are unit/contract regressions, not mounted lifecycle acceptance. Run exact-head hosted checks and record results; do not claim they passed from authored tests alone. The acceptance boundary remains explicitly unaccepted, with no input override to certify release.

| Required scenario | Coverage now | Remaining actual acceptance |
|---|---|---|
| Closure with zero obligations / pending request | Regression: existing policy block stays | Verified exit occurrence, distinct reviewer, obligation disposition, historical cohort |
| Active legacy enrollment | PCA-03 separate PR: readiness projection | Actual v2 version acceptance and capability approval/revocation |
| Offer eligibility and capacity | PCA-04 separate PR: structural validation | Persisted offer, moderation, concurrent reservation/fulfillment and exhaustion |
| Customer choice | PCA-05 separate PR: internal filtering | Authenticated customer, affected cohort, consent, opt-out, live matching and join |
| Join to conversion | PCA-06 synthetic evidence outcome tests | Actual joined customer, durable evidence, real purchase and correction/reversal |
| Duplicate or foreign evidence | PCA-06 unit tests | Real tenant isolation, concurrency and database uniqueness |
| Legacy terms and credit cap | PCA-08 protected-contract tests | Integrated database replay and unchanged historical records |
| Financial gate | PCA-07 synthetic outcomes cannot authorize issuance | Approved v2 policy, real economic integrity and authorization, no unauthorized billing |
| Privacy/erasure | PCA-06 excludes erased evidence | End-to-end source erasure and aggregate disclosure review |
| UI/notifications | Not implemented in this group | Localized business/customer/PCC views, mobile/desktop/RTL, consent and in-app delivery |
| Runtime and rollout | No migration or deployment here | Disposable PostgreSQL rehearsal, exact role grants, browser acceptance and separate pilot/release approval |

Run the added contract tests using:
```bash
pnpm --filter @echo-grid-feedback/api exec vitest run src/partner-continuity/acquisition-outcomes.test.ts src/partner-continuity/protected-contracts.test.ts
```
Run full API typecheck and normal hosted CI. After prerequisites are implemented, design real mounted API integration using a disposable database and actual server-side authorization; then execute actual browser journeys. Never substitute fixtures that assert a successful outcome for evidence of a working live journey.

## Release boundary

PCA-02 remains incomplete. PCA-03–05 foundations are in separate PR #961. These changes add internal contracts, not enrollment, attribution persistence, public offers, customer redistribution, credit minting, or an activated service. No new schema, migration, credentials, external provider, production record or deployment. Do not advance to operational launch until the earlier blocks are completed and reviewed and the Owner explicitly approves policy and release.
