-- ROLLBACK EVIDENCE for migration 0116 (b2b_research_invitation_preference). NOT EXECUTED against any shared database. Run only on Owner instruction, in a transaction, after a restore point.
-- Classification: ADDITIVE; data-bearing (refuse if rows exist).
-- Two tables (consent events, participation preference). Refuse once any row exists.
-- Roll back strictly in descending order (0121 first). Afterwards delete the newest drizzle ledger row (0116).
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM b2b_research_consent_events) THEN
    RAISE EXCEPTION '0116 rollback refused: research consent events exist and would be deleted';
  END IF;
  IF EXISTS (SELECT 1 FROM b2b_research_participations) THEN
    RAISE EXCEPTION '0116 rollback refused: research participation preferences exist and would be deleted';
  END IF;
END
$$;
DROP TABLE b2b_research_consent_events;
DROP TABLE b2b_research_participations;
COMMIT;
