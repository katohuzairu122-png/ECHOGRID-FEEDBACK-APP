# QUALITY-01 batch 4: report retention purge

Status: implemented and tested locally. Not merged, not deployed, never run against a shared database.

## What it is
`apps/api/scripts/quality-retention-purge.mjs`: a manual, migrator-run purge for product-problem reports. Retention is 730 days (Owner-confirmed); each report carries its own `expires_at`.

- Removes only reports past `expires_at` AND not open (SUBMITTED, TRIAGED, UNDER_REVIEW, IN_PROGRESS and REOPENED are never purged, whatever their age).
- The report's history goes with it by the foreign-key cascade. The history guard permits that delete only because the report row is already gone; history can never be deleted on its own.
- **Dry run by default** (counts only). `--execute` is required to delete; `--batch=N` (1 to 500, default 200).
- Prints counts only: never report text, identities or the connection string.

## Governance
- The runtime role has no DELETE on the report tables and none is granted; the script needs a privileged connection. No migration, no new table, no runtime-role change.
- No route, cron, queue or scheduled caller. Cadence and any legal-hold rule are Owner decisions; legal hold is not modelled, so every run is a reviewed manual step.
- Account-erasure (cascade on the reporter) is unchanged.

## Verification (local, disposable database)
`quality-retention.integration.test.ts` 5/5: open-status parity with shared-types, input validation, expired-and-closed removed with history, open or reopened expired reports and fresh closed reports kept, batch size respected, history alone still undeletable. CLI smoke: dry run, `--execute`, missing `DATABASE_URL` (exit 2). tsc (api tests) and eslint clean.

## Open Owner items
Run cadence and who runs it; legal-hold policy; whether purge events need an audit record outside the database log.
