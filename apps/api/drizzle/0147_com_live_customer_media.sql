CREATE TABLE "community_customer_media" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"handle" text NOT NULL,
	"owner_customer_id" uuid NOT NULL,
	"post_id" uuid NOT NULL,
	"storage_key" text NOT NULL,
	"content_type" text NOT NULL,
	"byte_size" integer NOT NULL,
	"sha256" text NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"state" text DEFAULT 'pending' NOT NULL,
	"reason_code" text,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_customer_media_handle_format" CHECK ("community_customer_media"."handle" ~ '^[A-Za-z0-9_-]{22}$'),
	CONSTRAINT "community_customer_media_state_valid" CHECK ("community_customer_media"."state" IN ('pending','approved','rejected','removed')),
	CONSTRAINT "community_customer_media_type_valid" CHECK ("community_customer_media"."content_type" IN ('image/png','image/jpeg','image/webp')),
	CONSTRAINT "community_customer_media_size_valid" CHECK ("community_customer_media"."byte_size" > 0 AND "community_customer_media"."width" > 0 AND "community_customer_media"."height" > 0),
	CONSTRAINT "community_customer_media_sha256_format" CHECK ("community_customer_media"."sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "community_customer_media_reason_valid" CHECK ("community_customer_media"."reason_code" IS NULL OR "community_customer_media"."reason_code" IN ('hate_or_harassment','threats','sexual_content','illegal_goods_services','fraud_or_scam','impersonation','personal_data','misleading_claim','competitor_disparagement','unsafe_link','spam_or_duplicate'))
);
--> statement-breakpoint
ALTER TABLE "community_customer_media" ADD CONSTRAINT "community_customer_media_owner_customer_id_customers_id_fk" FOREIGN KEY ("owner_customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_customer_media" ADD CONSTRAINT "community_customer_media_post_id_community_customer_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."community_customer_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_customer_media" ADD CONSTRAINT "community_customer_media_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "community_customer_media_handle_uq" ON "community_customer_media" USING btree ("handle");--> statement-breakpoint
CREATE UNIQUE INDEX "community_customer_media_storage_uq" ON "community_customer_media" USING btree ("storage_key");--> statement-breakpoint
CREATE UNIQUE INDEX "community_customer_media_live_post_uq" ON "community_customer_media" USING btree ("post_id") WHERE "community_customer_media"."state" IN ('pending','approved');--> statement-breakpoint
CREATE INDEX "community_customer_media_owner_idx" ON "community_customer_media" USING btree ("owner_customer_id");--> statement-breakpoint
CREATE INDEX "community_customer_media_queue_idx" ON "community_customer_media" USING btree ("state","created_at");--> statement-breakpoint
CREATE FUNCTION community_customer_media_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM community_customer_posts p WHERE p.id = NEW.post_id AND p.author_customer_id = NEW.owner_customer_id) THEN
      RAISE EXCEPTION 'media must be attached to a post of the same customer' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.state <> 'pending' THEN
      RAISE EXCEPTION 'new media starts pending' USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    IF NEW.owner_customer_id IS DISTINCT FROM OLD.owner_customer_id OR NEW.post_id IS DISTINCT FROM OLD.post_id OR NEW.storage_key IS DISTINCT FROM OLD.storage_key
       OR NEW.content_type IS DISTINCT FROM OLD.content_type OR NEW.byte_size IS DISTINCT FROM OLD.byte_size OR NEW.sha256 IS DISTINCT FROM OLD.sha256
       OR NEW.width IS DISTINCT FROM OLD.width OR NEW.height IS DISTINCT FROM OLD.height OR NEW.handle IS DISTINCT FROM OLD.handle THEN
      RAISE EXCEPTION 'media content never changes; replace it instead' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF OLD.state IN ('rejected','removed') AND NEW.state IS DISTINCT FROM OLD.state THEN
      RAISE EXCEPTION 'a rejected or removed image is never revived' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER community_customer_media_guard_trg BEFORE INSERT OR UPDATE ON community_customer_media FOR EACH ROW EXECUTE FUNCTION community_customer_media_guard();
--> statement-breakpoint
CREATE TRIGGER community_customer_media_no_truncate BEFORE TRUNCATE ON community_customer_media FOR EACH STATEMENT EXECUTE FUNCTION community_deny_truncate();
--> statement-breakpoint
ALTER TABLE community_customer_media ENABLE ALWAYS TRIGGER community_customer_media_no_truncate;
