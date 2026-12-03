-- ROLLBACK EVIDENCE for migration 0132 (integration_connection_events). NOT EXECUTED against any shared database. Run only on Owner instruction, in a transaction, after a
-- restore point. 0132 is purely additive (one table, one guard function, two triggers). It refuses to run once any row exists, because dropping the table deletes the
-- recorded connection history. Afterwards delete the newest drizzle ledger row (0132).
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM integration_connection_events) THEN
    RAISE EXCEPTION '0132 rollback refused: integration_connection_events rows exist and would be deleted';
  END IF;
END
$$;
DROP TRIGGER integration_connection_events_no_truncate ON integration_connection_events;
DROP TRIGGER integration_connection_events_guard_trg ON integration_connection_events;
DROP FUNCTION integration_connection_events_guard();
DROP TABLE integration_connection_events;
COMMIT;
