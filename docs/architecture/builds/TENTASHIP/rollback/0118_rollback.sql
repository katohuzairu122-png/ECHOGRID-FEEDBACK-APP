-- ROLLBACK EVIDENCE for migration 0118 (b2b_terms_lifecycle_acceptance). NOT EXECUTED against any shared database. Run only on Owner instruction, in a transaction, after a restore point.
-- Classification: ADDITIVE + REPLACED FUNCTION; data-bearing (refuse if rows exist). Participation guard function is restored to its 0112 definition (forward-recovery of prior logic).
-- Three evidence tables, one nullable participation column, a widened event-type CHECK and a replaced participation guard. Refuses once any receipt, lifecycle event, document, linked participation or terms_reaccepted event exists.
-- Roll back strictly in descending order (0121 first). Afterwards delete the newest drizzle ledger row (0118).
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM b2b_terms_acceptance_receipts) THEN
    RAISE EXCEPTION '0118 rollback refused: terms acceptance receipts exist and would be deleted';
  END IF;
  IF EXISTS (SELECT 1 FROM b2b_terms_lifecycle_events) THEN
    RAISE EXCEPTION '0118 rollback refused: terms lifecycle events exist and would be deleted';
  END IF;
  IF EXISTS (SELECT 1 FROM b2b_terms_documents) THEN
    RAISE EXCEPTION '0118 rollback refused: terms documents exist and would be deleted';
  END IF;
  IF EXISTS (SELECT 1 FROM b2b_participations WHERE acceptance_receipt_id IS NOT NULL) THEN
    RAISE EXCEPTION '0118 rollback refused: participations reference acceptance receipts';
  END IF;
  IF EXISTS (SELECT 1 FROM b2b_participation_events WHERE event_type = 'terms_reaccepted') THEN
    RAISE EXCEPTION '0118 rollback refused: terms_reaccepted participation events exist';
  END IF;
END
$$;
CREATE OR REPLACE FUNCTION b2b_participation_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE terms_row b2b_terms_versions%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'B2B_PARTICIPATION_DELETE_DENIED' USING ERRCODE = 'integrity_constraint_violation'; END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT * INTO terms_row FROM b2b_terms_versions WHERE id = NEW.terms_version_id;
    IF NOT FOUND OR terms_row.state <> 'active' OR terms_row.terms_digest <> NEW.terms_digest THEN RAISE EXCEPTION 'B2B_PARTICIPATION_REQUIRES_ACTIVE_TERMS' USING ERRCODE = 'integrity_constraint_violation'; END IF;
    IF NEW.status <> 'active' THEN RAISE EXCEPTION 'B2B_PARTICIPATION_MUST_START_ACTIVE' USING ERRCODE = 'integrity_constraint_violation'; END IF;
    IF NEW.accepted_by_user_id = NEW.enrolled_by_user_id THEN RAISE EXCEPTION 'B2B_PARTICIPATION_SEPARATE_ACCEPTOR_REQUIRED' USING ERRCODE = 'integrity_constraint_violation'; END IF;
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.business_id IS DISTINCT FROM OLD.business_id
     OR NEW.terms_version_id IS DISTINCT FROM OLD.terms_version_id OR NEW.terms_digest IS DISTINCT FROM OLD.terms_digest
     OR NEW.accepted_by_user_id IS DISTINCT FROM OLD.accepted_by_user_id OR NEW.accepted_at IS DISTINCT FROM OLD.accepted_at
     OR NEW.enrolled_by_user_id IS DISTINCT FROM OLD.enrolled_by_user_id OR NEW.enrolled_at IS DISTINCT FROM OLD.enrolled_at
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'B2B_PARTICIPATION_IMMUTABLE' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF OLD.status = 'withdrawn' AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'B2B_PARTICIPATION_WITHDRAWN_TERMINAL' USING ERRCODE = 'integrity_constraint_violation'; END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
       (OLD.status = 'active' AND NEW.status IN ('suspended','withdrawn')) OR
       (OLD.status = 'suspended' AND NEW.status IN ('active','withdrawn'))) THEN
    RAISE EXCEPTION 'B2B_PARTICIPATION_TRANSITION_DENIED (% -> %)', OLD.status, NEW.status USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW.status IS DISTINCT FROM 'withdrawn' AND (NEW.withdrawn_at IS DISTINCT FROM OLD.withdrawn_at OR NEW.withdrawn_by_user_id IS DISTINCT FROM OLD.withdrawn_by_user_id) THEN
    RAISE EXCEPTION 'B2B_PARTICIPATION_WITHDRAWAL_EVIDENCE_IMMUTABLE' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END
$fn$;
ALTER TABLE b2b_participations DROP CONSTRAINT b2b_participations_acceptance_receipt_business_fk;
ALTER TABLE b2b_participations DROP COLUMN acceptance_receipt_id;
ALTER TABLE b2b_participation_events DROP CONSTRAINT b2b_participation_events_type_valid;
ALTER TABLE b2b_participation_events ADD CONSTRAINT b2b_participation_events_type_valid CHECK ("event_type" IN ('enrolled','suspended','reinstated','withdrawn'));
DROP TABLE b2b_terms_acceptance_receipts;
DROP TABLE b2b_terms_lifecycle_events;
DROP TABLE b2b_terms_documents;
DROP TRIGGER b2b_terms_version_identity_guard_trg ON b2b_terms_versions;
DROP INDEX b2b_terms_version_digest_uq;
DROP FUNCTION b2b_terms_acceptance_receipt_guard();
DROP FUNCTION b2b_terms_lifecycle_insert_guard();
DROP FUNCTION b2b_terms_lifecycle_events_append_only();
DROP FUNCTION b2b_terms_documents_append_only();
DROP FUNCTION b2b_terms_version_identity_guard();
COMMIT;
