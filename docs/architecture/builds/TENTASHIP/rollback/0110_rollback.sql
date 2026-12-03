-- ROLLBACK EVIDENCE for migration 0110 (optimal_rictor). NOT EXECUTED against any shared database. Run only on Owner instruction, in a transaction, after a restore point.
-- Classification: ADDITIVE; data-bearing (refuse if rows exist).
-- Four B2B partnership tables. Drop order follows foreign-key dependency. Refuse once any partnership or request evidence exists.
-- Roll back strictly in descending order (0121 first). Afterwards delete the newest drizzle ledger row (0110).
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM b2b_partnership_events) THEN
    RAISE EXCEPTION '0110 rollback refused: b2b_partnership_events rows exist and would be deleted';
  END IF;
  IF EXISTS (SELECT 1 FROM b2b_partnerships) THEN
    RAISE EXCEPTION '0110 rollback refused: b2b_partnerships rows exist and would be deleted';
  END IF;
  IF EXISTS (SELECT 1 FROM b2b_partnership_request_events) THEN
    RAISE EXCEPTION '0110 rollback refused: b2b_partnership_request_events rows exist and would be deleted';
  END IF;
  IF EXISTS (SELECT 1 FROM b2b_partnership_requests) THEN
    RAISE EXCEPTION '0110 rollback refused: b2b_partnership_requests rows exist and would be deleted';
  END IF;
END
$$;
DROP TABLE b2b_partnership_events;
DROP TABLE b2b_partnerships;
DROP TABLE b2b_partnership_request_events;
DROP TABLE b2b_partnership_requests;
COMMIT;
