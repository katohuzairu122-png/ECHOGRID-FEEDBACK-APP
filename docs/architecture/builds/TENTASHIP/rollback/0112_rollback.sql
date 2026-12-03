-- ROLLBACK EVIDENCE for migration 0112 (nebulous_lorna_dane). NOT EXECUTED against any shared database. Run only on Owner instruction, in a transaction, after a restore point.
-- Classification: ADDITIVE + REPLACED FUNCTION; data-bearing (refuse if rows exist). Participation guard function is restored to its 0081 definition (forward-recovery of prior logic).
-- Participation event table, withdrawal columns and widened status CHECK. Refuses once any participation event or withdrawn participation exists.
-- Roll back strictly in descending order (0121 first). Afterwards delete the newest drizzle ledger row (0112).
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM b2b_participation_events) THEN
    RAISE EXCEPTION '0112 rollback refused: participation events exist and would be deleted';
  END IF;
  IF EXISTS (SELECT 1 FROM b2b_participations WHERE status = 'withdrawn' OR withdrawn_at IS NOT NULL OR withdrawn_by_user_id IS NOT NULL) THEN
    RAISE EXCEPTION '0112 rollback refused: withdrawn participations exist (withdrawn status is not representable before 0112)';
  END IF;
END
$$;
CREATE OR REPLACE FUNCTION b2b_participation_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE terms_row b2b_terms_versions%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'B2B_PARTICIPATION_DELETE_DENIED' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT * INTO terms_row FROM b2b_terms_versions WHERE id = NEW.terms_version_id;
    IF NOT FOUND OR terms_row.state <> 'active' OR terms_row.terms_digest <> NEW.terms_digest THEN
      RAISE EXCEPTION 'B2B_PARTICIPATION_REQUIRES_ACTIVE_TERMS' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF NEW.status <> 'active' THEN
      RAISE EXCEPTION 'B2B_PARTICIPATION_MUST_START_ACTIVE' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF NEW.accepted_by_user_id = NEW.enrolled_by_user_id THEN
      RAISE EXCEPTION 'B2B_PARTICIPATION_SEPARATE_ACCEPTOR_REQUIRED' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.business_id IS DISTINCT FROM OLD.business_id
     OR NEW.terms_version_id IS DISTINCT FROM OLD.terms_version_id OR NEW.terms_digest IS DISTINCT FROM OLD.terms_digest
     OR NEW.accepted_by_user_id IS DISTINCT FROM OLD.accepted_by_user_id OR NEW.accepted_at IS DISTINCT FROM OLD.accepted_at
     OR NEW.enrolled_by_user_id IS DISTINCT FROM OLD.enrolled_by_user_id OR NEW.enrolled_at IS DISTINCT FROM OLD.enrolled_at
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'B2B_PARTICIPATION_IMMUTABLE' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
       (OLD.status = 'active' AND NEW.status = 'suspended') OR (OLD.status = 'suspended' AND NEW.status = 'active')) THEN
    RAISE EXCEPTION 'B2B_PARTICIPATION_TRANSITION_DENIED (% -> %)', OLD.status, NEW.status USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END
$fn$;
DROP TABLE b2b_participation_events;
ALTER TABLE b2b_participations DROP CONSTRAINT b2b_participations_withdrawal_check;
ALTER TABLE b2b_participations DROP CONSTRAINT b2b_participations_status_check;
ALTER TABLE b2b_participations DROP CONSTRAINT b2b_participations_withdrawn_by_user_id_users_id_fk;
ALTER TABLE b2b_participations DROP COLUMN withdrawn_by_user_id;
ALTER TABLE b2b_participations DROP COLUMN withdrawn_at;
ALTER TABLE b2b_participations ADD CONSTRAINT b2b_participations_status_check CHECK ("b2b_participations"."status" IN ('active','suspended'));
COMMIT;
