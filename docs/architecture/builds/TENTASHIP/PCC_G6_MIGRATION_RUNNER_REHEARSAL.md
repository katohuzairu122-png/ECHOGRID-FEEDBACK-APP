# PCC-OD04 Group 6: migration runner rehearsal (LOCAL, 0174 to 0178)

Status: executed 2026-12-16 on a disposable LOCAL PostgreSQL 16.15 database. This is NOT the Neon rehearsal the directive asked for: the Neon host is not in this environment's network allow-list, so a runner rehearsal against a fresh Neon branch is **BLOCKED** and needs the Owner to allow that network path (or to run the commands below themselves). Shared staging and production were not touched.

## What was run (the real runner, `drizzle-kit migrate`, the same command as `pnpm --filter @echo-grid-feedback/api db:migrate`)
1. Empty database. Runner applied a folder truncated to the first 175 journal entries (0000 to 0174): `__drizzle_migrations` = 175 rows, latest `created_at` 1797200000002. This reproduces the documented staging and production state.
2. Synthetic data at that state: 2 customers and 6 `customer_sanctions` rows (warning, suspend, lift each); digest `56077b6063b9615924ea0f2b06056bc2`.
3. Runner applied the real folder (0175 to 0178, four migrations): `__drizzle_migrations` = 179 rows.
4. A second runner invocation applied nothing and left 179 rows (idempotent).

## Results
| Check | Result |
|---|---|
| Pre-existing rows after 0175 | 6 rows, digest identical to step 2 |
| 0175 backfill | per customer chain_seq 1, 2, 3; first row has null prev_hash |
| Tables from 0176 to 0178 | `platform_staff_grants`, `platform_staff_invitations`, the four `discovery_*` tables present |
| Guard | UPDATE of a sanction refused by `CUSTOMER_SANCTIONS_IMMUTABLE` |
| Drift check (`db:check`) | OK, `drizzle/` matches `src/db/schema/` |
| Integration suites on the migrated database | 6 files, 48 tests pass: pcc-18c, pcc-od04-d, shuffle-discovery, runtime-role-security, customer-data-inventory, pcc-07-09 overviews |

## Findings
- **Seed dependency.** The runner creates no permission rows. On the freshly migrated database the discovery integration test failed (403) until `pnpm --filter @echo-grid-feedback/api db:seed` populated the 41 permissions. Production and staging already hold them; for a new environment the seed is a required release step, not part of the migrations.
- Migrations 0177 and 0178 are additive (new tables only) and do not alter existing rows. 0175 adds columns and triggers to `customer_sanctions` and backfills the chain (rehearsed above on synthetic rows only).

## Not covered
Real Neon branch and runner there; production-sized data; timing and lock duration at production volume; the application against the migrated Neon branch; rollback executed (design only: PCC-19 section 4).

## To close the Neon gap (Owner action)
Allow the Neon host for this environment, or run on a fresh branch of STAGING (never the default branch): create the branch, set `DATABASE_URL` for that branch in a private shell (never in a log or a report), run `pnpm --filter @echo-grid-feedback/api db:migrate`, run the checks in `PCC_19_RELEASE_READINESS.md` section 1a, then delete the branch only on the Owner's instruction. Branch `br-shy-queen-aueufksu` from the earlier statement-level rehearsal still exists.
