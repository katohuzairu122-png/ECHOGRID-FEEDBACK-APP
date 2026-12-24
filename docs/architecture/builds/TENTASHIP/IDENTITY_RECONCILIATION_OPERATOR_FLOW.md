# Identity reconciliation: operator-assisted flow (DESIGN ONLY, not enabled)

Status: designed and prepared; **execution is not implemented and no live account merge may run** until the Owner authorizes this flow and the financial treatment of platform-issued balances (HFR-11-R05). Nothing here changes a customer, membership, balance or ledger.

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
