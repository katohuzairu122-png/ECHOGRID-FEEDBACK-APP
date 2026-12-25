# Identity reconciliation: operator-assisted flow (ISOLATED IMPLEMENTATION, closed, not enabled)

Status (HFR-12F): the flow is **implemented in isolation and CLOSED**. `IdentityMergeService` and the table `identity_merge_cases` (migration 0206, NOT applied to any shared database) exist and are tested on disposable databases, but there is no route, no job and no caller; execution is refused in every deployed environment even if `IDENTITY_MERGE_EXECUTION_ENABLED` were set (honoured only where `ENVIRONMENT` is unset or `development`), and **no live account merge may run** until the Owner authorizes this flow, the operator MFA facility and the financial treatment of platform-issued balances. Nothing here has changed a customer, membership, balance or ledger in any shared environment.

**Finding (HFR-12F): the platform has no operator multi-factor facility.** Customers have recovery codes and proof challenges; operators (platform and business users) have none. The merge therefore takes an injected `OperatorStepUpVerifier`, and production wiring supplies none, so a step-up reports `MFA_UNAVAILABLE` and execution cannot proceed. Building an operator MFA facility is a separate authentication block that needs an Owner decision (method, enrolment, recovery); it is not invented here.

## Purpose and scope
Some people hold more than one customer record (a shared phone or email). Permanent identity, memberships, points and history are preserved by default and records are **never merged automatically**. This document defines the only acceptable shape of a human-assisted merge, so the Owner can approve or reject it.

## What exists today (read-only)
| Piece | Behaviour |
|---|---|
| `IdentityReconciliationService.report()` | Finds shared phone and email groups. Masked identifiers, counts only. |
| `IdentityReconciliationService.plan(survivor, retired)` | **Dry run** for one ordered pair. Lists what a merge would touch (memberships, loyalty accounts and points, purchases, Community Point balance, open tickets, credentials, sessions), the businesses where both hold a membership, and every blocker. `executionAvailable` is always `false`. No route exposes either method. |
| Integration tests | Prove both methods write nothing, return no phone or email, and refuse an invalid or identical pair. |

## Blockers the plan reports (a merge cannot proceed while any stands)
deleted or inactive record, an unreleased legal hold, a pending deletion request, credentials on both records, shared business memberships (each needs an explicit, per-business balance decision, never a silent sum), any platform-issued Community Point balance (needs the separate Owner-approved financial reconciliation), open tickets.

## Required controls before any execution (all of them)
1. One-time **ownership proof from the holder of each identity** (not only the operator).
2. Operator **multi-factor step-up** inside its time window (existing step-up facility).
3. A **second named approver**, different from the operator.
4. An **append-only audit record**: both ids, proofs, approver, reason, plan hash.
5. A **rollback snapshot** of every affected row set, retained for a defined window, with a tested restore procedure.
6. **Written Owner authorization** of this flow, of the rollback window, and of the treatment of platform-issued balances.

## Rollback safeguards (to be built only after authorization)
The merge would be one database transaction that records an immutable mapping (retired id to survivor id) and the snapshot reference; the retired record is soft-retired (never deleted); a restore re-points the mapping rows from the snapshot. A restore test on a disposable database must pass before the first live use.

## Out of scope / forbidden
Automatic merging, silent balance summing, merging across different verified owners, deleting a retired identity, any change to ledgers, and any route that exposes `plan` without role and step-up checks.

## Implementation record (HFR-12F)
| Control | Where it is enforced |
|---|---|
| Clean dry-run plan, re-checked at execution (digest of both sides' impact counts) | `IdentityMergeService.propose` and `execute`; any change after approval returns `PLAN_CHANGED` |
| Hard blockers: legal hold, pending deletion, both with credentials, shared business memberships, platform-issued balance, open tickets, retired record with credentials or sessions, any non-movable customer-linked table holding rows for the retired record | `IdentityReconciliationService.plan` plus `unclassifiedReferences` (live catalogue, so a new customer-linked table blocks until classified) |
| Ownership proof from EACH holder | a customer proof challenge for THAT customer, consumed within 30 minutes, of a recovery, link or phone purpose; one challenge backs one case side only (partial unique index) |
| Operator MFA | injected verifier; none exists in production code; the executor must be the user whose step-up was recorded |
| Separation of duties | proposer, approver and executor are three different people; approver differs from proposer by a CHECK constraint |
| One open case per retired record | partial unique index |
| What moves | only `business_customer_memberships`, `loyalty_accounts`, `loyalty_purchase_events`, `customer_onboarding_events`, `consent_grants`, `loyalty_program_progress` (customer pointer only; ids, points and history unchanged). Auth challenges and auth events stay on the retired record as evidence. The retired customer row is never deleted. |
| Audit | one `audit_log` row per step (append-only by database trigger), ids and digests only, no phone or email |
| Rollback | snapshot of moved row ids held 30 days (a PROPOSED default awaiting the Owner); rollback re-points exactly those rows back; the database refuses an executed case without both proofs, MFA, approval and a snapshot |
| Closed | no route; control honoured only locally and in tests; classified PROHIBITED_RUNTIME_WRITE in the configuration registry |

Evidence: 8 integration tests (full flow with exact rollback, closed control in every deployed environment, MFA unavailable, separation of duties, proof rules, blockers, one open case and plan change, movable-table integrity) and 2 isolation unit tests.

