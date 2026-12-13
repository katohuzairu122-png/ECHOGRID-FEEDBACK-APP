-- GOV-ENG-08 disposable development fixture ONLY. NOT a Drizzle migration.
-- Do not apply to staging or production. Real migration, retention, erasure and
-- runtime grants require separate review. No free text, attachments or sanctions.
CREATE TABLE gov_eng_support_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_kind text NOT NULL CHECK (source_kind IN ('customer','business')),
  actor_id uuid NOT NULL,
  request_id uuid NOT NULL,
  business_id uuid REFERENCES businesses(id) ON DELETE RESTRICT,
  category text NOT NULL CHECK (category IN ('technical_issue','loyalty_issue','business_conduct','account_help','other')),
  trace_id uuid,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','triaged','escalated','resolved')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_kind,actor_id,request_id),
  CHECK (source_kind <> 'business' OR business_id IS NOT NULL),
  CHECK (category <> 'business_conduct' OR (source_kind='customer' AND business_id IS NOT NULL))
);
CREATE INDEX gov_eng_support_queue_idx ON gov_eng_support_cases(status,created_at,id);
CREATE FUNCTION gov_eng_support_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'support deletion requires approved policy'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'open' THEN RAISE EXCEPTION 'invalid initial status'; END IF;
 ELSE
  IF ROW(NEW.id,NEW.source_kind,NEW.actor_id,NEW.request_id,NEW.business_id,NEW.category,NEW.trace_id,NEW.created_at)
     IS DISTINCT FROM ROW(OLD.id,OLD.source_kind,OLD.actor_id,OLD.request_id,OLD.business_id,OLD.category,OLD.trace_id,OLD.created_at)
     OR NOT ((OLD.status='open' AND NEW.status='triaged') OR (OLD.status='triaged' AND NEW.status IN ('escalated','resolved')) OR (OLD.status='escalated' AND NEW.status='resolved'))
  THEN RAISE EXCEPTION 'invalid support transition'; END IF;
 END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER gov_eng_support_guard_trg BEFORE INSERT OR UPDATE OR DELETE ON gov_eng_support_cases FOR EACH ROW EXECUTE FUNCTION gov_eng_support_guard();
CREATE TRIGGER gov_eng_support_no_truncate BEFORE TRUNCATE ON gov_eng_support_cases FOR EACH STATEMENT EXECUTE FUNCTION network_truncate_denied();
