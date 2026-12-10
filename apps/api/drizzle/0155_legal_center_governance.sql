-- LEGAL-CENTER-01A: legal document governance. Additive only. Nothing here is legally effective until a version has been
-- approved by a platform admin other than its author and published by a platform admin other than its author.
CREATE TABLE "legal_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "legal_documents_slug_valid" CHECK ("legal_documents"."slug" IN ('terms-of-service','privacy-policy','cookie-notice','loyalty-rewards-terms','community-participation-terms','community-standards','business-services-agreement','b2b-participation-terms','survey-research-terms','messaging-policy','data-processing-agreement','moderation-appeals-policy','international-addenda','legal-contact-notices'))
);
--> statement-breakpoint
CREATE TABLE "legal_document_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"jurisdiction" text DEFAULT 'GLOBAL' NOT NULL,
	"version_no" integer NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"content_digest" text NOT NULL,
	"effective_date" date,
	"legal_review_reference" text,
	"translation_status" text DEFAULT 'not_applicable' NOT NULL,
	"governing_locale" text,
	"author_user_id" uuid NOT NULL,
	"submitted_at" timestamp with time zone,
	"approved_at" timestamp with time zone,
	"approved_by" uuid,
	"published_at" timestamp with time zone,
	"published_by" uuid,
	"superseded_at" timestamp with time zone,
	"superseded_by_version_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "legal_versions_locale" CHECK ("legal_document_versions"."locale" IN ('en','fr','es','ar')),
	CONSTRAINT "legal_versions_jurisdiction" CHECK ("legal_document_versions"."jurisdiction" ~ '^(GLOBAL|[A-Z]{2}(-[A-Z0-9]{1,3})?)$'),
	CONSTRAINT "legal_versions_no_positive" CHECK ("legal_document_versions"."version_no" >= 1),
	CONSTRAINT "legal_versions_status_valid" CHECK ("legal_document_versions"."status" IN ('draft','in_review','approved','published','superseded')),
	CONSTRAINT "legal_versions_title_length" CHECK (char_length("legal_document_versions"."title") BETWEEN 1 AND 200),
	CONSTRAINT "legal_versions_body_nonempty" CHECK (char_length(btrim("legal_document_versions"."body")) >= 1),
	CONSTRAINT "legal_versions_digest_format" CHECK ("legal_document_versions"."content_digest" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "legal_versions_translation_valid" CHECK ("legal_document_versions"."translation_status" IN ('not_applicable','draft','in_review','approved')),
	CONSTRAINT "legal_versions_governing_locale" CHECK ("legal_document_versions"."governing_locale" IS NULL OR "legal_document_versions"."governing_locale" IN ('en','fr','es','ar')),
	CONSTRAINT "legal_versions_review_reference_length" CHECK ("legal_document_versions"."legal_review_reference" IS NULL OR char_length("legal_document_versions"."legal_review_reference") BETWEEN 1 AND 200),
	CONSTRAINT "legal_versions_submitted_evidence" CHECK (("legal_document_versions"."status" = 'draft') OR "legal_document_versions"."submitted_at" IS NOT NULL),
	CONSTRAINT "legal_versions_approval_evidence" CHECK ("legal_document_versions"."status" NOT IN ('approved','published','superseded') OR ("legal_document_versions"."approved_at" IS NOT NULL AND "legal_document_versions"."approved_by" IS NOT NULL)),
	CONSTRAINT "legal_versions_publication_evidence" CHECK ("legal_document_versions"."status" NOT IN ('published','superseded') OR ("legal_document_versions"."published_at" IS NOT NULL AND "legal_document_versions"."published_by" IS NOT NULL AND "legal_document_versions"."effective_date" IS NOT NULL)),
	CONSTRAINT "legal_versions_superseded_evidence" CHECK (("legal_document_versions"."status" = 'superseded') = ("legal_document_versions"."superseded_at" IS NOT NULL)),
	CONSTRAINT "legal_versions_approver_not_author" CHECK ("legal_document_versions"."approved_by" IS NULL OR "legal_document_versions"."approved_by" <> "legal_document_versions"."author_user_id"),
	CONSTRAINT "legal_versions_publisher_not_author" CHECK ("legal_document_versions"."published_by" IS NULL OR "legal_document_versions"."published_by" <> "legal_document_versions"."author_user_id")
);
--> statement-breakpoint
CREATE TABLE "legal_document_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version_id" uuid NOT NULL,
	"event" text NOT NULL,
	"actor_user_id" uuid NOT NULL,
	"details" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "legal_events_event_valid" CHECK ("legal_document_events"."event" IN ('created','edited','submitted','returned','approved','published','superseded','translation_status_changed'))
);
--> statement-breakpoint
ALTER TABLE "legal_document_versions" ADD CONSTRAINT "legal_document_versions_document_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."legal_documents"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "legal_document_versions" ADD CONSTRAINT "legal_document_versions_author_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "legal_document_versions" ADD CONSTRAINT "legal_document_versions_approved_by_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "legal_document_versions" ADD CONSTRAINT "legal_document_versions_published_by_fk" FOREIGN KEY ("published_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "legal_document_versions" ADD CONSTRAINT "legal_document_versions_superseded_by_fk" FOREIGN KEY ("superseded_by_version_id") REFERENCES "public"."legal_document_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "legal_document_events" ADD CONSTRAINT "legal_document_events_version_fk" FOREIGN KEY ("version_id") REFERENCES "public"."legal_document_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "legal_document_events" ADD CONSTRAINT "legal_document_events_actor_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "legal_documents_slug_uq" ON "legal_documents" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "legal_versions_no_uq" ON "legal_document_versions" USING btree ("document_id","locale","jurisdiction","version_no");--> statement-breakpoint
CREATE UNIQUE INDEX "legal_versions_one_published_uq" ON "legal_document_versions" USING btree ("document_id","locale","jurisdiction") WHERE "legal_document_versions"."status" = 'published';--> statement-breakpoint
CREATE UNIQUE INDEX "legal_versions_one_open_uq" ON "legal_document_versions" USING btree ("document_id","locale","jurisdiction") WHERE "legal_document_versions"."status" IN ('draft','in_review','approved');--> statement-breakpoint
CREATE INDEX "legal_versions_queue_idx" ON "legal_document_versions" USING btree ("status","submitted_at");--> statement-breakpoint
CREATE INDEX "legal_events_version_idx" ON "legal_document_events" USING btree ("version_id","created_at");--> statement-breakpoint
INSERT INTO "legal_documents" ("slug") VALUES ('terms-of-service'),('privacy-policy'),('cookie-notice'),('loyalty-rewards-terms'),('community-participation-terms'),('community-standards'),('business-services-agreement'),('b2b-participation-terms'),('survey-research-terms'),('messaging-policy'),('data-processing-agreement'),('moderation-appeals-policy'),('international-addenda'),('legal-contact-notices');--> statement-breakpoint
-- Guards fire for every database role. Content is mutable only while a version is a draft; a published version is immutable;
-- transitions follow draft -> in_review -> approved -> published -> superseded (in_review may be returned to draft).
CREATE OR REPLACE FUNCTION legal_version_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'legal document versions are never deleted' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'draft' THEN
      RAISE EXCEPTION 'a legal document version starts as a draft' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.document_id IS DISTINCT FROM OLD.document_id OR NEW.locale IS DISTINCT FROM OLD.locale
     OR NEW.jurisdiction IS DISTINCT FROM OLD.jurisdiction OR NEW.version_no IS DISTINCT FROM OLD.version_no
     OR NEW.author_user_id IS DISTINCT FROM OLD.author_user_id OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'legal version identity is immutable' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF OLD.status <> 'draft' AND (NEW.title IS DISTINCT FROM OLD.title OR NEW.body IS DISTINCT FROM OLD.body
     OR NEW.content_digest IS DISTINCT FROM OLD.content_digest) THEN
    RAISE EXCEPTION 'submitted legal text is immutable' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF OLD.status IN ('published','superseded') AND (NEW.effective_date IS DISTINCT FROM OLD.effective_date
     OR NEW.approved_by IS DISTINCT FROM OLD.approved_by OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
     OR NEW.published_by IS DISTINCT FROM OLD.published_by OR NEW.published_at IS DISTINCT FROM OLD.published_at
     OR NEW.legal_review_reference IS DISTINCT FROM OLD.legal_review_reference
     OR NEW.governing_locale IS DISTINCT FROM OLD.governing_locale) THEN
    RAISE EXCEPTION 'a published legal version is immutable' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW.status <> OLD.status AND NOT (
       (OLD.status = 'draft' AND NEW.status = 'in_review')
    OR (OLD.status = 'in_review' AND NEW.status IN ('draft','approved'))
    OR (OLD.status = 'approved' AND NEW.status = 'published')
    OR (OLD.status = 'published' AND NEW.status = 'superseded')) THEN
    RAISE EXCEPTION 'illegal legal version transition % -> %', OLD.status, NEW.status USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF OLD.status = 'superseded' AND ROW(NEW.*) IS DISTINCT FROM ROW(OLD.*) THEN
    RAISE EXCEPTION 'a superseded legal version is final' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END
