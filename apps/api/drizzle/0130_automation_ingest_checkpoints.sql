CREATE TABLE "automation_ingest_checkpoints" (
	"business_id" uuid PRIMARY KEY NOT NULL,
	"cursor_created_at" timestamp with time zone,
	"cursor_event_id" uuid,
	"lease_owner" text,
	"lease_until" timestamp with time zone,
	"processed_total" bigint DEFAULT 0 NOT NULL,
	"consecutive_failures" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone,
	"last_error" text,
	"last_success_at" timestamp with time zone,
	"last_batch_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "automation_ingest_checkpoints_cursor_pair_check" CHECK (("automation_ingest_checkpoints"."cursor_created_at" IS NULL) = ("automation_ingest_checkpoints"."cursor_event_id" IS NULL)),
	CONSTRAINT "automation_ingest_checkpoints_counters_check" CHECK ("automation_ingest_checkpoints"."processed_total" >= 0 AND "automation_ingest_checkpoints"."consecutive_failures" >= 0),
	CONSTRAINT "automation_ingest_checkpoints_error_len_check" CHECK ("automation_ingest_checkpoints"."last_error" IS NULL OR char_length("automation_ingest_checkpoints"."last_error") <= 300)
);
--> statement-breakpoint
ALTER TABLE "automation_ingest_checkpoints" ADD CONSTRAINT "automation_ingest_checkpoints_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE FUNCTION automation_ingest_checkpoints_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'automation ingest checkpoints are never deleted or truncated';
  END IF;
  IF NEW.business_id <> OLD.business_id THEN
    RAISE EXCEPTION 'automation_ingest_checkpoints identity is immutable';
  END IF;
  IF OLD.cursor_created_at IS NOT NULL AND (NEW.cursor_created_at IS NULL OR (NEW.cursor_created_at, NEW.cursor_event_id) < (OLD.cursor_created_at, OLD.cursor_event_id)) THEN
    RAISE EXCEPTION 'the automation ingest cursor never moves backwards';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER automation_ingest_checkpoints_guard_trg BEFORE UPDATE OR DELETE ON automation_ingest_checkpoints FOR EACH ROW EXECUTE FUNCTION automation_ingest_checkpoints_guard();
--> statement-breakpoint
ALTER TABLE automation_ingest_checkpoints ENABLE ALWAYS TRIGGER automation_ingest_checkpoints_guard_trg;
--> statement-breakpoint
CREATE TRIGGER automation_ingest_checkpoints_no_truncate BEFORE TRUNCATE ON automation_ingest_checkpoints FOR EACH STATEMENT EXECUTE FUNCTION automation_ingest_checkpoints_guard();
--> statement-breakpoint
ALTER TABLE automation_ingest_checkpoints ENABLE ALWAYS TRIGGER automation_ingest_checkpoints_no_truncate;
