-- GOV-OPS-01: durable, dormant appeals and confidential complaints. No runtime grants or activation.
CREATE TABLE gov_eng_support_appeals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL CONSTRAINT gov_eng_support_appeals_case_id_gov_eng_support_cases_id_fk REFERENCES gov_eng_support_cases(id) ON DELETE RESTRICT,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'submitted',
  revision integer NOT NULL DEFAULT 0,
  reviewed_by uuid CONSTRAINT gov_eng_support_appeals_reviewed_by_users_id_fk REFERENCES users(id) ON DELETE RESTRICT,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT gov_eng_support_appeals_case_id_key UNIQUE (case_id),
  CONSTRAINT gov_eng_support_appeals_reason_check CHECK (reason IN ('decision_error','missing_evidence','conflict_of_interest')),
  CONSTRAINT gov_eng_support_appeals_status_check CHECK (status IN ('submitted','upheld','review_required')),
  CONSTRAINT gov_eng_support_appeals_revision_check CHECK (revision IN (0,1)),
  CONSTRAINT gov_eng_support_appeals_shape_check CHECK ((status='submitted' AND revision=0 AND reviewed_by IS NULL AND reviewed_at IS NULL) OR (status<>'submitted' AND revision=1 AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE gov_eng_complaints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_kind text NOT NULL,
  reporter_id uuid NOT NULL,
  request_id uuid NOT NULL,
  target_user_id uuid NOT NULL CONSTRAINT gov_eng_complaints_target_user_id_users_id_fk REFERENCES users(id) ON DELETE RESTRICT,
  target_kind text NOT NULL,
  reason text NOT NULL,
  evidence_ref uuid,
  status text NOT NULL DEFAULT 'open',
  assigned_to uuid CONSTRAINT gov_eng_complaints_assigned_to_users_id_fk REFERENCES users(id) ON DELETE RESTRICT,
  revision integer NOT NULL DEFAULT 0,
  outcome text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT gov_eng_complaints_reporter_kind_reporter_id_request_id_key UNIQUE (reporter_kind,reporter_id,request_id),
  CONSTRAINT gov_eng_complaints_reporter_kind_check CHECK (reporter_kind IN ('customer','staff')),
  CONSTRAINT gov_eng_complaints_target_kind_check CHECK (target_kind IN ('platform_admin','engineering')),
  CONSTRAINT gov_eng_complaints_reason_check CHECK (reason IN ('abuse_of_authority','conflict_of_interest','security_concern','other')),
  CONSTRAINT gov_eng_complaints_status_check CHECK (status IN ('open','assigned','investigating','resolved')),
  CONSTRAINT gov_eng_complaints_revision_check CHECK (revision BETWEEN 0 AND 100),
  CONSTRAINT gov_eng_complaints_conflict_check CHECK ((reporter_kind<>'staff' OR reporter_id<>target_user_id) AND (assigned_to IS NULL OR (assigned_to<>target_user_id AND assigned_to<>reporter_id))),
  CONSTRAINT gov_eng_complaints_shape_check CHECK ((status='open' AND revision=0 AND assigned_to IS NULL AND outcome IS NULL) OR (status IN ('assigned','investigating') AND revision>0 AND assigned_to IS NOT NULL AND outcome IS NULL) OR (status='resolved' AND revision>0 AND assigned_to IS NOT NULL AND outcome IS NOT NULL AND outcome IN ('substantiated','not_substantiated','further_review')))
);
--> statement-breakpoint
CREATE TABLE gov_eng_complaint_events (
  complaint_id uuid NOT NULL CONSTRAINT gov_eng_complaint_events_complaint_id_gov_eng_complaints_id_fk REFERENCES gov_eng_complaints(id) ON DELETE RESTRICT,
  revision integer NOT NULL,
  actor_id uuid NOT NULL,
  action text NOT NULL,
  status text NOT NULL,
  assigned_to uuid,
  outcome text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT gov_eng_complaint_events_pkey PRIMARY KEY (complaint_id,revision),
  CONSTRAINT gov_eng_complaint_events_revision_check CHECK (revision BETWEEN 0 AND 100),
  CONSTRAINT gov_eng_complaint_events_action_check CHECK (action IN ('submitted','assigned','reassigned','investigating','resolved')),
  CONSTRAINT gov_eng_complaint_events_status_check CHECK (status IN ('open','assigned','investigating','resolved'))
);
--> statement-breakpoint
-- Deliberately not an ORM table: this updatable view is a scoped database privilege boundary.
CREATE VIEW gov_eng_support_audit AS SELECT actor_user_id,action,entity_type,entity_id,metadata FROM audit_log WHERE (entity_type='support_case' AND action IN ('support.case_transitioned','support.queue_viewed','support.appeal_decided')) OR (entity_type='support_appeal' AND action='support.appeal_queue_viewed') WITH LOCAL CHECK OPTION;
REVOKE ALL ON gov_eng_support_audit FROM PUBLIC;
--> statement-breakpoint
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

--> statement-breakpoint
CREATE FUNCTION gov_eng_complaint_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'complaint retention requires approved policy'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'open' OR NEW.revision<>0 THEN RAISE EXCEPTION 'invalid complaint submission'; END IF;
 ELSE
  IF ROW(NEW.id,NEW.reporter_kind,NEW.reporter_id,NEW.request_id,NEW.target_user_id,NEW.target_kind,NEW.reason,NEW.evidence_ref,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.reporter_kind,OLD.reporter_id,OLD.request_id,OLD.target_user_id,OLD.target_kind,OLD.reason,OLD.evidence_ref,OLD.created_at)
  OR NEW.revision<>OLD.revision+1 OR NOT (
   (OLD.status='open' AND NEW.status='assigned') OR
   (OLD.status IN ('assigned','investigating') AND NEW.status='assigned' AND NEW.assigned_to IS DISTINCT FROM OLD.assigned_to) OR
   (OLD.status='assigned' AND NEW.status='investigating' AND NEW.assigned_to=OLD.assigned_to) OR
   (OLD.status='investigating' AND NEW.status='resolved' AND NEW.assigned_to=OLD.assigned_to))
  THEN RAISE EXCEPTION 'invalid complaint transition'; END IF;
 END IF;
 RETURN NEW;
END; $$;
--> statement-breakpoint
CREATE TRIGGER gov_eng_complaint_guard_trg BEFORE INSERT OR UPDATE OR DELETE ON gov_eng_complaints FOR EACH ROW EXECUTE FUNCTION gov_eng_complaint_guard();
--> statement-breakpoint
CREATE FUNCTION gov_eng_complaint_event_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'complaint history append only'; END IF;
 IF NOT EXISTS(SELECT 1 FROM gov_eng_complaints c WHERE c.id=NEW.complaint_id AND c.revision=NEW.revision AND c.status=NEW.status AND c.assigned_to IS NOT DISTINCT FROM NEW.assigned_to AND c.outcome IS NOT DISTINCT FROM NEW.outcome
 AND ((NEW.revision=0 AND NEW.action='submitted' AND NEW.actor_id=c.reporter_id) OR (NEW.revision>0 AND NEW.actor_id<>c.target_user_id AND NEW.actor_id<>c.reporter_id AND ((NEW.action IN ('assigned','reassigned') AND NEW.status='assigned' AND NEW.actor_id<>c.assigned_to) OR (NEW.action='investigating' AND NEW.status='investigating' AND NEW.actor_id=c.assigned_to) OR (NEW.action='resolved' AND NEW.status='resolved' AND NEW.actor_id=c.assigned_to))))) THEN RAISE EXCEPTION 'invalid complaint event'; END IF;
 IF NEW.revision>0 AND NOT EXISTS(SELECT 1 FROM gov_eng_complaint_events e WHERE e.complaint_id=NEW.complaint_id AND e.revision=NEW.revision-1) THEN RAISE EXCEPTION 'missing complaint history'; END IF;
 RETURN NEW;
END; $$;
--> statement-breakpoint
CREATE TRIGGER gov_eng_complaint_event_guard_trg BEFORE INSERT OR UPDATE OR DELETE ON gov_eng_complaint_events FOR EACH ROW EXECUTE FUNCTION gov_eng_complaint_event_guard();
--> statement-breakpoint
CREATE FUNCTION gov_eng_complaint_event_required() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM gov_eng_complaint_events e WHERE e.complaint_id=NEW.id AND e.revision=NEW.revision AND e.status=NEW.status AND e.assigned_to IS NOT DISTINCT FROM NEW.assigned_to AND e.outcome IS NOT DISTINCT FROM NEW.outcome) THEN RAISE EXCEPTION 'complaint event required'; END IF;
 RETURN NULL;
