-- ROLLBACK EVIDENCE for migration 0119 (b2b_research_requests_responses). NOT EXECUTED against any shared database. Run only on Owner instruction, in a transaction, after a restore point.
-- Classification: ADDITIVE; data-bearing (refuse if rows exist).
-- Three tables (requests, responses, request_events) and their append-only guard functions. Evidence tables are append-only by design; refuse once any row exists.
-- Roll back strictly in descending order (0121 first). Afterwards delete the newest drizzle ledger row (0119).
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM b2b_research_requests) THEN
    RAISE EXCEPTION '0119 rollback refused: research requests exist and would be deleted';
  END IF;
  IF EXISTS (SELECT 1 FROM b2b_research_responses) THEN
    RAISE EXCEPTION '0119 rollback refused: research responses exist and would be deleted';
  END IF;
  IF EXISTS (SELECT 1 FROM b2b_research_request_events) THEN
    RAISE EXCEPTION '0119 rollback refused: research request events exist and would be deleted';
  END IF;
END
$$;
DROP TABLE b2b_research_responses;
DROP TABLE b2b_research_request_events;
DROP TABLE b2b_research_requests;
DROP FUNCTION b2b_research_response_guard();
DROP FUNCTION b2b_research_request_guard();
DROP FUNCTION b2b_research_append_only_guard();
COMMIT;
