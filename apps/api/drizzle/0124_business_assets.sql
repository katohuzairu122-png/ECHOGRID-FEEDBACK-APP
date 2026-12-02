CREATE TABLE "business_assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"storage_key" text NOT NULL,
	"content_type" text NOT NULL,
	"byte_size" integer NOT NULL,
	"sha256" text NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ready_at" timestamp with time zone,
	"removed_at" timestamp with time zone,
	CONSTRAINT "business_assets_kind_check" CHECK ("business_assets"."kind" IN ('card_logo', 'card_stamp', 'card_background')),
	CONSTRAINT "business_assets_status_check" CHECK ("business_assets"."status" IN ('pending', 'ready', 'removed')),
	CONSTRAINT "business_assets_type_check" CHECK ("business_assets"."content_type" IN ('image/png', 'image/jpeg', 'image/webp')),
	CONSTRAINT "business_assets_size_check" CHECK ("business_assets"."byte_size" BETWEEN 1 AND 2097152),
	CONSTRAINT "business_assets_dimensions_check" CHECK ("business_assets"."width" BETWEEN 1 AND 4096 AND "business_assets"."height" BETWEEN 1 AND 4096),
	CONSTRAINT "business_assets_sha256_check" CHECK ("business_assets"."sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "business_assets_ready_stamp" CHECK (("business_assets"."status" = 'ready') = ("business_assets"."ready_at" IS NOT NULL) OR "business_assets"."status" = 'removed')
);
--> statement-breakpoint
ALTER TABLE "business_assets" ADD CONSTRAINT "business_assets_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "business_assets_storage_key_uq" ON "business_assets" USING btree ("storage_key");--> statement-breakpoint
CREATE UNIQUE INDEX "business_assets_business_hash_kind_uq" ON "business_assets" USING btree ("business_id","sha256","kind") WHERE "business_assets"."status" <> 'removed';--> statement-breakpoint
CREATE INDEX "business_assets_business_idx" ON "business_assets" USING btree ("business_id");--> statement-breakpoint
CREATE FUNCTION business_assets_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'business_assets rows are never deleted or truncated (remove instead)';
  END IF;
  IF NEW.business_id <> OLD.business_id OR NEW.kind <> OLD.kind OR NEW.storage_key <> OLD.storage_key OR NEW.content_type <> OLD.content_type
     OR NEW.byte_size <> OLD.byte_size OR NEW.sha256 <> OLD.sha256 OR NEW.width <> OLD.width OR NEW.height <> OLD.height OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'business_assets content and ownership are immutable';
  END IF;
  IF OLD.status = 'removed' AND NEW.status <> 'removed' THEN
    RAISE EXCEPTION 'a removed asset cannot be revived';
  END IF;
  IF OLD.status = 'ready' AND NEW.status = 'pending' THEN
    RAISE EXCEPTION 'a ready asset cannot return to pending';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER business_assets_guard_trg BEFORE UPDATE OR DELETE ON business_assets FOR EACH ROW EXECUTE FUNCTION business_assets_guard();
--> statement-breakpoint
ALTER TABLE business_assets ENABLE ALWAYS TRIGGER business_assets_guard_trg;
--> statement-breakpoint
CREATE TRIGGER business_assets_no_truncate BEFORE TRUNCATE ON business_assets FOR EACH STATEMENT EXECUTE FUNCTION business_assets_guard();
--> statement-breakpoint
ALTER TABLE business_assets ENABLE ALWAYS TRIGGER business_assets_no_truncate;
