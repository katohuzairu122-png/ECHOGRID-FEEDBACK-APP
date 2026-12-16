CREATE TABLE "translation_correction_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"correction_id" uuid NOT NULL,
	"from_status" text,
	"to_status" text NOT NULL,
	"actor_user_id" uuid,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "translation_events_status_valid" CHECK ("translation_correction_events"."to_status" IN ('REPORTED','VALIDATION','REVIEW','APPROVED','CORRECTED','RELEASED','REJECTED') AND ("translation_correction_events"."from_status" IS NULL OR "translation_correction_events"."from_status" IN ('REPORTED','VALIDATION','REVIEW','APPROVED','CORRECTED','RELEASED','REJECTED'))),
	CONSTRAINT "translation_events_note_length" CHECK ("translation_correction_events"."note" IS NULL OR char_length("translation_correction_events"."note") BETWEEN 1 AND 1000)
);
--> statement-breakpoint
CREATE TABLE "translation_corrections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"quality_report_id" uuid,
	"locale" text NOT NULL,
	"translation_key" text NOT NULL,
	"catalogue_revision" text NOT NULL,
	"proposed_text" text NOT NULL,
	"status" text DEFAULT 'REPORTED' NOT NULL,
	"created_by_user_id" uuid,
	"approved_by_user_id" uuid,
	"release_reference" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "translation_corrections_locale_valid" CHECK ("translation_corrections"."locale" IN ('hi','ur','fil','bn','sw','lg','tr','de','pt','ru','id','zh-Hans')),
	CONSTRAINT "translation_corrections_status_valid" CHECK ("translation_corrections"."status" IN ('REPORTED','VALIDATION','REVIEW','APPROVED','CORRECTED','RELEASED','REJECTED')),
	CONSTRAINT "translation_corrections_key_shape" CHECK ("translation_corrections"."translation_key" ~ '^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+){1,8}$' AND char_length("translation_corrections"."translation_key") <= 160),
	CONSTRAINT "translation_corrections_revision_shape" CHECK ("translation_corrections"."catalogue_revision" ~ '^sha256:[0-9a-f]{64}$'),
	CONSTRAINT "translation_corrections_text_length" CHECK (char_length("translation_corrections"."proposed_text") BETWEEN 1 AND 500),
	CONSTRAINT "translation_corrections_release_shape" CHECK (("translation_corrections"."status" = 'RELEASED') = ("translation_corrections"."release_reference" IS NOT NULL)),
	CONSTRAINT "translation_corrections_release_ref" CHECK ("translation_corrections"."release_reference" IS NULL OR "translation_corrections"."release_reference" ~ '^[A-Za-z0-9._:/#@+-]{4,200}$')
);
--> statement-breakpoint
CREATE TABLE "translation_notice_acknowledgements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" uuid,
	"user_id" uuid,
	"locale" text NOT NULL,
	"notice_version" text NOT NULL,
	"acknowledged_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "translation_ack_one_person" CHECK (("translation_notice_acknowledgements"."customer_id" IS NOT NULL)::int + ("translation_notice_acknowledgements"."user_id" IS NOT NULL)::int = 1),
	CONSTRAINT "translation_ack_locale_valid" CHECK ("translation_notice_acknowledgements"."locale" IN ('en','es','fr','ar','hi','ur','fil','bn','sw','lg','tr','de','pt','ru','id','zh-Hans')),
	CONSTRAINT "translation_ack_version_shape" CHECK ("translation_notice_acknowledgements"."notice_version" ~ '^[a-z0-9.-]{1,24}$')
);
--> statement-breakpoint
ALTER TABLE "translation_correction_events" ADD CONSTRAINT "translation_correction_events_correction_id_translation_corrections_id_fk" FOREIGN KEY ("correction_id") REFERENCES "public"."translation_corrections"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "translation_correction_events" ADD CONSTRAINT "translation_correction_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "translation_corrections" ADD CONSTRAINT "translation_corrections_quality_report_id_quality_reports_id_fk" FOREIGN KEY ("quality_report_id") REFERENCES "public"."quality_reports"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "translation_corrections" ADD CONSTRAINT "translation_corrections_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "translation_corrections" ADD CONSTRAINT "translation_corrections_approved_by_user_id_users_id_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "translation_notice_acknowledgements" ADD CONSTRAINT "translation_notice_acknowledgements_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "translation_notice_acknowledgements" ADD CONSTRAINT "translation_notice_acknowledgements_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "translation_events_correction_idx" ON "translation_correction_events" USING btree ("correction_id","created_at");--> statement-breakpoint
CREATE INDEX "translation_corrections_queue_idx" ON "translation_corrections" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "translation_corrections_locale_idx" ON "translation_corrections" USING btree ("locale","status");--> statement-breakpoint
CREATE UNIQUE INDEX "translation_ack_customer_uq" ON "translation_notice_acknowledgements" USING btree ("customer_id","locale","notice_version") WHERE "translation_notice_acknowledgements"."customer_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "translation_ack_user_uq" ON "translation_notice_acknowledgements" USING btree ("user_id","locale","notice_version") WHERE "translation_notice_acknowledgements"."user_id" IS NOT NULL;--> statement-breakpoint
CREATE OR REPLACE FUNCTION translation_notice_ack_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION 'TRANSLATION_NOTICE_ACK_IMMUTABLE: an acknowledgement is never changed' USING ERRCODE = '55000';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER translation_notice_ack_guard_trg BEFORE UPDATE ON translation_notice_acknowledgements
  FOR EACH ROW EXECUTE FUNCTION translation_notice_ack_guard();
