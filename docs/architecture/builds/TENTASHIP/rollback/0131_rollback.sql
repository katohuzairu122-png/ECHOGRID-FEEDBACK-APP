-- ROLLBACK EVIDENCE for migration 0131 (promotions, promotion_award_records). NOT EXECUTED against any shared database. Run only on Owner instruction, in a transaction,
-- after a restore point. 0131 is purely additive. It refuses to run once any row exists, because dropping the tables deletes promotion definitions and award
-- attribution. Afterwards delete the newest drizzle ledger row (0131).
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM promotion_award_records) OR EXISTS (SELECT 1 FROM promotions) THEN
    RAISE EXCEPTION '0131 rollback refused: promotion rows exist and would be deleted';
  END IF;
END
$$;
DROP TRIGGER promotion_award_records_tenant_check_trg ON promotion_award_records;
DROP TRIGGER promotion_award_records_no_truncate ON promotion_award_records;
DROP TRIGGER promotion_award_records_guard_trg ON promotion_award_records;
DROP TRIGGER promotions_no_truncate ON promotions;
DROP TRIGGER promotions_guard_trg ON promotions;
DROP FUNCTION promotion_award_records_tenant_check();
DROP FUNCTION promotion_award_records_guard();
DROP FUNCTION promotions_guard();
DROP TABLE promotion_award_records;
DROP TABLE promotions;
COMMIT;
