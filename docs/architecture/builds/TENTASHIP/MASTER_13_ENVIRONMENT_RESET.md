# MASTER-13: governed environment reset

## Purpose
The platform deliberately cannot erase its evidence: audit, consent, financial, moderation and governance rows are append-only by database trigger, and nearly every account-derived table references users, customers or businesses with ON DELETE RESTRICT. That is correct for real customers, but it left no sanctioned way to return a test environment to "one administrator". This block adds that door without weakening the evidence design.

## What it does
`apps/api/scripts/environment-reset/reset.mjs`, run by the migration authority through `.github/workflows/reset-environment.yml`:
- Keeps exactly ONE active platform administrator, named by the environment secret `RESET_KEEP_EMAIL` (never in the repository, never printed).
- Removes every other user, every customer, every business, and every row derived from them (computed from the foreign-key graph by closure).
- Never deletes from the tables in `retain-manifest.json` (legal documents and events, publication and screening policies, qualification rules, governance policies, badge definitions, B2B terms, retention policies, the platform owner designation).
- Rows of rows set by ON DELETE SET NULL stay with the reference cleared (for example audit rows).
- If a retained table points at a user who would be removed, the reset BLOCKS. With `--keep-referenced-authors` those authors are kept as DEACTIVATED users (sessions revoked); history is never rewritten. The platform owner designation must point at the kept administrator or the reset is refused.
- One transaction. Append-only triggers are switched off per affected table inside it and restored to their exact original state (including "always" triggers), compared before commit. Mutually referencing tables get their foreign keys dropped and re-created from their original definitions inside the same transaction; the full constraint-definition list is compared before commit. Any error rolls everything back.
- Writes one `platform.environment_reset` audit row (target, backup reference, counts per table). No schema change, no migration.

## Gates
Manual dispatch from main; full 40-character SHA equal to the tip of main; for apply, a Neon snapshot id (`snap-...`) taken before the run (recorded, not verified by the script: the Owner or operator takes the snapshot first, and restoring it stays a separate Owner action); the typed phrase `RESET <TARGET> <database name>`; the Owner's GitHub environment approval. `plan` is read-only and always rolled back.

## Evidence (local, disposable database cloned from the integration database: 61 users, 1946 customers, 39 businesses)
- Plan: 63 tables, thousands of rows; blocked correctly while retained tables referenced removed authors, and while the owner designation pointed at a removed user.
- Apply with `--keep-referenced-authors`: committed; 1 active administrator plus 7 deactivated authors remain, 0 customers, 0 businesses; 0 invalid foreign keys; trigger set identical to the source database apart from one trigger state I changed by hand during setup; audit append-only guard still refuses a delete afterwards.
- Refusals proven: missing or malformed backup reference, wrong typed phrase, wrong target.
- Unit tests: `apps/api/src/release/environment-reset.test.ts` (guards, ordering, quoting, restore states, manifest).
NOT done: no run against staging or production; no snapshot taken for this block; `RESET_KEEP_EMAIL` is not yet configured in any GitHub environment (Owner action).

## Risks
- A reset is irreversible except by restoring the snapshot. Take the snapshot first.
- The script trusts the supplied snapshot id; it cannot verify it from inside the database.
- A cycle-breaking step transiently drops and re-adds foreign keys inside the transaction (restored and compared).
- Real environments may reference removed users from retained tables (kept as deactivated authors) or have the owner designation on a user other than the kept administrator (the reset refuses).

## Future work
Neon snapshot verification inside the workflow once a read-only Neon credential is provisioned; reuse as the standard pre-launch "clean slate" for the final public-release rehearsal.
