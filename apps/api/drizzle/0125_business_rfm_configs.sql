CREATE TABLE "business_rfm_configs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"config" jsonb NOT NULL,
	"config_hash" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"activated_at" timestamp with time zone,
	"archived_at" timestamp with time zone,
	CONSTRAINT "business_rfm_configs_status_check" CHECK ("business_rfm_configs"."status" IN ('draft', 'active', 'archived')),
	CONSTRAINT "business_rfm_configs_version_check" CHECK ("business_rfm_configs"."version" >= 1),
	CONSTRAINT "business_rfm_configs_hash_check" CHECK ("business_rfm_configs"."config_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "business_rfm_configs_stamps" CHECK (("business_rfm_configs"."status" <> 'draft') = ("business_rfm_configs"."activated_at" IS NOT NULL OR "business_rfm_configs"."archived_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "business_rfm_configs" ADD CONSTRAINT "business_rfm_configs_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "business_rfm_configs_business_version_uq" ON "business_rfm_configs" USING btree ("business_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "business_rfm_configs_one_active_uq" ON "business_rfm_configs" USING btree ("business_id") WHERE "business_rfm_configs"."status" = 'active';--> statement-breakpoint
CREATE INDEX "business_rfm_configs_business_idx" ON "business_rfm_configs" USING btree ("business_id");--> statement-breakpoint
CREATE FUNCTION business_rfm_configs_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'business_rfm_configs rows are never deleted or truncated (archive instead)';
  END IF;
  IF NEW.business_id <> OLD.business_id OR NEW.version <> OLD.version OR NEW.config <> OLD.config OR NEW.config_hash <> OLD.config_hash OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'business_rfm_configs content and ownership are immutable';
  END IF;
  IF OLD.status = 'archived' AND NEW.status <> 'archived' THEN
    RAISE EXCEPTION 'an archived RFM configuration cannot be revived';
  END IF;
  IF OLD.status = 'active' AND NEW.status = 'draft' THEN
    RAISE EXCEPTION 'an active RFM configuration cannot return to draft';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER business_rfm_configs_guard_trg BEFORE UPDATE OR DELETE ON business_rfm_configs FOR EACH ROW EXECUTE FUNCTION business_rfm_configs_guard();
--> statement-breakpoint
ALTER TABLE business_rfm_configs ENABLE ALWAYS TRIGGER business_rfm_configs_guard_trg;
--> statement-breakpoint
CREATE TRIGGER business_rfm_configs_no_truncate BEFORE TRUNCATE ON business_rfm_configs FOR EACH STATEMENT EXECUTE FUNCTION business_rfm_configs_guard();
--> statement-breakpoint
ALTER TABLE business_rfm_configs ENABLE ALWAYS TRIGGER business_rfm_configs_no_truncate;
