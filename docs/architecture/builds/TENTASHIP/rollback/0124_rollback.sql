-- ROLLBACK EVIDENCE for migration 0124 (business_assets). NOT EXECUTED against any shared database. Run only on Owner instruction, in a transaction, after a restore point.
-- 0124 is purely additive (one new table, one guard function and two triggers). It refuses to run once any asset row exists, because dropping the table deletes
-- the only record of which images a business owns and what was stored (object storage content is not touched by this script). Afterwards delete the newest drizzle ledger row (0124).
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM business_assets) THEN
    RAISE EXCEPTION '0124 rollback refused: asset rows exist and would be deleted';
  END IF;
END
$$;
DROP TRIGGER business_assets_no_truncate ON business_assets;
DROP TRIGGER business_assets_guard_trg ON business_assets;
DROP FUNCTION business_assets_guard();
DROP TABLE business_assets;
COMMIT;
