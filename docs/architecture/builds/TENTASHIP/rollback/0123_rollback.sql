-- ROLLBACK EVIDENCE for migration 0123 (loyalty_card_designs). NOT EXECUTED against any shared database. Run only on Owner instruction, in a transaction, after a restore point.
-- 0123 is purely additive (one new table, one guard function and two triggers). It refuses to run once any design exists, because dropping the table deletes
-- the only record of a business's card design versions. Afterwards delete the newest drizzle ledger row (0123).
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM loyalty_card_designs) THEN
    RAISE EXCEPTION '0123 rollback refused: card designs exist and would be deleted';
  END IF;
END
$$;
DROP TRIGGER loyalty_card_versions_no_truncate ON loyalty_card_designs;
DROP TRIGGER loyalty_card_versions_guard_trg ON loyalty_card_designs;
DROP FUNCTION loyalty_card_versions_guard();
DROP TABLE loyalty_card_designs;
COMMIT;
