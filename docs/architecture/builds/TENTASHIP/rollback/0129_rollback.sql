-- ROLLBACK EVIDENCE for migration 0129 (integration_connections). NOT EXECUTED against any shared database. Run only on Owner instruction, in a transaction, after a
-- restore point. 0129 is purely additive (one table, one guard function, two triggers). It refuses to run once any row exists, because dropping the table deletes the
-- recorded connection states. Afterwards delete the newest drizzle ledger row (0129).
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM integration_connections) THEN
    RAISE EXCEPTION '0129 rollback refused: integration_connections rows exist and would be deleted';
  END IF;
END
$$;
DROP TRIGGER integration_connections_no_truncate ON integration_connections;
DROP TRIGGER integration_connections_guard_trg ON integration_connections;
DROP FUNCTION integration_connections_guard();
DROP TABLE integration_connections;
COMMIT;
