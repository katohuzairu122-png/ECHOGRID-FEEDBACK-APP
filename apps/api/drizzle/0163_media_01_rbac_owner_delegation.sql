CREATE TABLE "network_publishing_delegations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"grantee_user_id" uuid NOT NULL,
	"can_author" boolean DEFAULT false NOT NULL,
	"can_publish_direct" boolean DEFAULT false NOT NULL,
	"can_manage_official" boolean DEFAULT false NOT NULL,
	"can_view_audit" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"granted_by_user_id" uuid NOT NULL,
	"granted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	"updated_by_user_id" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"suspended_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"reason_code" text,
	"audit_ref" uuid DEFAULT gen_random_uuid() NOT NULL,
	CONSTRAINT "network_pub_deleg_status_valid" CHECK ("network_publishing_delegations"."status" IN ('active','suspended','revoked')),
	CONSTRAINT "network_pub_deleg_any_scope" CHECK ("network_publishing_delegations"."can_author" OR "network_publishing_delegations"."can_publish_direct" OR "network_publishing_delegations"."can_manage_official" OR "network_publishing_delegations"."can_view_audit"),
	CONSTRAINT "network_pub_deleg_publish_needs_author" CHECK (NOT "network_publishing_delegations"."can_publish_direct" OR "network_publishing_delegations"."can_author"),
	CONSTRAINT "network_pub_deleg_expiry_after_grant" CHECK ("network_publishing_delegations"."expires_at" IS NULL OR "network_publishing_delegations"."expires_at" > "network_publishing_delegations"."granted_at"),
	CONSTRAINT "network_pub_deleg_status_evidence" CHECK (("network_publishing_delegations"."status" = 'revoked') = ("network_publishing_delegations"."revoked_at" IS NOT NULL) AND ("network_publishing_delegations"."status" <> 'suspended' OR "network_publishing_delegations"."suspended_at" IS NOT NULL)),
	CONSTRAINT "network_pub_deleg_reason_valid" CHECK ("network_publishing_delegations"."reason_code" IS NULL OR "network_publishing_delegations"."reason_code" ~ '^[a-z][a-z0-9_]{2,59}$')
);
--> statement-breakpoint
CREATE TABLE "platform_owner_designations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"designated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"designation_reference" text NOT NULL,
	"ended_at" timestamp with time zone,
	"ended_reference" text,
	CONSTRAINT "platform_owner_reference_valid" CHECK (char_length("platform_owner_designations"."designation_reference") BETWEEN 8 AND 200),
	CONSTRAINT "platform_owner_end_evidence" CHECK (("platform_owner_designations"."ended_at" IS NULL) = ("platform_owner_designations"."ended_reference" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "network_official_publications" ADD COLUMN "authority_basis" text;--> statement-breakpoint
ALTER TABLE "network_official_publications" ADD COLUMN "delegation_id" uuid;--> statement-breakpoint
ALTER TABLE "network_publishing_delegations" ADD CONSTRAINT "network_publishing_delegations_grantee_user_id_users_id_fk" FOREIGN KEY ("grantee_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "network_publishing_delegations" ADD CONSTRAINT "network_publishing_delegations_granted_by_user_id_users_id_fk" FOREIGN KEY ("granted_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "network_publishing_delegations" ADD CONSTRAINT "network_publishing_delegations_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_owner_designations" ADD CONSTRAINT "platform_owner_designations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "network_publishing_delegations_open_uq" ON "network_publishing_delegations" USING btree ("grantee_user_id") WHERE "network_publishing_delegations"."status" <> 'revoked';--> statement-breakpoint
CREATE INDEX "network_publishing_delegations_status_idx" ON "network_publishing_delegations" USING btree ("status","granted_at");--> statement-breakpoint
CREATE UNIQUE INDEX "platform_owner_one_open_uq" ON "platform_owner_designations" USING btree ((1)) WHERE "platform_owner_designations"."ended_at" IS NULL;--> statement-breakpoint
ALTER TABLE "network_official_publications" ADD CONSTRAINT "network_official_publications_delegation_id_network_publishing_delegations_id_fk" FOREIGN KEY ("delegation_id") REFERENCES "public"."network_publishing_delegations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "network_official_publications" ADD CONSTRAINT "network_official_publications_authority_valid" CHECK ("network_official_publications"."authority_basis" IS NULL OR "network_official_publications"."authority_basis" IN ('owner','delegation'));
--> statement-breakpoint
-- MEDIA-01-RBAC-01. Owner D1 (resolved): official direct publishing belongs ONLY to the verified platform owner and to explicitly delegated
-- publishers. Administrative, moderation, support, technical and financial privileges confer none. Hand-written guards follow.
--
-- 1. platform_owner_designations: the single trusted ownership source. INSERT is possible only for an ACTIVE platform admin account; the application
--    runtime role holds SELECT only (runtime-role manifest), so ownership is changed only by the migrator through the documented runbook.
CREATE OR REPLACE FUNCTION platform_owner_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'platform owner designations are never deleted' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.ended_at IS NOT NULL THEN
      RAISE EXCEPTION 'a designation is created open' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM users u WHERE u.id = NEW.user_id AND u.status = 'active' AND u.platform_role = 'admin') THEN
      RAISE EXCEPTION 'the platform owner must be an active platform administrator account' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.ended_at IS NOT NULL OR NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.designated_at IS DISTINCT FROM OLD.designated_at OR NEW.designation_reference IS DISTINCT FROM OLD.designation_reference
     OR NEW.ended_at IS NULL THEN
    RAISE EXCEPTION 'a platform owner designation can only be ended, once' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END
$fn$;
--> statement-breakpoint
CREATE TRIGGER platform_owner_guard_trg BEFORE INSERT OR UPDATE OR DELETE ON platform_owner_designations
  FOR EACH ROW EXECUTE FUNCTION platform_owner_guard();
--> statement-breakpoint
CREATE TRIGGER platform_owner_no_truncate BEFORE TRUNCATE ON platform_owner_designations
  FOR EACH STATEMENT EXECUTE FUNCTION network_truncate_denied();
--> statement-breakpoint
ALTER TABLE platform_owner_designations ENABLE ALWAYS TRIGGER platform_owner_guard_trg;
--> statement-breakpoint
ALTER TABLE platform_owner_designations ENABLE ALWAYS TRIGGER platform_owner_no_truncate;
--> statement-breakpoint
-- 2. network_publishing_delegations: only the verified owner may create or change a delegation (the row records the owner as updated_by_user_id and
--    the guard checks that account against the open designation); the grantee must be a platform staff account and never the owner; revocation is terminal.
CREATE OR REPLACE FUNCTION network_publishing_delegation_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'publishing delegations are never deleted' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM platform_owner_designations d JOIN users u ON u.id = d.user_id
                  WHERE d.ended_at IS NULL AND d.user_id = NEW.updated_by_user_id AND u.status = 'active' AND u.platform_role = 'admin') THEN
    RAISE EXCEPTION 'only the verified platform owner can grant or change official publishing authority' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'active' OR NEW.granted_by_user_id <> NEW.updated_by_user_id THEN
      RAISE EXCEPTION 'a delegation is created active by the owner' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM users u WHERE u.id = NEW.grantee_user_id AND u.status = 'active' AND u.platform_role IS NOT NULL) THEN
      RAISE EXCEPTION 'the grantee must be an active platform staff account' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF NEW.grantee_user_id = NEW.granted_by_user_id THEN
      RAISE EXCEPTION 'the owner does not delegate to themselves' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.status = 'revoked' THEN
    RAISE EXCEPTION 'a revoked delegation is final; grant a new one' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.grantee_user_id IS DISTINCT FROM OLD.grantee_user_id
     OR NEW.granted_by_user_id IS DISTINCT FROM OLD.granted_by_user_id OR NEW.granted_at IS DISTINCT FROM OLD.granted_at
     OR NEW.audit_ref IS DISTINCT FROM OLD.audit_ref THEN
    RAISE EXCEPTION 'delegation identity is immutable' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END
