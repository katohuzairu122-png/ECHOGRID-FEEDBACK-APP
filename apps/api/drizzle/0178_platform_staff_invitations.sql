CREATE TABLE "platform_staff_invitations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"role" text NOT NULL,
	"token_hash" text NOT NULL,
	"reason" text NOT NULL,
	"invited_by_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"accepted_by_user_id" uuid,
	"revoked_at" timestamp with time zone,
	"revoked_by_user_id" uuid,
	"revoke_reason" text,
	CONSTRAINT "platform_staff_invitations_role_check" CHECK ("platform_staff_invitations"."role" IN ('support','billing')),
	CONSTRAINT "platform_staff_invitations_email_check" CHECK ("platform_staff_invitations"."email" = lower("platform_staff_invitations"."email") AND char_length("platform_staff_invitations"."email") BETWEEN 3 AND 320),
	CONSTRAINT "platform_staff_invitations_token_hash_check" CHECK ("platform_staff_invitations"."token_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "platform_staff_invitations_reason_check" CHECK (char_length("platform_staff_invitations"."reason") BETWEEN 8 AND 500),
	CONSTRAINT "platform_staff_invitations_expiry_check" CHECK ("platform_staff_invitations"."expires_at" > "platform_staff_invitations"."created_at" AND "platform_staff_invitations"."expires_at" <= "platform_staff_invitations"."created_at" + interval '72 hours'),
	CONSTRAINT "platform_staff_invitations_accept_check" CHECK (("platform_staff_invitations"."accepted_at" IS NULL) = ("platform_staff_invitations"."accepted_by_user_id" IS NULL)),
	CONSTRAINT "platform_staff_invitations_revocation_check" CHECK (("platform_staff_invitations"."revoked_at" IS NULL AND "platform_staff_invitations"."revoked_by_user_id" IS NULL AND "platform_staff_invitations"."revoke_reason" IS NULL) OR ("platform_staff_invitations"."revoked_at" IS NOT NULL AND "platform_staff_invitations"."revoked_by_user_id" IS NOT NULL AND char_length("platform_staff_invitations"."revoke_reason") BETWEEN 8 AND 500)),
	CONSTRAINT "platform_staff_invitations_final_check" CHECK ("platform_staff_invitations"."accepted_at" IS NULL OR "platform_staff_invitations"."revoked_at" IS NULL)
);
--> statement-breakpoint
ALTER TABLE "platform_staff_invitations" ADD CONSTRAINT "platform_staff_invitations_invited_by_user_id_users_id_fk" FOREIGN KEY ("invited_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_staff_invitations" ADD CONSTRAINT "platform_staff_invitations_accepted_by_user_id_users_id_fk" FOREIGN KEY ("accepted_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_staff_invitations" ADD CONSTRAINT "platform_staff_invitations_revoked_by_user_id_users_id_fk" FOREIGN KEY ("revoked_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "platform_staff_invitations_token_uq" ON "platform_staff_invitations" USING btree ("token_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "platform_staff_invitations_pending_uq" ON "platform_staff_invitations" USING btree ("email") WHERE "platform_staff_invitations"."accepted_at" IS NULL AND "platform_staff_invitations"."revoked_at" IS NULL;--> statement-breakpoint
CREATE INDEX "platform_staff_invitations_created_idx" ON "platform_staff_invitations" USING btree ("created_at");--> statement-breakpoint
-- PCC-OD04-D: an invitation is never deleted or rewritten. The only permitted changes are the one-time acceptance and the one-time revocation.
CREATE OR REPLACE FUNCTION platform_staff_invitations_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'PLATFORM_STAFF_INVITATIONS_IMMUTABLE: invitations are never deleted' USING ERRCODE = '55000';
  END IF;
  IF OLD.accepted_at IS NOT NULL OR OLD.revoked_at IS NOT NULL
     OR NEW.id IS DISTINCT FROM OLD.id OR NEW.email IS DISTINCT FROM OLD.email OR NEW.role IS DISTINCT FROM OLD.role
     OR NEW.token_hash IS DISTINCT FROM OLD.token_hash OR NEW.reason IS DISTINCT FROM OLD.reason
     OR NEW.invited_by_user_id IS DISTINCT FROM OLD.invited_by_user_id OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
    RAISE EXCEPTION 'PLATFORM_STAFF_INVITATIONS_IMMUTABLE: only the one-time acceptance or revocation may change an invitation' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER platform_staff_invitations_guard_trg BEFORE UPDATE OR DELETE ON platform_staff_invitations
  FOR EACH ROW EXECUTE FUNCTION platform_staff_invitations_guard();
--> statement-breakpoint
ALTER TABLE platform_staff_invitations ENABLE ALWAYS TRIGGER platform_staff_invitations_guard_trg;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION platform_staff_invitations_truncate_denied() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION 'PLATFORM_STAFF_INVITATIONS_TRUNCATE_DENIED' USING ERRCODE = 'integrity_constraint_violation';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER platform_staff_invitations_no_truncate BEFORE TRUNCATE ON platform_staff_invitations
  FOR EACH STATEMENT EXECUTE FUNCTION platform_staff_invitations_truncate_denied();
--> statement-breakpoint
ALTER TABLE platform_staff_invitations ENABLE ALWAYS TRIGGER platform_staff_invitations_no_truncate;