END; $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER gov_eng_complaint_event_required_trg AFTER INSERT OR UPDATE ON gov_eng_complaints DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gov_eng_complaint_event_required();
--> statement-breakpoint
CREATE TRIGGER gov_eng_complaint_no_truncate BEFORE TRUNCATE ON gov_eng_complaints FOR EACH STATEMENT EXECUTE FUNCTION network_truncate_denied();
--> statement-breakpoint
CREATE TRIGGER gov_eng_complaint_event_no_truncate BEFORE TRUNCATE ON gov_eng_complaint_events FOR EACH STATEMENT EXECUTE FUNCTION network_truncate_denied();
--> statement-breakpoint
ALTER TABLE gov_eng_complaints ENABLE ALWAYS TRIGGER gov_eng_complaint_guard_trg;
ALTER TABLE gov_eng_complaints ENABLE ALWAYS TRIGGER gov_eng_complaint_event_required_trg;
ALTER TABLE gov_eng_complaints ENABLE ALWAYS TRIGGER gov_eng_complaint_no_truncate;
ALTER TABLE gov_eng_complaint_events ENABLE ALWAYS TRIGGER gov_eng_complaint_event_guard_trg;
ALTER TABLE gov_eng_complaint_events ENABLE ALWAYS TRIGGER gov_eng_complaint_event_no_truncate;
REVOKE ALL ON gov_eng_complaints,gov_eng_complaint_events,gov_eng_support_appeals FROM PUBLIC;
