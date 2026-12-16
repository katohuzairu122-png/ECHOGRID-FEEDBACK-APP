# REWARD-01: CLF and UYW storage-precision design (PROPOSAL, not applied)

Status: design prepared and the database step rehearsed on a disposable local database. CLF (Unidad de Fomento) and UYW (Unidad Previsional) use FOUR minor-unit digits. They remain REFUSED in production (`UNSUPPORTED_PRECISION_CURRENCIES`, `currencyExponent` throws `INVALID_CURRENCY`) until the Owner approves the migration below. Nothing here rounds, truncates or works around the limit.

## Why they are refused today
Loyalty money is stored as `numeric(11,3)` (migration 0108) in four columns: `loyalty_rewards.reward_value`, `loyalty_rewards.max_budget`, `loyalty_purchase_events.qualifying_amount`, `loyalty_transactions.purchase_amount`; application code holds exact thousandths (`apps/api/src/loyalty/money-storage.ts`). A fourth decimal cannot be stored.

## Proposed change (one migration, Owner-authorized, additive in meaning)
1. `ALTER COLUMN ... SET DATA TYPE numeric(12,4)` on the four columns (same pattern as 0108; widening scale and precision by one is lossless: every existing value keeps its exact numeric value and only gains a trailing zero).
2. Code: storage scale constant 3 -> 4 (`money-storage.ts` thousandths -> ten-thousandths), `LEDGER_SCALE` consumers, the `storageScale` cap in `loyalty-account.service.ts` and `loyalty-reward.service.ts` (LPC-14), serialization to the web client, then remove CLF and UYW from `UNSUPPORTED_PRECISION_CURRENCIES` and give them exponent 4 in `CURRENCY_EXPONENTS`.
3. Tests: the REWARD-01 matrix (purchase, accrual, refund, reporting, display) for CLF/UYW; the existing KWD/JOD cases must keep passing unchanged.
4. Rollback: narrowing back to `numeric(11,3)` is only possible while no value has a fourth decimal; so the migration must ship in the same release as, not before, the code that bounds input, and CLF/UYW stay disabled until the code is live. Take a snapshot immediately before the migration.

## Rehearsal evidence (disposable local database, 2026-12-16)
- On a copy of the application schema the four columns were changed to `numeric(12,4)` inside a transaction and rolled back: the four ALTER statements succeed; the copy had no loyalty rows, so a temp-table check proved preservation instead: the values 0, 0.001, 1234.567, 99999999.999 and 1500 are numerically identical after widening, a cast check shows `1234.5678::numeric(12,4)` keeps four decimals while the same value cast to today's `numeric(11,3)` is silently rounded to 1234.568 (which is why the application refuses the fourth decimal today instead of trusting the database), and a fifth decimal would likewise be rounded by the database, so the application must keep refusing it.
- Not rehearsed: the application changes in step 2 (not written), and a migration against a copy of real loyalty data.

## Decision requested from the Owner
Approve or decline: (a) the migration in step 1 for a future release, (b) enabling CLF and UYW only after step 2 and 3 are verified. Until then no code change is made.

## Correction (PCC-OD04-E, 2026-12-16)
Rehearsal on real rows showed the widening alone breaks reads: stored text becomes `100.5000`, which `toMilli` refuses. The migration must be applied only after the tolerant code is live (not "in the same release"). Sequence, evidence and scripts: `PCC_OD04_E_CLF_UYW_PRECISION_ASSESSMENT.md`.
