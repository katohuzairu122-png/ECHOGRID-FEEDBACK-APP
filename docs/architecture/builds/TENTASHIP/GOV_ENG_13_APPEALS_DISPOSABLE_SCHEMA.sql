-- Disposable development fixture only. Apply AFTER 0173 on an isolated scratch DB. Not journaled; no shared migration approved.
CREATE TABLE gov_eng_support_appeals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 case_id uuid NOT NULL UNIQUE REFERENCES gov_eng_support_cases(id) ON DELETE RESTRICT,
 reason text NOT NULL CHECK(reason IN ('decision_error','missing_evidence','conflict_of_interest')),
 status text NOT NULL DEFAULT 'submitted' CHECK(status IN ('submitted','upheld','review_required')),
 revision integer NOT NULL DEFAULT 0 CHECK(revision IN (0,1)),
 reviewed_by uuid REFERENCES users(id) ON DELETE RESTRICT,
 reviewed_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK((status='submitted' AND revision=0 AND reviewed_by IS NULL AND reviewed_at IS NULL) OR
 (status<>'submitted' AND revision=1 AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
);
CREATE FUNCTION gov_eng_appeal_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'appeal deletion requires approved policy'; END IF;
 IF NOT EXISTS(SELECT 1 FROM gov_eng_support_cases c WHERE c.id=NEW.case_id AND c.source_kind IN ('customer','business') AND c.status='resolved') THEN RAISE EXCEPTION 'appeal requires resolved support case'; END IF;
 IF TG_OP='INSERT' THEN
   IF NEW.status<>'submitted' OR NEW.revision<>0 THEN RAISE EXCEPTION 'invalid appeal state'; END IF;
 ELSE
   IF OLD.status<>'submitted' OR NEW.status NOT IN ('upheld','review_required') OR
      ROW(NEW.id,NEW.case_id,NEW.reason,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.case_id,OLD.reason,OLD.created_at)
      OR EXISTS(SELECT 1 FROM gov_eng_support_cases c WHERE c.id=NEW.case_id AND c.actor_id=NEW.reviewed_by)
      OR EXISTS(SELECT 1 FROM gov_eng_support_audit WHERE entity_type='support_case' AND entity_id=NEW.case_id AND action='support.case_transitioned' AND (actor_user_id IS NULL OR actor_user_id=NEW.reviewed_by))
      OR (SELECT count(*) FROM gov_eng_support_audit WHERE entity_type='support_case' AND entity_id=NEW.case_id AND action='support.case_transitioned')<>(SELECT revision FROM gov_eng_support_cases WHERE id=NEW.case_id)
      OR EXISTS(SELECT 1 FROM user_business_roles g JOIN gov_eng_support_cases c ON c.business_id=g.business_id WHERE c.id=NEW.case_id AND g.user_id=NEW.reviewed_by AND g.deleted_at IS NULL)
   THEN RAISE EXCEPTION 'independent appeal transition required'; END IF;
 END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER gov_eng_appeal_guard_trg BEFORE INSERT OR UPDATE OR DELETE ON gov_eng_support_appeals FOR EACH ROW EXECUTE FUNCTION gov_eng_appeal_guard();
ALTER TABLE gov_eng_support_appeals ENABLE ALWAYS TRIGGER gov_eng_appeal_guard_trg;
CREATE TRIGGER gov_eng_appeal_no_truncate BEFORE TRUNCATE ON gov_eng_support_appeals FOR EACH STATEMENT EXECUTE FUNCTION network_truncate_denied();
ALTER TABLE gov_eng_support_appeals ENABLE ALWAYS TRIGGER gov_eng_appeal_no_truncate;
REVOKE ALL ON gov_eng_support_appeals FROM PUBLIC;
