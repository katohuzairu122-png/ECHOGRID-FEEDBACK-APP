CREATE TABLE "tcsa_discovery_preferences" (
	"customer_id" uuid PRIMARY KEY NOT NULL,
	"discover_community" boolean DEFAULT false NOT NULL,
	"discover_network" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tcsa_publication_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"publication_id" uuid NOT NULL,
	"business_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"reviewer_id" uuid,
	"outcome" text NOT NULL,
	"reason_code" text,
	"evidence" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tcsa_publication_reviews_kind_valid" CHECK ("tcsa_publication_reviews"."kind" IN ('screening','approval','rejection','suspension')),
	CONSTRAINT "tcsa_publication_reviews_reviewer_shape" CHECK (("tcsa_publication_reviews"."kind" = 'screening') = ("tcsa_publication_reviews"."reviewer_id" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "tcsa_publications" DROP CONSTRAINT "tcsa_publications_status_valid";--> statement-breakpoint
ALTER TABLE "tcsa_discovery_preferences" ADD CONSTRAINT "tcsa_discovery_preferences_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tcsa_publication_reviews" ADD CONSTRAINT "tcsa_publication_reviews_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tcsa_publication_reviews" ADD CONSTRAINT "tcsa_publication_reviews_reviewer_id_users_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tcsa_publication_reviews" ADD CONSTRAINT "tcsa_publication_reviews_publication_tenant_fk" FOREIGN KEY ("publication_id","business_id") REFERENCES "public"."tcsa_publications"("id","business_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tcsa_publication_reviews_reviewer_uq" ON "tcsa_publication_reviews" USING btree ("publication_id","reviewer_id") WHERE "tcsa_publication_reviews"."reviewer_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "tcsa_publication_reviews_publication_idx" ON "tcsa_publication_reviews" USING btree ("publication_id","created_at");--> statement-breakpoint
ALTER TABLE "tcsa_publications" ADD CONSTRAINT "tcsa_publications_status_valid" CHECK ("tcsa_publications"."status" IN ('draft','pending_screening','pending_review','approved','active','suspended','expired','rejected','closed'));--> statement-breakpoint
CREATE TRIGGER tcsa_publication_reviews_append_only BEFORE UPDATE OR DELETE ON tcsa_publication_reviews FOR EACH ROW EXECUTE FUNCTION tcsa_append_only();
--> statement-breakpoint
CREATE TRIGGER tcsa_publication_reviews_no_truncate BEFORE TRUNCATE ON tcsa_publication_reviews FOR EACH STATEMENT EXECUTE FUNCTION tcsa_truncate_denied();
--> statement-breakpoint
ALTER TABLE tcsa_publication_reviews ENABLE ALWAYS TRIGGER tcsa_publication_reviews_no_truncate;
--> statement-breakpoint
CREATE TRIGGER tcsa_discovery_preferences_no_truncate BEFORE TRUNCATE ON tcsa_discovery_preferences FOR EACH STATEMENT EXECUTE FUNCTION tcsa_truncate_denied();
--> statement-breakpoint
ALTER TABLE tcsa_discovery_preferences ENABLE ALWAYS TRIGGER tcsa_discovery_preferences_no_truncate;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION tcsa_publication_review_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.kind <> 'screening' AND EXISTS (SELECT 1 FROM tcsa_publications p WHERE p.id = NEW.publication_id AND p.created_by = NEW.reviewer_id) THEN
    RAISE EXCEPTION 'TCSA_REVIEW_SEPARATION: the publisher can never review its own publication';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER tcsa_publication_reviews_check_trg BEFORE INSERT ON tcsa_publication_reviews FOR EACH ROW EXECUTE FUNCTION tcsa_publication_review_check();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION tcsa_publication_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE approvals integer; rejected integer; screened integer;
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'TCSA_PUBLICATION_IMMUTABLE: delete is not allowed'; END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.business_id IS DISTINCT FROM OLD.business_id OR NEW.audience IS DISTINCT FROM OLD.audience
     OR NEW.segment_id IS DISTINCT FROM OLD.segment_id OR NEW.survey_id IS DISTINCT FROM OLD.survey_id OR NEW.template IS DISTINCT FROM OLD.template
     OR NEW.campaign_version IS DISTINCT FROM OLD.campaign_version OR NEW.terms IS DISTINCT FROM OLD.terms OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'TCSA_PUBLICATION_IMMUTABLE: only status and closed_at may change';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status IN ('closed','rejected','expired') THEN RAISE EXCEPTION 'TCSA_PUBLICATION_IMMUTABLE: a % publication stays %', OLD.status, OLD.status; END IF;
    IF OLD.status = 'suspended' AND NEW.status <> 'closed' THEN RAISE EXCEPTION 'TCSA_PUBLICATION_IMMUTABLE: a suspended publication can only be closed (publish a new version to relaunch)'; END IF;
    IF OLD.status = 'active' AND NEW.status IN ('draft','pending_screening','pending_review','approved') THEN RAISE EXCEPTION 'TCSA_PUBLICATION_IMMUTABLE: an active publication cannot go back to review'; END IF;
    IF NEW.audience = 'public' AND NEW.status IN ('approved','active') THEN RAISE EXCEPTION 'TCSA_AUDIENCE_DISABLED: the public audience is not authorized'; END IF;
    IF NEW.audience IN ('community','network') AND NEW.status IN ('approved','active') AND OLD.status NOT IN ('approved') THEN
      SELECT count(DISTINCT reviewer_id) INTO approvals FROM tcsa_publication_reviews WHERE publication_id = NEW.id AND kind = 'approval';
      SELECT count(*) INTO rejected FROM tcsa_publication_reviews WHERE publication_id = NEW.id AND kind IN ('rejection','suspension');
      SELECT count(*) INTO screened FROM tcsa_publication_reviews WHERE publication_id = NEW.id AND kind = 'screening' AND outcome = 'eligible';
      IF rejected > 0 THEN RAISE EXCEPTION 'TCSA_REVIEW_REQUIRED: a rejected or suspended publication cannot be released'; END IF;
      IF NEW.audience = 'network' AND (approvals < 2 OR screened < 1) THEN RAISE EXCEPTION 'TCSA_REVIEW_REQUIRED: a network publication needs a screening pass and two independent approvals'; END IF;
      IF NEW.audience = 'community' AND NOT (screened >= 1 OR approvals >= 2) THEN RAISE EXCEPTION 'TCSA_REVIEW_REQUIRED: a community publication needs a screening pass or two independent approvals'; END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION tcsa_publication_insert_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.audience IN ('community','network','public') AND NEW.status IN ('approved','active') THEN
    RAISE EXCEPTION 'TCSA_REVIEW_REQUIRED: this audience cannot be created live; it must pass screening and review first';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER tcsa_publications_insert_check_trg BEFORE INSERT ON tcsa_publications FOR EACH ROW EXECUTE FUNCTION tcsa_publication_insert_check();
