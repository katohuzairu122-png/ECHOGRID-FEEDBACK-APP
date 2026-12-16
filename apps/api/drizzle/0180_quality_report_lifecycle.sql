CREATE TABLE "quality_report_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"report_id" uuid NOT NULL,
	"from_status" text,
	"to_status" text NOT NULL,
	"actor_kind" text NOT NULL,
	"actor_user_id" uuid,
	"actor_customer_id" uuid,
	"note" text,
	"public_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "quality_events_actor_kind" CHECK ("quality_report_events"."actor_kind" IN ('staff','reporter','system')),
	CONSTRAINT "quality_events_status_valid" CHECK ("quality_report_events"."to_status" IN ('SUBMITTED','TRIAGED','UNDER_REVIEW','IN_PROGRESS','RESOLVED','VERIFIED','CLOSED','DUPLICATE','REJECTED','REOPENED') AND ("quality_report_events"."from_status" IS NULL OR "quality_report_events"."from_status" IN ('SUBMITTED','TRIAGED','UNDER_REVIEW','IN_PROGRESS','RESOLVED','VERIFIED','CLOSED','DUPLICATE','REJECTED','REOPENED'))),
	CONSTRAINT "quality_events_note_length" CHECK ("quality_report_events"."note" IS NULL OR char_length("quality_report_events"."note") BETWEEN 1 AND 1000),
	CONSTRAINT "quality_events_public_length" CHECK ("quality_report_events"."public_message" IS NULL OR char_length("quality_report_events"."public_message") BETWEEN 1 AND 500)
);
--> statement-breakpoint
ALTER TABLE "quality_reports" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "quality_reports" ADD COLUMN "duplicate_of_id" uuid;--> statement-breakpoint
ALTER TABLE "quality_reports" ADD COLUMN "public_message" text;--> statement-breakpoint
ALTER TABLE "quality_report_events" ADD CONSTRAINT "quality_report_events_report_id_quality_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."quality_reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quality_report_events" ADD CONSTRAINT "quality_report_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quality_report_events" ADD CONSTRAINT "quality_report_events_actor_customer_id_customers_id_fk" FOREIGN KEY ("actor_customer_id") REFERENCES "public"."customers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "quality_events_report_idx" ON "quality_report_events" USING btree ("report_id","created_at");--> statement-breakpoint
ALTER TABLE "quality_reports" ADD CONSTRAINT "quality_reports_duplicate_of_id_quality_reports_id_fk" FOREIGN KEY ("duplicate_of_id") REFERENCES "public"."quality_reports"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quality_reports" ADD CONSTRAINT "quality_reports_public_message_length" CHECK ("quality_reports"."public_message" IS NULL OR char_length("quality_reports"."public_message") BETWEEN 1 AND 500);--> statement-breakpoint
ALTER TABLE "quality_reports" ADD CONSTRAINT "quality_reports_duplicate_shape" CHECK (("quality_reports"."status" = 'DUPLICATE') = ("quality_reports"."duplicate_of_id" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "quality_reports" ADD CONSTRAINT "quality_reports_not_own_duplicate" CHECK ("quality_reports"."duplicate_of_id" IS NULL OR "quality_reports"."duplicate_of_id" <> "quality_reports"."id");--> statement-breakpoint
CREATE OR REPLACE FUNCTION quality_reports_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.reporter_customer_id IS DISTINCT FROM OLD.reporter_customer_id
     OR NEW.reporter_user_id IS DISTINCT FROM OLD.reporter_user_id OR NEW.reporter_role IS DISTINCT FROM OLD.reporter_role
     OR NEW.category IS DISTINCT FROM OLD.category OR NEW.description IS DISTINCT FROM OLD.description OR NEW.route IS DISTINCT FROM OLD.route
     OR NEW.locale IS DISTINCT FROM OLD.locale OR NEW.app_version IS DISTINCT FROM OLD.app_version
     OR NEW.catalogue_revision IS DISTINCT FROM OLD.catalogue_revision OR NEW.translation_key IS DISTINCT FROM OLD.translation_key
     OR NEW.device_category IS DISTINCT FROM OLD.device_category OR NEW.dedupe_key IS DISTINCT FROM OLD.dedupe_key
     OR NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
    RAISE EXCEPTION 'QUALITY_REPORT_IMMUTABLE: only the status, the public message, the duplicate link and the update time may change' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER quality_reports_guard_trg BEFORE UPDATE ON quality_reports
  FOR EACH ROW EXECUTE FUNCTION quality_reports_guard();
--> statement-breakpoint
ALTER TABLE quality_reports ENABLE ALWAYS TRIGGER quality_reports_guard_trg;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION quality_report_events_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- An event disappears only together with its report (account erasure or retention); never on its own.
    IF EXISTS (SELECT 1 FROM quality_reports WHERE id = OLD.report_id) THEN
      RAISE EXCEPTION 'QUALITY_REPORT_EVENTS_IMMUTABLE: history is never deleted on its own' USING ERRCODE = '55000';
    END IF;
    RETURN OLD;
  END IF;
  -- The only allowed change is anonymising an actor (a deleted account): the actor reference may become NULL, nothing else may change.
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.report_id IS DISTINCT FROM OLD.report_id OR NEW.from_status IS DISTINCT FROM OLD.from_status
     OR NEW.to_status IS DISTINCT FROM OLD.to_status OR NEW.actor_kind IS DISTINCT FROM OLD.actor_kind OR NEW.note IS DISTINCT FROM OLD.note
     OR NEW.public_message IS DISTINCT FROM OLD.public_message OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR (NEW.actor_user_id IS NOT NULL AND NEW.actor_user_id IS DISTINCT FROM OLD.actor_user_id)
     OR (NEW.actor_customer_id IS NOT NULL AND NEW.actor_customer_id IS DISTINCT FROM OLD.actor_customer_id) THEN
    RAISE EXCEPTION 'QUALITY_REPORT_EVENTS_IMMUTABLE: history is append-only' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER quality_report_events_guard_trg BEFORE UPDATE OR DELETE ON quality_report_events
  FOR EACH ROW EXECUTE FUNCTION quality_report_events_guard();
--> statement-breakpoint
ALTER TABLE quality_report_events ENABLE ALWAYS TRIGGER quality_report_events_guard_trg;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION quality_report_events_truncate_denied() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION 'QUALITY_REPORT_EVENTS_TRUNCATE_DENIED' USING ERRCODE = 'integrity_constraint_violation';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER quality_report_events_no_truncate BEFORE TRUNCATE ON quality_report_events
  FOR EACH STATEMENT EXECUTE FUNCTION quality_report_events_truncate_denied();
--> statement-breakpoint
ALTER TABLE quality_report_events ENABLE ALWAYS TRIGGER quality_report_events_no_truncate;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION quality_reports_truncate_denied() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION 'QUALITY_REPORTS_TRUNCATE_DENIED' USING ERRCODE = 'integrity_constraint_violation';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER quality_reports_no_truncate BEFORE TRUNCATE ON quality_reports
  FOR EACH STATEMENT EXECUTE FUNCTION quality_reports_truncate_denied();
--> statement-breakpoint
ALTER TABLE quality_reports ENABLE ALWAYS TRIGGER quality_reports_no_truncate;
