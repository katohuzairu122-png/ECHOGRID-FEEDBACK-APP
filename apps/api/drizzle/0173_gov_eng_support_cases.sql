-- GOV-ENG-08B: durable support storage, default inaccessible until policy and grant approval.
CREATE TABLE gov_eng_support_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_kind text NOT NULL CONSTRAINT gov_eng_support_cases_source_kind_check CHECK (source_kind IN ('customer','business')),
  actor_id uuid NOT NULL,
  request_id uuid NOT NULL,
  business_id uuid REFERENCES businesses(id) ON DELETE RESTRICT,
  category text NOT NULL CONSTRAINT gov_eng_support_cases_category_check CHECK (category IN ('technical_issue','loyalty_issue','business_conduct','account_help','other')),
  trace_id uuid,
  status text NOT NULL DEFAULT 'open' CONSTRAINT gov_eng_support_cases_status_check CHECK (status IN ('open','triaged','escalated','resolved')),
  revision integer NOT NULL DEFAULT 0 CONSTRAINT gov_eng_support_cases_revision_check CHECK (revision BETWEEN 0 AND 3),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_kind,actor_id,request_id),
  CONSTRAINT gov_eng_support_cases_business_scope_check CHECK (source_kind <> 'business' OR business_id IS NOT NULL),
  CONSTRAINT gov_eng_support_cases_conduct_scope_check CHECK (category <> 'business_conduct' OR (source_kind='customer' AND business_id IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX gov_eng_support_queue_idx ON gov_eng_support_cases(status,created_at,id);
--> statement-breakpoint
CREATE FUNCTION gov_eng_support_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'support deletion requires approved policy'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'open' OR NEW.revision<>0 THEN RAISE EXCEPTION 'invalid initial status'; END IF;
 ELSE
  IF ROW(NEW.id,NEW.source_kind,NEW.actor_id,NEW.request_id,NEW.business_id,NEW.category,NEW.trace_id,NEW.created_at)
     IS DISTINCT FROM ROW(OLD.id,OLD.source_kind,OLD.actor_id,OLD.request_id,OLD.business_id,OLD.category,OLD.trace_id,OLD.created_at)
     OR NEW.revision<>OLD.revision+1
     OR NOT ((OLD.status='open' AND NEW.status='triaged') OR (OLD.status='triaged' AND NEW.status IN ('escalated','resolved')) OR (OLD.status='escalated' AND NEW.status='resolved'))
  THEN RAISE EXCEPTION 'invalid support transition'; END IF;
 END IF;
 RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER gov_eng_support_guard_trg BEFORE INSERT OR UPDATE OR DELETE ON gov_eng_support_cases FOR EACH ROW EXECUTE FUNCTION gov_eng_support_guard();
--> statement-breakpoint
CREATE TRIGGER gov_eng_support_no_truncate BEFORE TRUNCATE ON gov_eng_support_cases FOR EACH STATEMENT EXECUTE FUNCTION network_truncate_denied();

-- Append-only lifecycle evidence; written in the same transaction as the case.
CREATE TABLE gov_eng_support_case_events (
  case_id uuid NOT NULL REFERENCES gov_eng_support_cases(id) ON DELETE RESTRICT,
  revision integer NOT NULL CONSTRAINT gov_eng_support_case_events_revision_check CHECK (revision BETWEEN 0 AND 3),
  from_status text,
  to_status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (case_id,revision),
  CONSTRAINT gov_eng_support_case_events_transition_check CHECK ((revision=0 AND from_status IS NULL AND to_status='open') OR
    (revision>0 AND from_status IS NOT NULL AND ((from_status='open' AND to_status='triaged') OR
     (from_status='triaged' AND to_status IN ('escalated','resolved')) OR
     (from_status='escalated' AND to_status='resolved'))))
);
--> statement-breakpoint
CREATE FUNCTION gov_eng_support_event_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'support event history is append only'; END IF;
 IF NOT EXISTS (SELECT 1 FROM gov_eng_support_cases c WHERE c.id=NEW.case_id AND c.revision=NEW.revision AND c.status=NEW.to_status)
 THEN RAISE EXCEPTION 'event does not match current case'; END IF;
 IF NEW.revision>0 AND NOT EXISTS (SELECT 1 FROM gov_eng_support_case_events e
   WHERE e.case_id=NEW.case_id AND e.revision=NEW.revision-1 AND e.to_status=NEW.from_status)
 THEN RAISE EXCEPTION 'event chain mismatch'; END IF;
 RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER gov_eng_support_event_guard_trg BEFORE INSERT OR UPDATE OR DELETE ON gov_eng_support_case_events FOR EACH ROW EXECUTE FUNCTION gov_eng_support_event_guard();
--> statement-breakpoint
CREATE TRIGGER gov_eng_support_event_no_truncate BEFORE TRUNCATE ON gov_eng_support_case_events FOR EACH STATEMENT EXECUTE FUNCTION network_truncate_denied();
--> statement-breakpoint
ALTER TABLE gov_eng_support_case_events ENABLE ALWAYS TRIGGER gov_eng_support_event_guard_trg;
--> statement-breakpoint
ALTER TABLE gov_eng_support_case_events ENABLE ALWAYS TRIGGER gov_eng_support_event_no_truncate;

ALTER TABLE gov_eng_support_cases ENABLE ALWAYS TRIGGER gov_eng_support_guard_trg;
--> statement-breakpoint
ALTER TABLE gov_eng_support_cases ENABLE ALWAYS TRIGGER gov_eng_support_no_truncate;
--> statement-breakpoint
REVOKE ALL ON gov_eng_support_cases, gov_eng_support_case_events FROM PUBLIC;