--> statement-breakpoint
ALTER TABLE translation_notice_acknowledgements ENABLE ALWAYS TRIGGER translation_notice_ack_guard_trg;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION translation_corrections_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'TRANSLATION_CORRECTION_IMMUTABLE: a correction is never deleted' USING ERRCODE = '55000';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.locale IS DISTINCT FROM OLD.locale OR NEW.translation_key IS DISTINCT FROM OLD.translation_key
     OR NEW.catalogue_revision IS DISTINCT FROM OLD.catalogue_revision OR NEW.proposed_text IS DISTINCT FROM OLD.proposed_text
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'TRANSLATION_CORRECTION_IMMUTABLE: only the status, the approver, the release reference and the update time may change' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER translation_corrections_guard_trg BEFORE UPDATE OR DELETE ON translation_corrections
  FOR EACH ROW EXECUTE FUNCTION translation_corrections_guard();
--> statement-breakpoint
ALTER TABLE translation_corrections ENABLE ALWAYS TRIGGER translation_corrections_guard_trg;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION translation_correction_events_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'TRANSLATION_EVENTS_IMMUTABLE: history is never deleted' USING ERRCODE = '55000';
  END IF;
  -- The only allowed change is anonymising an actor (a deleted account): the reference may become NULL, nothing else may change.
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.correction_id IS DISTINCT FROM OLD.correction_id OR NEW.from_status IS DISTINCT FROM OLD.from_status
     OR NEW.to_status IS DISTINCT FROM OLD.to_status OR NEW.note IS DISTINCT FROM OLD.note OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR (NEW.actor_user_id IS NOT NULL AND NEW.actor_user_id IS DISTINCT FROM OLD.actor_user_id) THEN
    RAISE EXCEPTION 'TRANSLATION_EVENTS_IMMUTABLE: history is append-only' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER translation_correction_events_guard_trg BEFORE UPDATE OR DELETE ON translation_correction_events
  FOR EACH ROW EXECUTE FUNCTION translation_correction_events_guard();
--> statement-breakpoint
ALTER TABLE translation_correction_events ENABLE ALWAYS TRIGGER translation_correction_events_guard_trg;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION translation_governance_truncate_denied() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION 'TRANSLATION_GOVERNANCE_TRUNCATE_DENIED' USING ERRCODE = 'integrity_constraint_violation';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER translation_notice_acknowledgements_no_truncate BEFORE TRUNCATE ON translation_notice_acknowledgements
  FOR EACH STATEMENT EXECUTE FUNCTION translation_governance_truncate_denied();
--> statement-breakpoint
CREATE TRIGGER translation_corrections_no_truncate BEFORE TRUNCATE ON translation_corrections
  FOR EACH STATEMENT EXECUTE FUNCTION translation_governance_truncate_denied();
--> statement-breakpoint
CREATE TRIGGER translation_correction_events_no_truncate BEFORE TRUNCATE ON translation_correction_events
  FOR EACH STATEMENT EXECUTE FUNCTION translation_governance_truncate_denied();
--> statement-breakpoint
ALTER TABLE translation_notice_acknowledgements ENABLE ALWAYS TRIGGER translation_notice_acknowledgements_no_truncate;
--> statement-breakpoint
ALTER TABLE translation_corrections ENABLE ALWAYS TRIGGER translation_corrections_no_truncate;
--> statement-breakpoint
ALTER TABLE translation_correction_events ENABLE ALWAYS TRIGGER translation_correction_events_no_truncate;