$fn$;
--> statement-breakpoint
CREATE TRIGGER network_publishing_delegation_guard_trg BEFORE INSERT OR UPDATE OR DELETE ON network_publishing_delegations
  FOR EACH ROW EXECUTE FUNCTION network_publishing_delegation_guard();
--> statement-breakpoint
CREATE TRIGGER network_publishing_delegations_no_truncate BEFORE TRUNCATE ON network_publishing_delegations
  FOR EACH STATEMENT EXECUTE FUNCTION network_truncate_denied();
--> statement-breakpoint
ALTER TABLE network_publishing_delegations ENABLE ALWAYS TRIGGER network_publishing_delegation_guard_trg;
--> statement-breakpoint
ALTER TABLE network_publishing_delegations ENABLE ALWAYS TRIGGER network_publishing_delegations_no_truncate;
--> statement-breakpoint
-- 3. The direct-publication evidence is now bound to an AUTHORIZED actor at the moment of insert (row locks serialize it with revocation):
--    the verified owner, or the holder of an active, unexpired delegation that includes direct publishing. The 0162 rule "platform admin role" is
--    removed: the administrator role alone no longer suffices. Everything else in 0162 (append-only, digest and revision binding, author-only) stays.
CREATE OR REPLACE FUNCTION network_official_publication_check() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE rev network_post_revisions%ROWTYPE; post network_posts%ROWTYPE; deleg network_publishing_delegations%ROWTYPE;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'network official publications are append-only' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  SELECT * INTO rev FROM network_post_revisions WHERE id = NEW.revision_id;
  SELECT * INTO post FROM network_posts WHERE id = NEW.post_id;
  IF rev.id IS NULL OR post.id IS NULL OR rev.post_id <> post.id OR post.content_class <> 'official'
     OR rev.content_digest <> NEW.content_digest OR rev.status <> 'submitted' THEN
    RAISE EXCEPTION 'an official publication must match a submitted revision of an official post and its digest' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW.publisher_user_id <> post.author_user_id OR rev.created_by <> NEW.publisher_user_id THEN
    RAISE EXCEPTION 'only the author of an official post can publish it directly' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW.authority_basis = 'owner' AND NEW.delegation_id IS NULL THEN
    IF NOT EXISTS (SELECT 1 FROM platform_owner_designations d JOIN users u ON u.id = d.user_id
                    WHERE d.ended_at IS NULL AND d.user_id = NEW.publisher_user_id AND u.status = 'active' AND u.platform_role = 'admin' FOR SHARE OF d) THEN
      RAISE EXCEPTION 'direct official publication needs the verified platform owner' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  ELSIF NEW.authority_basis = 'delegation' AND NEW.delegation_id IS NOT NULL THEN
    SELECT * INTO deleg FROM network_publishing_delegations WHERE id = NEW.delegation_id FOR SHARE;
    IF deleg.id IS NULL OR deleg.grantee_user_id <> NEW.publisher_user_id OR deleg.status <> 'active'
       OR NOT deleg.can_publish_direct OR NOT deleg.can_author OR (deleg.expires_at IS NOT NULL AND deleg.expires_at <= now())
       OR NOT EXISTS (SELECT 1 FROM users u WHERE u.id = NEW.publisher_user_id AND u.status = 'active' AND u.platform_role IS NOT NULL) THEN
      RAISE EXCEPTION 'direct official publication needs an active Owner delegation that includes direct publishing' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  ELSE
    RAISE EXCEPTION 'direct official publication evidence must name its authority' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END
$fn$;
