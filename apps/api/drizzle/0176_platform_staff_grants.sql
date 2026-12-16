CREATE TABLE "platform_staff_grants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"permission" text NOT NULL,
	"reason" text NOT NULL,
	"granted_by_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"revoked_by_user_id" uuid,
	"revoke_reason" text,
	CONSTRAINT "platform_staff_grants_permission_check" CHECK ("platform_staff_grants"."permission" IN ('platform:customer_support','platform:business_support','platform:billing_operations','platform:compliance','platform:moderation','platform:security','platform:technical_operations','platform:audit_read')),
	CONSTRAINT "platform_staff_grants_reason_check" CHECK (char_length("platform_staff_grants"."reason") BETWEEN 8 AND 500),
	CONSTRAINT "platform_staff_grants_revocation_check" CHECK (("platform_staff_grants"."revoked_at" IS NULL AND "platform_staff_grants"."revoked_by_user_id" IS NULL AND "platform_staff_grants"."revoke_reason" IS NULL) OR ("platform_staff_grants"."revoked_at" IS NOT NULL AND "platform_staff_grants"."revoked_by_user_id" IS NOT NULL AND char_length("platform_staff_grants"."revoke_reason") BETWEEN 8 AND 500))
);
--> statement-breakpoint
ALTER TABLE "platform_staff_grants" ADD CONSTRAINT "platform_staff_grants_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_staff_grants" ADD CONSTRAINT "platform_staff_grants_granted_by_user_id_users_id_fk" FOREIGN KEY ("granted_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_staff_grants" ADD CONSTRAINT "platform_staff_grants_revoked_by_user_id_users_id_fk" FOREIGN KEY ("revoked_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "platform_staff_grants_active_uq" ON "platform_staff_grants" USING btree ("user_id","permission") WHERE "platform_staff_grants"."revoked_at" IS NULL;--> statement-breakpoint
CREATE INDEX "platform_staff_grants_user_idx" ON "platform_staff_grants" USING btree ("user_id","created_at");--> statement-breakpoint
-- PCC-18C: a grant is never deleted or rewritten. The only permitted change is the one-time revocation (revoked_* filled, everything else identical).
-- Trigger functions return trigger, so they are not callable as ordinary functions by any login.
CREATE OR REPLACE FUNCTION platform_staff_grants_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'PLATFORM_STAFF_GRANTS_IMMUTABLE: grants are never deleted' USING ERRCODE = '55000';
  END IF;
  IF OLD.revoked_at IS NOT NULL
     OR NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.permission IS DISTINCT FROM OLD.permission
     OR NEW.reason IS DISTINCT FROM OLD.reason OR NEW.granted_by_user_id IS DISTINCT FROM OLD.granted_by_user_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
    RAISE EXCEPTION 'PLATFORM_STAFF_GRANTS_IMMUTABLE: only the one-time revocation may change a grant' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER platform_staff_grants_guard_trg BEFORE UPDATE OR DELETE ON platform_staff_grants
  FOR EACH ROW EXECUTE FUNCTION platform_staff_grants_guard();
--> statement-breakpoint
ALTER TABLE platform_staff_grants ENABLE ALWAYS TRIGGER platform_staff_grants_guard_trg;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION platform_staff_grants_truncate_denied() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION 'PLATFORM_STAFF_GRANTS_TRUNCATE_DENIED' USING ERRCODE = 'integrity_constraint_violation';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER platform_staff_grants_no_truncate BEFORE TRUNCATE ON platform_staff_grants
  FOR EACH STATEMENT EXECUTE FUNCTION platform_staff_grants_truncate_denied();
--> statement-breakpoint
ALTER TABLE platform_staff_grants ENABLE ALWAYS TRIGGER platform_staff_grants_no_truncate;
