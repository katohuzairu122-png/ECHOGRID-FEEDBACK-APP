-- ROLLBACK EVIDENCE for migration 0121 (unusual_the_phantom). NOT EXECUTED against any shared database. Run only on Owner instruction, in a transaction, after a restore point.
-- Classification: ADDITIVE; data-bearing (refuse if rows exist).
-- One table (email_verification_tokens). Rows are the only record of pending/consumed email verifications; refuse once any exist.
-- Roll back strictly in descending order (0121 first). Afterwards delete the newest drizzle ledger row (0121).
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM email_verification_tokens) THEN
    RAISE EXCEPTION '0121 rollback refused: email verification tokens exist and would be deleted';
  END IF;
END
$$;
DROP TABLE email_verification_tokens;
COMMIT;
