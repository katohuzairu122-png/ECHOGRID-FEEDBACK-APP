-- ROLLBACK EVIDENCE for migration 0130 (automation_ingest_checkpoints). NOT EXECUTED against any shared database. Run only on Owner instruction, in a transaction, after a
-- restore point. 0130 is purely additive (one table, one guard function, two triggers). Dropping it only discards ingest cursors: the next sweep would re-read recent
-- purchases, which is safe because event source ids are deterministic. Afterwards delete the newest drizzle ledger row (0130).
BEGIN;
DROP TRIGGER automation_ingest_checkpoints_no_truncate ON automation_ingest_checkpoints;
DROP TRIGGER automation_ingest_checkpoints_guard_trg ON automation_ingest_checkpoints;
DROP FUNCTION automation_ingest_checkpoints_guard();
DROP TABLE automation_ingest_checkpoints;
COMMIT;
