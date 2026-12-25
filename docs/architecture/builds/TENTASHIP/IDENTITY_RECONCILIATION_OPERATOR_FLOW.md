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

## Implementation record (HFR-12F, hardened by HFR-12-R01)
Migration 0206 is unchanged; migration 0207 (`identity_merge_hardening`, additive) adds the columns, constraints and guard trigger below.

| Control | Where it is enforced |
|---|---|
| Clean dry-run plan, re-checked at execution (digest of both sides' impact counts) | `IdentityMergeService.propose` and `execute`; any change after approval returns `PLAN_CHANGED` |
| Hard blockers: legal hold, pending deletion, both with credentials, shared business memberships, platform-issued balance, open tickets, retired record with credentials or sessions, any non-movable customer-linked table holding rows for the retired record | `IdentityReconciliationService.plan` plus `unclassifiedReferences` (live catalogue, so a new customer-linked table blocks until classified) |
| **Three distinct operators** (R01A): proposer, approver, executor | Service: approver differs from proposer (`APPROVER_MUST_DIFFER`); the executing operator completes the step-up and may be neither the proposer nor the approver (`SEPARATION_OF_DUTIES`); the approver cannot be the operator who already stepped up; execution re-checks `EXECUTOR_MUST_DIFFER`. Database: CHECK `approver_differs`, CHECK `executor_distinct` (executor is neither), CHECK `executor_mfa` (the executor is the MFA-verified operator). |
| Ownership proof from EACH holder | a customer proof challenge for THAT customer, of a recovery, link or phone purpose; one challenge backs one case side only (partial unique index) |
| **Freshness at execution** (R01B) | Inside the locked execution transaction: both proofs must have been consumed within 30 minutes of the execution instant and still belong to their holder with a proof purpose (`PROOF_EXPIRED`); the operator MFA must be at most 15 minutes old and not in the future (`MFA_EXPIRED`). Boundaries are inclusive (exactly 30 / 15 minutes passes, one millisecond more fails). Renewal = record both proofs and the step-up again on the approved case. Database: CHECK `mfa_fresh_at_execution` (15 minutes). The proof window is enforced by the service only (it needs the challenge table). |
| Concurrency | the case row is locked `FOR UPDATE`; of two simultaneous executions (or rollbacks) exactly one runs and the other receives `CASE_STATE` |
| Operator MFA | injected verifier; none exists in production code, so execution AND rollback fail closed (`MFA_UNAVAILABLE`) until the Owner approves a facility |
| One open case per retired record | partial unique index |
| What moves | only `business_customer_memberships`, `loyalty_accounts`, `loyalty_purchase_events`, `customer_onboarding_events`, `consent_grants`, `loyalty_program_progress` (customer pointer only; ids, points and history unchanged). Auth challenges and auth events stay on the retired record as evidence. The retired customer row is never deleted. |
| Audit | one `audit_log` row per step (append-only by database trigger): ids, digests and counts only; no phone, email or free text |
| **Governed emergency rollback** (R01C) | NOT gated by `IDENTITY_MERGE_EXECUTION_ENABLED`: closing new merges never traps an executed one. Requires, in order: a 10-500 character justification (stored on the case, only its digest and length in the audit), the `identity_merge:rollback` permission through an injected authorizer (none exists in production code: refused, `PERMISSION_DENIED`), the operator's own fresh MFA (15 minutes), then under the row lock: status `executed`, inside the 30-day window (a PROPOSED default awaiting the Owner), every recorded row still with the survivor, and no change in the number of rows hanging off the moved accounts and memberships since the merge (activity since the merge refuses the rollback: `ROLLBACK_CONFLICT`, manual review). It re-points exactly the recorded rows back; nothing is deleted and no balance, reward or history changes. A duplicate or concurrent rollback is refused. |
| Evidence is final | trigger `identity_merge_cases_guard`: rows are never deleted; a cancelled or rolled-back case is final; an executed case may only move to rolled-back and its executed evidence cannot change; CHECK `rollback_evidence` requires the justification and the rolling-back operator's own fresh MFA |
| Closed | no route; control honoured only locally and in tests; classified PROHIBITED_RUNTIME_WRITE; runtime role `NO_ACCESS` |

Evidence: 20 integration tests (every prohibited operator combination at service and database level, freshness boundaries, renewal, concurrent execution, governed rollback with each refusal, rollback while execution is closed, duplicate and concurrent rollback, conflict refusal, immutability, proofs, blockers) plus a 0206 to 0207 upgrade test and isolation unit tests.
