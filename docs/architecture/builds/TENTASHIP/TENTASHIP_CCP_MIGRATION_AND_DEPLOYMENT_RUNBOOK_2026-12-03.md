# Tentaship CCP: migration and deployment runbook (PROPOSED, NOT EXECUTED)

Status: authored 2026-12-03. Nothing here has been run. Per `CLAUDE.md` and ruling D15, no shared-database migration, staging or production deployment, or feature activation happens without the Owner's explicit instruction naming the environment.

## Scope

Migrations 0110 to 0128 on `main` (0129 once #721 merges). Ledgers on production and staging were at 0109 when last verified; step 1 re-verifies read-only.

## Ordered steps (staging first)

1. **Read-only preflight.** Confirm the target Neon project and branch, the applied ledger head, the runtime-role state, and the Worker versions currently deployed. Record the identifiers. No writes.
2. **Restore point.** Create a Neon snapshot or branch of the target and record its id and timestamp. Do not proceed without it.
3. **Dry run on a disposable database.** `ADMIN_URL=postgres://…@localhost:…/postgres npx tsx apps/api/scripts/sandbox/disposable-db.ts create sandbox_<run>` applies every migration in journal order to a throwaway local database (verified: 129 migrations, 211 tables); drop it afterwards with `drop`.
4. **Apply migrations to staging** in journal order (0110 to the head) using the governed migration path in `docs/MIGRATION-GOVERNANCE.md`. Run `scripts/check-migrations-current.mjs` before and after.
5. **Runtime role.** Regenerate and apply the runtime-role provision SQL, then run the verify SQL (it must show the manifest grants only).
6. **Deploy API and web to staging** through the existing deploy workflow (Owner approves the gate). All new flags remain unset.
7. **Smoke test with flags off.** Every flag-gated route returns the generic 404; existing customer, business and cashier flows are unchanged.
8. **Review, then repeat 2 to 7 for production** only on a separate explicit instruction.
9. **Activation** of any flag is a separate Owner instruction per flag and per environment, in this order of risk: CRM, RFM, analytics, integrations, automation (synthetic executor only), communications (needs the approved plan list), entitlement enforcement (needs the plan-to-feature mapping). Badges, Shuffle, Drops and `NETWORK_FEED_ENABLED` are out of scope.

## Rollback

Each migration has rollback evidence in `docs/architecture/builds/TENTASHIP/rollback/NNNN_rollback.sql`. The primary recovery is restoring the step 2 snapshot. Worker rollback is redeploying the previous version.

## Prerequisites the Owner must settle before step 6 matters

Approved plan list and feature mapping; promotions overlay policy; real storage and wallet provider approval; cashier Worker deploy-or-skip.
