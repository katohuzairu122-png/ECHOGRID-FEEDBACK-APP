# CCP Owner Rulings Phase II (2026-12-03)

Purpose: record Phase II rulings OD-08..OD-19 and the evidence for each. Status words: IMPLEMENTED, LOCALLY VERIFIED, HOSTED CI VERIFIED, MERGED, DEPLOYED, ACTIVATED. Nothing here activates a feature flag, changes a price or touches production.

## OD-08: 80% single-contributor dominance threshold (IMPLEMENTED, LOCALLY VERIFIED)
- Rule: a cell is suppressed when one contributor supplies **80% or more** of its money. Only strictly lower shares publish.
- Change: `publishable()` in `apps/api/src/analytics-aggregate/privacy-aggregate.ts` now tests `top * 100 < total * 80` (was `<=`, which published at exactly 80%). `MAX_TOP_CONTRIBUTOR_SHARE_PERCENT` stays 80.
- Preserved unchanged: minimum cell sizes 5 internal / 10 cross-business research / 20 public, complementary suppression (suppressed cells fold into `other`, which must itself pass; otherwise the result is withheld) and differencing protection.
- Tests: `privacy-policy.test.ts` now asserts exactly 80% is suppressed, 79.999% publishes, 80.001% is suppressed. `vitest run src/analytics-aggregate`: 42 passed.

## OD-15: rollback / forward-recovery evidence for migrations 0110-0121 (IMPLEMENTED, LOCALLY VERIFIED)
Evidence files: `docs/architecture/builds/TENTASHIP/rollback/0110_rollback.sql` .. `0121_rollback.sql` (one per migration, same style as 0122+). Each runs in one transaction, refuses with an explicit error when it would delete evidence rows, and is NOT executed against any shared database.

| Migration | Classification | Recovery |
|---|---|---|
| 0110 partnership tables | additive, data-bearing | refuse if rows exist; drop 4 tables in FK order |
| 0111 messaging/proposals/moderation/notifications | additive, data-bearing (append-only evidence) | refuse if rows exist; drop 8 tables, 8 triggers on 0110 tables, 7 functions |
| 0112 participation events + withdrawal | additive + replaced function | refuse if events or withdrawn rows exist; restore the 0081 guard function; restore the 2-value status CHECK |
| 0113 composite participation FK | constraint swap, reversible | restore single-column FK; drop unique index |
| 0114 admin partnership moderation | additive columns + constraint swap | refuse if admin-attributed rows exist; drop columns/constraints; restore 0111 constraints (the `actor_role` backfill is derived data) |
| 0115 composite moderation FK | constraint swap, reversible | restore 0114 FK; drop unique index |
| 0116 research invitation preference | additive, data-bearing | refuse if rows exist; drop 2 tables |
| 0117 partner-marketing consent | additive, data-bearing | refuse if rows exist; drop 2 tables, index, function |
| 0118 terms lifecycle/acceptance | additive + replaced function, data-bearing | refuse if receipts, events, documents, linked participations or `terms_reaccepted` events exist; restore the 0112 guard function and event CHECK |
| 0119 research requests/responses | additive, data-bearing | refuse if rows exist; drop 3 tables, 3 functions |
| 0120 single report per survey version | index only, reversible | drop unique index |
| 0121 email verification tokens | additive, data-bearing | refuse if rows exist; drop table |

No operation is irreversible without the refusal guard: once evidence rows exist the only recovery is the restore point (forward recovery), and the files say so.

Verification (disposable local PostgreSQL 16 only):
- `node tools/rollback-rehearsal.mjs <local admin url>` applies the journal to 0109 in one scratch database and to 0121 in another, runs the rollbacks 0121 -> 0110, and compares `pg_dump --schema-only`. Result: **SCHEMA IDENTICAL**. The tool refuses non-local hosts and drops both databases.
- The first run of this drill found three defects in the draft evidence (two missing triggers and a missing function in 0111, a quoting error in 0112); they were fixed and the drill re-run clean. That is the reason the schema comparison exists.
- Guard behaviour checked on real rows for 0121 and 0116: rollback refused, objects untouched, then succeeded once rows were removed.
- `tools/staging-release-preflight.mjs` now reports no rollback gap; its test asserts an empty gap list.

## Pending / later sections
OD-09..OD-14 analyses and OD-16..OD-19 staging operations are recorded in later sections of this file as they complete.
