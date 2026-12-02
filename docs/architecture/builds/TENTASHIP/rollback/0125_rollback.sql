-- ROLLBACK EVIDENCE for migration 0125 (business_rfm_configs). NOT EXECUTED against any shared database. Run only on Owner instruction, in a transaction, after a restore point.
-- 0125 is purely additive (one new table, one guard function and two triggers). It refuses to run once any configuration row exists, because dropping the table
-- deletes the only record of a business's segmentation rules and their history. Afterwards delete the newest drizzle ledger row (0125).
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM business_rfm_configs) THEN
    RAISE EXCEPTION '0125 rollback refused: RFM configuration rows exist and would be deleted';
  END IF;
END
$$;
DROP TRIGGER business_rfm_configs_no_truncate ON business_rfm_configs;
DROP TRIGGER business_rfm_configs_guard_trg ON business_rfm_configs;
DROP FUNCTION business_rfm_configs_guard();
DROP TABLE business_rfm_configs;
COMMIT;
