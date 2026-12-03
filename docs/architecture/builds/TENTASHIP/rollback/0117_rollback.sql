-- ROLLBACK EVIDENCE for migration 0117 (b2b_partner_marketing_consent_foundation). NOT EXECUTED against any shared database. Run only on Owner instruction, in a transaction, after a restore point.
-- Classification: ADDITIVE; data-bearing (refuse if rows exist).
-- Two consent tables plus one unique index and an append-only function. Consent history is evidence; refuse once any row exists.
-- Roll back strictly in descending order (0121 first). Afterwards delete the newest drizzle ledger row (0117).
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM b2b_partner_marketing_consent_events) THEN
    RAISE EXCEPTION '0117 rollback refused: partner-marketing consent events exist and would be deleted';
  END IF;
  IF EXISTS (SELECT 1 FROM b2b_partner_marketing_preferences) THEN
    RAISE EXCEPTION '0117 rollback refused: partner-marketing preferences exist and would be deleted';
  END IF;
END
$$;
DROP TABLE b2b_partner_marketing_consent_events;
DROP TABLE b2b_partner_marketing_preferences;
DROP INDEX b2b_partnerships_id_business_b_uq;
DROP FUNCTION b2b_partner_marketing_consent_events_append_only();
COMMIT;
