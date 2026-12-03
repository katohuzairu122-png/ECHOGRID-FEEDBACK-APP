-- ROLLBACK EVIDENCE for migration 0115 (nosy_talos). NOT EXECUTED against any shared database. Run only on Owner instruction, in a transaction, after a restore point.
-- Classification: CONSTRAINT SWAP; fully reversible, no data loss.
-- Replaces the single-column moderation FK with a composite tenant FK. Restores the 0114 single-column FK and drops the supporting unique index.
-- Roll back strictly in descending order (0121 first). Afterwards delete the newest drizzle ledger row (0115).
BEGIN;
ALTER TABLE b2b_moderation_actions DROP CONSTRAINT b2b_moderation_actions_partnership_business_fk;
ALTER TABLE b2b_moderation_actions ADD CONSTRAINT b2b_moderation_actions_partnership_id_b2b_partnerships_id_fk FOREIGN KEY ("partnership_id") REFERENCES "public"."b2b_partnerships"("id") ON DELETE restrict ON UPDATE no action;
DROP INDEX b2b_partnerships_id_business_a_uq;
COMMIT;
