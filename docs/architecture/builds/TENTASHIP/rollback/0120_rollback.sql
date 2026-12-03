-- ROLLBACK EVIDENCE for migration 0120 (b2b_research_single_report_per_survey_version). NOT EXECUTED against any shared database. Run only on Owner instruction, in a transaction, after a restore point.
-- Classification: ADDITIVE; fully reversible, no data loss.
-- Only adds a partial unique index. Dropping it relaxes a constraint and deletes nothing.
-- Roll back strictly in descending order (0121 first). Afterwards delete the newest drizzle ledger row (0120).
BEGIN;
DROP INDEX b2b_research_requests_version_report_uq;
COMMIT;
