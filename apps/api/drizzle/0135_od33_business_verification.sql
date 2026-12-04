CREATE TABLE "business_verification_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"decision" text NOT NULL,
	"previous_state" text NOT NULL,
	"new_state" text NOT NULL,
	"actor_kind" text NOT NULL,
	"actor_user_id" uuid,
	"reason_code" text,
	"reason_note" text,
	"evidence_refs" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"review_due_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "business_verification_events_decision_check" CHECK ("business_verification_events"."decision" IN ('submit','start_review','request_more_information','verify','reject','restrict','revoke','reopen','expire')),
	CONSTRAINT "business_verification_events_actor_check" CHECK ("business_verification_events"."actor_kind" IN ('business','platform_admin','system')),
	CONSTRAINT "business_verification_events_actor_user" CHECK (("business_verification_events"."actor_kind" = 'system') = ("business_verification_events"."actor_user_id" IS NULL)),
	CONSTRAINT "business_verification_events_evidence_array" CHECK (jsonb_typeof("business_verification_events"."evidence_refs") = 'array' AND jsonb_array_length("business_verification_events"."evidence_refs") <= 50),
	CONSTRAINT "business_verification_events_judge" CHECK ("business_verification_events"."decision" IN ('submit') OR "business_verification_events"."actor_kind" <> 'business'),
	CONSTRAINT "business_verification_events_note_len" CHECK ("business_verification_events"."reason_note" IS NULL OR char_length("business_verification_events"."reason_note") <= 500)
);
--> statement-breakpoint
CREATE TABLE "business_verification_evidence" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"document_type" text NOT NULL,
	"country_code" text,
	"storage_key" text NOT NULL,
	"content_type" text NOT NULL,
	"byte_size" integer NOT NULL,
	"sha256" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ready_at" timestamp with time zone,
	"removed_at" timestamp with time zone,
	CONSTRAINT "business_verification_evidence_type_check" CHECK ("business_verification_evidence"."document_type" IN ('registration_certificate','operating_location_proof','representative_authorisation','identity_document','other')),
	CONSTRAINT "business_verification_evidence_status_check" CHECK ("business_verification_evidence"."status" IN ('pending','ready','removed')),
	CONSTRAINT "business_verification_evidence_content_check" CHECK ("business_verification_evidence"."content_type" IN ('application/pdf','image/png','image/jpeg','image/webp')),
	CONSTRAINT "business_verification_evidence_size_check" CHECK ("business_verification_evidence"."byte_size" BETWEEN 1 AND 10485760),
	CONSTRAINT "business_verification_evidence_sha_check" CHECK ("business_verification_evidence"."sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "business_verification_evidence_country_check" CHECK ("business_verification_evidence"."country_code" IS NULL OR "business_verification_evidence"."country_code" ~ '^[A-Z]{2}$'),
	CONSTRAINT "business_verification_evidence_ready_stamp" CHECK (("business_verification_evidence"."status" = 'ready') = ("business_verification_evidence"."ready_at" IS NOT NULL) OR "business_verification_evidence"."status" = 'removed')
);
--> statement-breakpoint
CREATE TABLE "business_verifications" (
	"business_id" uuid PRIMARY KEY NOT NULL,
	"state" text DEFAULT 'unverified' NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"entity_type" text,
	"country_code" text,
	"verified_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"review_due_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "business_verifications_state_check" CHECK ("business_verifications"."state" IN ('unverified','pending','under_review','verified','restricted','rejected','revoked')),
	CONSTRAINT "business_verifications_entity_check" CHECK ("business_verifications"."entity_type" IS NULL OR "business_verifications"."entity_type" IN ('registered_company','sole_trader','nonprofit')),
	CONSTRAINT "business_verifications_country_check" CHECK ("business_verifications"."country_code" IS NULL OR "business_verifications"."country_code" ~ '^[A-Z]{2}$'),
	CONSTRAINT "business_verifications_verified_stamp" CHECK ("business_verifications"."state" <> 'verified' OR "business_verifications"."verified_at" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "business_verification_events" ADD CONSTRAINT "business_verification_events_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_verification_events" ADD CONSTRAINT "business_verification_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_verification_evidence" ADD CONSTRAINT "business_verification_evidence_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_verification_evidence" ADD CONSTRAINT "business_verification_evidence_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_verifications" ADD CONSTRAINT "business_verifications_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "business_verification_events_business_idx" ON "business_verification_events" USING btree ("business_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "business_verification_evidence_storage_key_uq" ON "business_verification_evidence" USING btree ("storage_key");--> statement-breakpoint
CREATE INDEX "business_verification_evidence_business_idx" ON "business_verification_evidence" USING btree ("business_id");--> statement-breakpoint
CREATE INDEX "business_verifications_state_idx" ON "business_verifications" USING btree ("state");--> statement-breakpoint
CREATE INDEX "business_verifications_expiry_idx" ON "business_verifications" USING btree ("expires_at") WHERE "business_verifications"."state" = 'verified';--> statement-breakpoint
-- OD-33 guards. Same transition table as business-verification/verification-lifecycle.ts (a unit test pins the two together).
CREATE FUNCTION business_verification_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'business_verifications rows are never deleted or truncated';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.state <> 'unverified' OR NEW.version <> 0 THEN
      RAISE EXCEPTION 'a verification record always starts unverified at version 0';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.business_id <> OLD.business_id THEN
    RAISE EXCEPTION 'business_verifications.business_id is immutable';
  END IF;
  IF NEW.state = OLD.state AND NEW.version <> OLD.version THEN
    RAISE EXCEPTION 'the verification version only advances together with a state change';
  END IF;
  IF NEW.state <> OLD.state THEN
    IF NEW.version <> OLD.version + 1 THEN
      RAISE EXCEPTION 'a verification state change must advance the version by one';
    END IF;
    IF NOT ((OLD.state, NEW.state) IN (
      ('unverified','pending'), ('rejected','pending'), ('revoked','pending'),
      ('pending','under_review'), ('under_review','pending'),
      ('under_review','verified'), ('under_review','rejected'),
      ('verified','restricted'),
      ('verified','revoked'), ('restricted','revoked'), ('under_review','revoked'),
      ('verified','under_review'), ('restricted','under_review')
    )) THEN
      RAISE EXCEPTION 'verification transition % -> % is not allowed (restoration needs an administrative review)', OLD.state, NEW.state;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER business_verifications_guard_trg BEFORE INSERT OR UPDATE OR DELETE ON business_verifications FOR EACH ROW EXECUTE FUNCTION business_verification_guard();
--> statement-breakpoint
CREATE TRIGGER business_verifications_no_truncate BEFORE TRUNCATE ON business_verifications FOR EACH STATEMENT EXECUTE FUNCTION business_verification_guard();
--> statement-breakpoint
CREATE FUNCTION business_verification_events_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'business_verification_events is append-only: rows are never updated, deleted or truncated';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER business_verification_events_guard_trg BEFORE UPDATE OR DELETE ON business_verification_events FOR EACH ROW EXECUTE FUNCTION business_verification_events_guard();
--> statement-breakpoint
CREATE TRIGGER business_verification_events_no_truncate BEFORE TRUNCATE ON business_verification_events FOR EACH STATEMENT EXECUTE FUNCTION business_verification_events_guard();
--> statement-breakpoint
CREATE FUNCTION business_verification_evidence_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'business_verification_evidence rows are never deleted or truncated (remove instead)';
  END IF;
  IF NEW.id <> OLD.id OR NEW.business_id <> OLD.business_id OR NEW.document_type <> OLD.document_type OR NEW.storage_key <> OLD.storage_key
     OR NEW.content_type <> OLD.content_type OR NEW.byte_size <> OLD.byte_size OR NEW.sha256 <> OLD.sha256 OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.country_code IS DISTINCT FROM OLD.country_code THEN
    RAISE EXCEPTION 'business_verification_evidence content and ownership are immutable';
  END IF;
  IF OLD.status = 'removed' AND NEW.status <> 'removed' THEN
    RAISE EXCEPTION 'removed evidence cannot be revived';
  END IF;
  IF OLD.status = 'ready' AND NEW.status = 'pending' THEN
    RAISE EXCEPTION 'ready evidence cannot return to pending';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER business_verification_evidence_guard_trg BEFORE UPDATE OR DELETE ON business_verification_evidence FOR EACH ROW EXECUTE FUNCTION business_verification_evidence_guard();
--> statement-breakpoint
CREATE TRIGGER business_verification_evidence_no_truncate BEFORE TRUNCATE ON business_verification_evidence FOR EACH STATEMENT EXECUTE FUNCTION business_verification_evidence_guard();
--> statement-breakpoint
ALTER TABLE business_verifications ENABLE ALWAYS TRIGGER business_verifications_guard_trg;
--> statement-breakpoint
ALTER TABLE business_verifications ENABLE ALWAYS TRIGGER business_verifications_no_truncate;
--> statement-breakpoint
ALTER TABLE business_verification_events ENABLE ALWAYS TRIGGER business_verification_events_guard_trg;
--> statement-breakpoint
ALTER TABLE business_verification_events ENABLE ALWAYS TRIGGER business_verification_events_no_truncate;
--> statement-breakpoint
ALTER TABLE business_verification_evidence ENABLE ALWAYS TRIGGER business_verification_evidence_guard_trg;
--> statement-breakpoint
ALTER TABLE business_verification_evidence ENABLE ALWAYS TRIGGER business_verification_evidence_no_truncate;
