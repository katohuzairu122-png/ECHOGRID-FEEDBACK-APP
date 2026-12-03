CREATE TABLE "integration_connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"provider_id" text NOT NULL,
	"state" text DEFAULT 'not_connected' NOT NULL,
	"credential_ref" text,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "integration_connections_state_check" CHECK ("integration_connections"."state" IN ('not_connected', 'sandbox', 'pending_owner_activation', 'active', 'disabled')),
	CONSTRAINT "integration_connections_provider_check" CHECK ("integration_connections"."provider_id" ~ '^[a-z][a-z0-9_]{1,39}$'),
	CONSTRAINT "integration_connections_ref_check" CHECK ("integration_connections"."credential_ref" IS NULL OR "integration_connections"."credential_ref" ~ '^[a-z][a-z0-9_.-]{2,63}$'),
	CONSTRAINT "integration_connections_ref_state_check" CHECK (("integration_connections"."state" IN ('pending_owner_activation', 'active', 'disabled')) = ("integration_connections"."credential_ref" IS NOT NULL) OR "integration_connections"."state" = 'disabled')
);
--> statement-breakpoint
ALTER TABLE "integration_connections" ADD CONSTRAINT "integration_connections_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "integration_connections_business_provider_uq" ON "integration_connections" USING btree ("business_id","provider_id");--> statement-breakpoint
CREATE FUNCTION integration_connections_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'integration connections are never deleted or truncated (disconnect instead)';
  END IF;
  IF NEW.business_id <> OLD.business_id OR NEW.provider_id <> OLD.provider_id OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'integration_connections identity is immutable';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER integration_connections_guard_trg BEFORE UPDATE OR DELETE ON integration_connections FOR EACH ROW EXECUTE FUNCTION integration_connections_guard();
--> statement-breakpoint
ALTER TABLE integration_connections ENABLE ALWAYS TRIGGER integration_connections_guard_trg;
--> statement-breakpoint
CREATE TRIGGER integration_connections_no_truncate BEFORE TRUNCATE ON integration_connections FOR EACH STATEMENT EXECUTE FUNCTION integration_connections_guard();
--> statement-breakpoint
ALTER TABLE integration_connections ENABLE ALWAYS TRIGGER integration_connections_no_truncate;
