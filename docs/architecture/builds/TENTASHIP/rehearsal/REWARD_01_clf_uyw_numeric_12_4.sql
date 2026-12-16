-- REWARD-01 / PCC-OD04-E: widen the four loyalty money columns from numeric(11,3) to numeric(12,4).
-- STATUS: PROPOSAL. NOT in apps/api/drizzle, NOT in the journal, NOT applied to any shared database. Do not run without the Owner's written authorization.
-- Lossless: every stored value keeps its exact numeric value (it only gains a trailing zero). Integer digits stay 8 (11-3 = 12-4).
-- Rollback only while NO value has a fourth decimal: ALTER ... SET DATA TYPE numeric(11,3) (it rounds silently otherwise, so run the guard query first).
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';
ALTER TABLE loyalty_rewards ALTER COLUMN reward_value SET DATA TYPE numeric(12,4);
ALTER TABLE loyalty_rewards ALTER COLUMN max_budget SET DATA TYPE numeric(12,4);
ALTER TABLE loyalty_purchase_events ALTER COLUMN qualifying_amount SET DATA TYPE numeric(12,4);
ALTER TABLE loyalty_transactions ALTER COLUMN purchase_amount SET DATA TYPE numeric(12,4);
COMMIT;
