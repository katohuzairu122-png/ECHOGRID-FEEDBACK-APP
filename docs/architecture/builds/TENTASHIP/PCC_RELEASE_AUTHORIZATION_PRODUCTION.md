# Release authorization instrument: PRODUCTION (blank, for the Owner)

Nothing here is authorized until the Owner completes and returns section 1. Claude does not deploy, migrate, activate or approve GitHub environment gates.

## 1. Owner authorization (fill in)
| Item | Value |
|---|---|
| Environment | production only (Neon project `divine-voice-54333763`, production Workers) |
| Migrations authorized | 0175, 0176 / 0177, 0178 (strike what is not authorized) |
| Source commit (main, after the Owner's merge) | ____ |
| Maintenance window | ____ |
| Snapshot identifier recorded before migrating | ____ |
| Deploy order authorized | API, then web |
| Features to activate | NONE by default; `TENTASHIP_SHUFFLE_DISCOVERY_ENABLED` only if named here |
| Owner name and date | ____ |

## 2. Preconditions (all must be true)
- [ ] STAGING completed first with the evidence returned and accepted by the Owner.
- [ ] A Neon branch of production (from the snapshot) migrated first as a dry run and then deleted on the Owner's instruction.
- [ ] The Owner merged the pull requests in scope and hosted CI is green on the merge commit.
- [ ] `PCC_G6_MIGRATION_RUNNER_REHEARSAL.md` reviewed; Neon runner rehearsal done or the Owner accepts the local rehearsal in writing.
- [ ] Snapshot taken and identifier written above.
- [ ] Permissions seed present (`db:seed` is idempotent).

## 3. Steps
1. Record `select count(*), max(created_at) from drizzle.__drizzle_migrations` (expected 175 and 1797200000002 before, as last inspected; re-read it, do not assume).
2. `pnpm --filter @echo-grid-feedback/api db:migrate` against production only.
3. Re-run the count (179 after 0175 to 0178).
4. Deploy the API Worker, then the web Worker.
5. Verify: `/api/v1/health`; `PCC_19_RELEASE_READINESS.md` section 5 checklist; `TENTASHIP_SHUFFLE_DISCOVERY_ENABLED` still off unless authorized (the discovery routes answer 404).

## 4. Rollback
Redeploy the previous Worker versions (old code ignores the new tables). Restore the snapshot only if data must be reverted (data written after it is lost). Migrations are additive; the sanctions immutability triggers block row-level reversal and removal is an Owner-authorized, audited action.

## 5. Evidence to return
Counts before and after, snapshot identifier, deploy identifiers, checklist results, and any deviation. Status words stay strict: deployed and activated are claimed only with this evidence.
