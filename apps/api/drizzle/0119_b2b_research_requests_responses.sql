CREATE TABLE "b2b_research_request_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL,
	"actor_user_id" uuid NOT NULL,
	"event_type" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "b2b_research_request_events_type_check" CHECK ("b2b_research_request_events"."event_type" IN ('created','opened','closed','report_released'))
);
--> statement-breakpoint
CREATE TABLE "b2b_research_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"survey_version_id" uuid NOT NULL,
	"title" text NOT NULL,
	"invitation_consent_version" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"created_by_user_id" uuid NOT NULL,
	"opened_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"report_json" jsonb,
	"report_created_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "b2b_research_requests_status_check" CHECK ("b2b_research_requests"."status" IN ('draft','open','closed')),
	CONSTRAINT "b2b_research_requests_title_check" CHECK (char_length(btrim("b2b_research_requests"."title")) BETWEEN 1 AND 160),
	CONSTRAINT "b2b_research_requests_consent_version_check" CHECK ("b2b_research_requests"."invitation_consent_version" = 'b2b-research-invitations-v1'),
	CONSTRAINT "b2b_research_requests_opened_check" CHECK ("b2b_research_requests"."status" NOT IN ('open','closed') OR "b2b_research_requests"."opened_at" IS NOT NULL),
	CONSTRAINT "b2b_research_requests_closed_check" CHECK ("b2b_research_requests"."status" <> 'closed' OR "b2b_research_requests"."closed_at" IS NOT NULL),
	CONSTRAINT "b2b_research_requests_report_check" CHECK (("b2b_research_requests"."report_json" IS NULL) = ("b2b_research_requests"."report_created_at" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "b2b_research_responses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL,
	"business_id" uuid NOT NULL,
	"submitted_by_user_id" uuid NOT NULL,
	"consent_version" text NOT NULL,
	"answers" jsonb,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"withdrawn_at" timestamp with time zone,
	CONSTRAINT "b2b_research_responses_consent_check" CHECK ("b2b_research_responses"."consent_version" = 'b2b-research-response-v1'),
	CONSTRAINT "b2b_research_responses_withdrawal_check" CHECK (("b2b_research_responses"."withdrawn_at" IS NULL AND "b2b_research_responses"."answers" IS NOT NULL) OR ("b2b_research_responses"."withdrawn_at" IS NOT NULL AND "b2b_research_responses"."answers" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "b2b_research_request_events" ADD CONSTRAINT "b2b_research_request_events_request_id_b2b_research_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."b2b_research_requests"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_research_request_events" ADD CONSTRAINT "b2b_research_request_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_research_requests" ADD CONSTRAINT "b2b_research_requests_survey_version_id_survey_versions_id_fk" FOREIGN KEY ("survey_version_id") REFERENCES "public"."survey_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_research_requests" ADD CONSTRAINT "b2b_research_requests_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_research_responses" ADD CONSTRAINT "b2b_research_responses_request_id_b2b_research_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."b2b_research_requests"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_research_responses" ADD CONSTRAINT "b2b_research_responses_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_research_responses" ADD CONSTRAINT "b2b_research_responses_submitted_by_user_id_users_id_fk" FOREIGN KEY ("submitted_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "b2b_research_request_events_request_idx" ON "b2b_research_request_events" USING btree ("request_id","created_at","id");--> statement-breakpoint
CREATE INDEX "b2b_research_requests_status_idx" ON "b2b_research_requests" USING btree ("status","opened_at");--> statement-breakpoint
CREATE UNIQUE INDEX "b2b_research_responses_request_business_uq" ON "b2b_research_responses" USING btree ("request_id","business_id");--> statement-breakpoint
CREATE INDEX "b2b_research_responses_request_idx" ON "b2b_research_responses" USING btree ("request_id","withdrawn_at");--> statement-breakpoint
CREATE OR REPLACE FUNCTION b2b_research_append_only_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'B2B research lifecycle evidence is append-only' USING ERRCODE = 'integrity_constraint_violation'; END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION b2b_research_request_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE owner_type text; version_status text;
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'B2B research requests cannot be deleted' USING ERRCODE = 'integrity_constraint_violation'; END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT s.owner_type, sv.status INTO owner_type, version_status FROM survey_versions sv JOIN surveys s ON s.id = sv.survey_id WHERE sv.id = NEW.survey_version_id;
    IF owner_type IS DISTINCT FROM 'platform' OR version_status IS DISTINCT FROM 'published' OR NEW.status <> 'draft' OR NEW.opened_at IS NOT NULL OR NEW.closed_at IS NOT NULL OR NEW.report_json IS NOT NULL OR NEW.report_created_at IS NOT NULL THEN
      RAISE EXCEPTION 'B2B research requires a published platform survey and begins as a draft' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.survey_version_id IS DISTINCT FROM OLD.survey_version_id OR NEW.title IS DISTINCT FROM OLD.title OR NEW.invitation_consent_version IS DISTINCT FROM OLD.invitation_consent_version OR NEW.created_by_user_id IS DISTINCT FROM OLD.created_by_user_id OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'B2B research request identity is immutable' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT ((OLD.status = 'draft' AND NEW.status = 'open') OR (OLD.status = 'open' AND NEW.status = 'closed')) THEN
    RAISE EXCEPTION 'B2B research request transition is invalid' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF OLD.status = 'draft' AND NEW.status = 'open' THEN
    SELECT s.owner_type, sv.status INTO owner_type, version_status FROM survey_versions sv JOIN surveys s ON s.id = sv.survey_id WHERE sv.id = NEW.survey_version_id;
    IF owner_type IS DISTINCT FROM 'platform' OR version_status IS DISTINCT FROM 'published' THEN
      RAISE EXCEPTION 'B2B research can only open for a published platform survey' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF NEW.opened_at IS NULL OR NEW.closed_at IS NOT NULL THEN
      RAISE EXCEPTION 'B2B research open timestamp is invalid' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  ELSIF OLD.status = 'open' AND NEW.status = 'closed' THEN
    IF NEW.closed_at IS NULL THEN RAISE EXCEPTION 'B2B research close timestamp is required' USING ERRCODE = 'integrity_constraint_violation'; END IF;
  ELSIF NEW.opened_at IS DISTINCT FROM OLD.opened_at OR NEW.closed_at IS DISTINCT FROM OLD.closed_at THEN
    RAISE EXCEPTION 'B2B research lifecycle timestamps are immutable' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF OLD.report_json IS NOT NULL AND (NEW.report_json IS DISTINCT FROM OLD.report_json OR NEW.report_created_at IS DISTINCT FROM OLD.report_created_at) THEN
    RAISE EXCEPTION 'B2B research reports are immutable' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW.report_json IS NOT NULL AND (NEW.status <> 'closed' OR NEW.report_created_at IS NULL OR OLD.report_json IS NOT NULL) THEN
    RAISE EXCEPTION 'B2B research report can be released once after closure' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER b2b_research_request_guard_trg BEFORE INSERT OR UPDATE OR DELETE ON b2b_research_requests FOR EACH ROW EXECUTE FUNCTION b2b_research_request_guard();
--> statement-breakpoint
ALTER TABLE b2b_research_requests ENABLE ALWAYS TRIGGER b2b_research_request_guard_trg;
--> statement-breakpoint
CREATE TRIGGER b2b_research_requests_no_truncate BEFORE TRUNCATE ON b2b_research_requests FOR EACH STATEMENT EXECUTE FUNCTION b2b_research_append_only_guard();
--> statement-breakpoint
ALTER TABLE b2b_research_requests ENABLE ALWAYS TRIGGER b2b_research_requests_no_truncate;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION b2b_research_response_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE request_status text; eligible boolean;
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'B2B research response history cannot be deleted' USING ERRCODE = 'integrity_constraint_violation'; END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT status INTO request_status FROM b2b_research_requests WHERE id = NEW.request_id FOR UPDATE;
    IF request_status IS DISTINCT FROM 'open' OR NEW.withdrawn_at IS NOT NULL THEN RAISE EXCEPTION 'B2B research request is not open' USING ERRCODE = 'integrity_constraint_violation'; END IF;
    SELECT EXISTS (
      SELECT 1 FROM businesses b
      JOIN b2b_participations p ON p.business_id = b.id AND p.status = 'active'
      JOIN b2b_research_participations rp ON rp.business_id = b.id AND rp.status = 'opted_in'
      WHERE b.id = NEW.business_id AND b.status = 'active' AND b.deleted_at IS NULL
    ) INTO eligible;
    IF NOT eligible THEN RAISE EXCEPTION 'B2B research response requires active participation and current research opt-in' USING ERRCODE = 'integrity_constraint_violation'; END IF;
    RETURN NEW;
  END IF;
  IF OLD.withdrawn_at IS NOT NULL OR NEW.id IS DISTINCT FROM OLD.id OR NEW.request_id IS DISTINCT FROM OLD.request_id OR NEW.business_id IS DISTINCT FROM OLD.business_id OR NEW.submitted_by_user_id IS DISTINCT FROM OLD.submitted_by_user_id OR NEW.consent_version IS DISTINCT FROM OLD.consent_version OR NEW.submitted_at IS DISTINCT FROM OLD.submitted_at OR NEW.withdrawn_at IS NULL OR NEW.answers IS NOT NULL THEN
    RAISE EXCEPTION 'B2B research responses are immutable except answer erasure on withdrawal' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER b2b_research_response_guard_trg BEFORE INSERT OR UPDATE OR DELETE ON b2b_research_responses FOR EACH ROW EXECUTE FUNCTION b2b_research_response_guard();
--> statement-breakpoint
ALTER TABLE b2b_research_responses ENABLE ALWAYS TRIGGER b2b_research_response_guard_trg;
--> statement-breakpoint
CREATE TRIGGER b2b_research_responses_no_truncate BEFORE TRUNCATE ON b2b_research_responses FOR EACH STATEMENT EXECUTE FUNCTION b2b_research_append_only_guard();
--> statement-breakpoint
ALTER TABLE b2b_research_responses ENABLE ALWAYS TRIGGER b2b_research_responses_no_truncate;
--> statement-breakpoint
CREATE TRIGGER b2b_research_request_events_append_only BEFORE UPDATE OR DELETE ON b2b_research_request_events FOR EACH ROW EXECUTE FUNCTION b2b_research_append_only_guard();
--> statement-breakpoint
CREATE TRIGGER b2b_research_request_events_no_truncate BEFORE TRUNCATE ON b2b_research_request_events FOR EACH STATEMENT EXECUTE FUNCTION b2b_research_append_only_guard();
--> statement-breakpoint
ALTER TABLE b2b_research_request_events ENABLE ALWAYS TRIGGER b2b_research_request_events_append_only;
--> statement-breakpoint
ALTER TABLE b2b_research_request_events ENABLE ALWAYS TRIGGER b2b_research_request_events_no_truncate;
