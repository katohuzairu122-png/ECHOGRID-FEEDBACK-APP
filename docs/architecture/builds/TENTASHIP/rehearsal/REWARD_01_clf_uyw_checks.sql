-- Read-only checks for the REWARD-01 widening. Run BEFORE and AFTER; the fingerprint values must be equal and the types must change from 11,3 to 12,4.
SELECT table_name || '.' || column_name AS col, numeric_precision AS p, numeric_scale AS s
  FROM information_schema.columns
 WHERE (table_name, column_name) IN (('loyalty_rewards','reward_value'),('loyalty_rewards','max_budget'),('loyalty_purchase_events','qualifying_amount'),('loyalty_transactions','purchase_amount'))
 ORDER BY 1;
-- Value fingerprint (independent of trailing zeros): row count, sum and a hash of the normalised values.
SELECT 'loyalty_rewards.reward_value' AS col, count(reward_value) AS n, coalesce(sum(reward_value),0)::text AS total, md5(coalesce(string_agg(trim_scale(reward_value)::text, ',' ORDER BY id),'')) AS fp FROM loyalty_rewards
UNION ALL SELECT 'loyalty_rewards.max_budget', count(max_budget), coalesce(sum(max_budget),0)::text, md5(coalesce(string_agg(trim_scale(max_budget)::text, ',' ORDER BY id),'')) FROM loyalty_rewards
UNION ALL SELECT 'loyalty_purchase_events.qualifying_amount', count(qualifying_amount), coalesce(sum(qualifying_amount),0)::text, md5(coalesce(string_agg(trim_scale(qualifying_amount)::text, ',' ORDER BY id),'')) FROM loyalty_purchase_events
UNION ALL SELECT 'loyalty_transactions.purchase_amount', count(purchase_amount), coalesce(sum(purchase_amount),0)::text, md5(coalesce(string_agg(trim_scale(purchase_amount)::text, ',' ORDER BY id),'')) FROM loyalty_transactions;
-- Rollback guard (after the widening): must return 0 for every column before narrowing back is allowed.
SELECT (SELECT count(*) FROM loyalty_rewards WHERE reward_value <> round(reward_value,3) OR max_budget <> round(max_budget,3))
     + (SELECT count(*) FROM loyalty_purchase_events WHERE qualifying_amount <> round(qualifying_amount,3))
     + (SELECT count(*) FROM loyalty_transactions WHERE purchase_amount <> round(purchase_amount,3)) AS rows_needing_a_fourth_decimal;
