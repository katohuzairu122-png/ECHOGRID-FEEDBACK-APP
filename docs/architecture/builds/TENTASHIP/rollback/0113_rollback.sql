-- ROLLBACK EVIDENCE for migration 0113 (b2b_participation_tenant_composite_fk). NOT EXECUTED against any shared database. Run only on Owner instruction, in a transaction, after a restore point.
-- Classification: CONSTRAINT SWAP; fully reversible, no data loss.
-- Restores the single-column participation FK from 0112 and drops the supporting composite unique index.
-- Roll back strictly in descending order (0121 first). Afterwards delete the newest drizzle ledger row (0113).
BEGIN;
ALTER TABLE b2b_participation_events DROP CONSTRAINT b2b_participation_events_participation_business_fk;
ALTER TABLE b2b_participation_events ADD CONSTRAINT b2b_participation_events_participation_id_b2b_participations_id_fk FOREIGN KEY ("participation_id") REFERENCES "public"."b2b_participations"("id") ON DELETE restrict ON UPDATE no action;
DROP INDEX b2b_participations_id_business_key;
COMMIT;
