-- ROLLBACK EVIDENCE for migration 0128 (kiosk_terminals, kiosk_checkins). NOT EXECUTED against any shared database. Run only on Owner instruction, in a transaction, after a
-- restore point. 0128 is purely additive (two tables, four guard functions, six triggers). It refuses to run once any row exists, because dropping the tables deletes the
-- terminal registry and the visit record. Afterwards delete the newest drizzle ledger row (0128).
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM kiosk_terminals) OR EXISTS (SELECT 1 FROM kiosk_checkins) THEN
    RAISE EXCEPTION '0128 rollback refused: kiosk rows exist and would be deleted';
  END IF;
END
$$;
DROP TRIGGER kiosk_checkins_tenant_check_trg ON kiosk_checkins;
DROP TRIGGER kiosk_checkins_no_truncate ON kiosk_checkins;
DROP TRIGGER kiosk_checkins_guard_trg ON kiosk_checkins;
DROP TRIGGER kiosk_terminals_tenant_check_trg ON kiosk_terminals;
DROP TRIGGER kiosk_terminals_no_truncate ON kiosk_terminals;
DROP TRIGGER kiosk_terminals_guard_trg ON kiosk_terminals;
DROP FUNCTION kiosk_checkins_tenant_check();
DROP FUNCTION kiosk_checkins_guard();
DROP FUNCTION kiosk_terminals_tenant_check();
DROP FUNCTION kiosk_terminals_guard();
DROP TABLE kiosk_checkins;
DROP TABLE kiosk_terminals;
COMMIT;
