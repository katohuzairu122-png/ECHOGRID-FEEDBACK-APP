# PCC-OD04-E: CLF / UYW numeric(12,4) precision assessment

Status: assessment, migration SQL and rehearsal instructions prepared. NOTHING is applied to a shared database, nothing is added to `apps/api/drizzle` or the migration journal, no financial storage is changed, and CLF and UYW stay REFUSED. Extends `REWARD_01_CLF_UYW_PRECISION_DESIGN.md`.

## 1. Scope (verified in the schema and migrations)
Four money columns are `numeric(11,3)` (migration 0108): `loyalty_rewards.reward_value`, `loyalty_rewards.max_budget`, `loyalty_purchase_events.qualifying_amount`, `loyalty_transactions.purchase_amount`. No other money column exists; `loyalty_settings.points_per_currency_unit numeric(6,2)` is a rate, not money, and is unaffected. Widening to `numeric(12,4)` keeps eight integer digits and adds one decimal.

## 2. Finding that changes the sequence (rehearsed, not assumed)
On a disposable local database holding real rows written by the existing precision tests, the four columns were widened with `rehearsal/REWARD_01_clf_uyw_numeric_12_4.sql`:
- **Data is preserved.** Row counts, sums and a hash of the normalised values are identical before and after (for example `qualifying_amount`: 8 rows, 2639.586 before, 2639.5860 after, same fingerprint). The rollback guard returns 0 rows needing a fourth decimal. A value such as 1234.5678 is now storable.
- **The application breaks on the widened columns.** PostgreSQL returns numeric text with the full scale (`12.3450`, `100.5000`). Three existing integration tests in `loyalty-kwd-precision` fail on that text (`expected '12.3450' to be '12.345'`). More seriously, `toMilli` accepts at most three decimals, so any read that parses a stored value (`toMilli(reward.maxBudget)` in `loyalty-reward.service.ts`, `overlay-guard.ts`, `promotion.ts`, `loyalty-analytics.ts`, `privacy-aggregate.ts`, `automation-events.ts`) would throw on `100.5000`. The same parser exists in three copies (`loyalty/money-storage.ts`, `loyalty/budget-limit.ts`, `loyalty/overlays/exact-decimal.ts`).
- Therefore the earlier design statement that the migration ships "in the same release" as the code is NOT sufficient. The migration must be applied only AFTER code that tolerates it is live.

## 3. Required sequence (three separately authorized steps)
1. **Code first, behaviour unchanged.** One shared exact-decimal module (replace the three parsers) that accepts up to four decimals when parsing stored text and trims trailing zeros, stores amounts as integer ten-thousandths, caps input by the live storage scale (`moneyStorageScale` already reads the column type from the catalogue and takes the minimum, so it reports 3 until the migration), and still refuses CLF/UYW. Prove with the existing KWD/JOD/JPY matrix passing against BOTH the 11,3 and the 12,4 schema (the rehearsal database makes this a repeatable check).
2. **Migration.** Apply `REWARD_01_clf_uyw_numeric_12_4.sql` in a governed window after a Neon snapshot, via the migration runner, with the before/after checks in `rehearsal/REWARD_01_clf_uyw_checks.sql` (types 11,3 to 12,4; identical fingerprints). Short ACCESS EXCLUSIVE lock per table; `lock_timeout` is set in the script.
3. **Enable CLF and UYW.** Remove them from `UNSUPPORTED_PRECISION_CURRENCIES`, give exponent 4, run the REWARD-01 matrix for them (purchase, accrual, refund, reporting, display), then enable per business.

## 4. Rollback
Before step 2: nothing to undo. After step 2 and before any CLF/UYW value exists: `ALTER ... SET DATA TYPE numeric(11,3)` is lossless (guard query returns 0). After a fourth decimal is stored, narrowing would round silently: do not narrow; instead keep the wider type and disable the currencies.

## 5. Rehearsal instructions (local or an isolated Neon branch; never shared staging or production)
1. Create a disposable database from the current schema; run the existing precision tests so real rows exist.
2. `psql -f docs/architecture/builds/TENTASHIP/rehearsal/REWARD_01_clf_uyw_checks.sql` and keep the output (types and fingerprints).
3. `psql -f docs/architecture/builds/TENTASHIP/rehearsal/REWARD_01_clf_uyw_numeric_12_4.sql`.
4. Run the checks again: types are 12,4 and every fingerprint is unchanged.
5. Run `loyalty-kwd-precision` and `core-loyalty-acceptance`. With the CURRENT code three assertions fail (section 2); with the step 1 code they must pass.
6. Record the outputs. The real Neon rehearsal is blocked here by the network allow-list.

## 6. Status
| Item | Status |
|---|---|
| Assessment, SQL, checks, sequence | implemented (documents and scripts only) |
| Local rehearsal on a disposable copy | done: data preserved, application incompatibility found |
| Shared-database change, journal entry, code change | NOT done, not authorized |
| CLF / UYW | still refused |
| Owner decisions | approve step 1 (code), step 2 (migration window), step 3 (enablement), each separately |
