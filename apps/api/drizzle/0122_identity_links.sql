CREATE TABLE "identity_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"linked_via" text NOT NULL,
	"linked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_via" text,
	CONSTRAINT "identity_links_status_check" CHECK ("identity_links"."status" IN ('active', 'revoked')),
	CONSTRAINT "identity_links_linked_via_check" CHECK ("identity_links"."linked_via" IN ('customer_session', 'staff_session')),
	CONSTRAINT "identity_links_revoked_via_check" CHECK ("identity_links"."revoked_via" IS NULL OR "identity_links"."revoked_via" IN ('customer_session', 'staff_session')),
	CONSTRAINT "identity_links_revoked_consistent" CHECK (("identity_links"."status" = 'revoked') = ("identity_links"."revoked_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "identity_links" ADD CONSTRAINT "identity_links_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity_links" ADD CONSTRAINT "identity_links_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "identity_links_active_customer_uq" ON "identity_links" USING btree ("customer_id") WHERE "identity_links"."status" = 'active';--> statement-breakpoint
CREATE UNIQUE INDEX "identity_links_active_user_uq" ON "identity_links" USING btree ("user_id") WHERE "identity_links"."status" = 'active';--> statement-breakpoint
CREATE INDEX "identity_links_user_idx" ON "identity_links" USING btree ("user_id");--> statement-breakpoint
CREATE FUNCTION identity_links_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'identity_links rows are never deleted or truncated (revoke instead)';
  END IF;
  IF NEW.customer_id <> OLD.customer_id OR NEW.user_id <> OLD.user_id OR NEW.linked_at <> OLD.linked_at OR NEW.linked_via <> OLD.linked_via THEN
    RAISE EXCEPTION 'identity_links pair and origin are immutable';
  END IF;
  IF OLD.status = 'revoked' THEN
    RAISE EXCEPTION 'a revoked identity link cannot be changed or revived';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER identity_links_guard_trg BEFORE UPDATE OR DELETE ON identity_links FOR EACH ROW EXECUTE FUNCTION identity_links_guard();
--> statement-breakpoint
ALTER TABLE identity_links ENABLE ALWAYS TRIGGER identity_links_guard_trg;
--> statement-breakpoint
CREATE TRIGGER identity_links_no_truncate BEFORE TRUNCATE ON identity_links FOR EACH STATEMENT EXECUTE FUNCTION identity_links_guard();
--> statement-breakpoint
ALTER TABLE identity_links ENABLE ALWAYS TRIGGER identity_links_no_truncate;
