-- ROLLBACK EVIDENCE for migration 0122 (identity_links). NOT EXECUTED against any shared database. Run only on Owner instruction, in a transaction, after a restore point.
-- 0122 is purely additive (one new table, one guard function and trigger). It refuses to run once any link exists, because dropping the table deletes the
-- only record of which customer and business accounts a person verified as theirs (people would have to link again). Afterwards delete the newest drizzle ledger row (0122).
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM identity_links) THEN
    RAISE EXCEPTION '0122 rollback refused: identity links exist and would be deleted';
  END IF;
END
$$;
DROP TRIGGER identity_links_guard_trg ON identity_links;
DROP FUNCTION identity_links_guard();
DROP TABLE identity_links;
COMMIT;