$fn$;
--> statement-breakpoint
CREATE TRIGGER legal_version_guard_trg BEFORE INSERT OR UPDATE OR DELETE ON legal_document_versions
  FOR EACH ROW EXECUTE FUNCTION legal_version_guard();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION legal_event_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  RAISE EXCEPTION 'legal document events are append-only' USING ERRCODE = 'integrity_constraint_violation';
END
$fn$;
--> statement-breakpoint
CREATE TRIGGER legal_event_guard_trg BEFORE UPDATE OR DELETE ON legal_document_events
  FOR EACH ROW EXECUTE FUNCTION legal_event_guard();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION legal_documents_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  RAISE EXCEPTION 'legal documents are fixed and never changed or deleted' USING ERRCODE = 'integrity_constraint_violation';
END
$fn$;
--> statement-breakpoint
CREATE TRIGGER legal_documents_guard_trg BEFORE UPDATE OR DELETE ON legal_documents
  FOR EACH ROW EXECUTE FUNCTION legal_documents_guard();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION legal_truncate_denied() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  RAISE EXCEPTION 'LEGAL_TRUNCATE_DENIED (%)', TG_TABLE_NAME USING ERRCODE = 'integrity_constraint_violation';
END
$fn$;
--> statement-breakpoint
CREATE TRIGGER legal_documents_no_truncate BEFORE TRUNCATE ON legal_documents FOR EACH STATEMENT EXECUTE FUNCTION legal_truncate_denied();
--> statement-breakpoint
CREATE TRIGGER legal_document_versions_no_truncate BEFORE TRUNCATE ON legal_document_versions FOR EACH STATEMENT EXECUTE FUNCTION legal_truncate_denied();
--> statement-breakpoint
CREATE TRIGGER legal_document_events_no_truncate BEFORE TRUNCATE ON legal_document_events FOR EACH STATEMENT EXECUTE FUNCTION legal_truncate_denied();
--> statement-breakpoint
ALTER TABLE legal_document_versions ENABLE ALWAYS TRIGGER legal_version_guard_trg;
--> statement-breakpoint
ALTER TABLE legal_document_versions ENABLE ALWAYS TRIGGER legal_document_versions_no_truncate;
--> statement-breakpoint
ALTER TABLE legal_document_events ENABLE ALWAYS TRIGGER legal_event_guard_trg;
--> statement-breakpoint
ALTER TABLE legal_document_events ENABLE ALWAYS TRIGGER legal_document_events_no_truncate;
--> statement-breakpoint
ALTER TABLE legal_documents ENABLE ALWAYS TRIGGER legal_documents_guard_trg;
--> statement-breakpoint
ALTER TABLE legal_documents ENABLE ALWAYS TRIGGER legal_documents_no_truncate;
