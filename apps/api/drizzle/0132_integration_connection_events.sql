CREATE TABLE "integration_connection_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"provider_id" text NOT NULL,
	"kind" text NOT NULL,
	"outcome" text NOT NULL,
	"from_state" text,
	"to_state" text,
	"detail" text NOT NULL,
	"actor_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "integration_connection_events_kind_check" CHECK ("integration_connection_events"."kind" IN ('state_change', 'synthetic_test', 'refused')),
	CONSTRAINT "integration_connection_events_outcome_check" CHECK ("integration_connection_events"."outcome" IN ('ok', 'failed')),
	CONSTRAINT "integration_connection_events_provider_check" CHECK ("integration_connection_events"."provider_id" ~ '^[a-z][a-z0-9_]{1,39}$'),
	CONSTRAINT "integration_connection_events_detail_check" CHECK ("integration_connection_events"."detail" ~ '^[A-Z][A-Z0-9_]{0,59}$')
);
--> statement-breakpoint
ALTER TABLE "integration_connection_events" ADD CONSTRAINT "integration_connection_events_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "integration_connection_events_lookup_idx" ON "integration_connection_events" USING btree ("business_id","provider_id","created_at");--> statement-breakpoint
CREATE FUNCTION integration_connection_events_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'integration_connection_events is append-only';
END
$$;
--> statement-breakpoint
CREATE TRIGGER integration_connection_events_guard_trg BEFORE UPDATE OR DELETE ON integration_connection_events FOR EACH ROW EXECUTE FUNCTION integration_connection_events_guard();
--> statement-breakpoint
ALTER TABLE integration_connection_events ENABLE ALWAYS TRIGGER integration_connection_events_guard_trg;
--> statement-breakpoint
CREATE TRIGGER integration_connection_events_no_truncate BEFORE TRUNCATE ON integration_connection_events FOR EACH STATEMENT EXECUTE FUNCTION integration_connection_events_guard();
--> statement-breakpoint
ALTER TABLE integration_connection_events ENABLE ALWAYS TRIGGER integration_connection_events_no_truncate;
