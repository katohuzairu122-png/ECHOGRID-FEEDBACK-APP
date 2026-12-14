CREATE TABLE "network_official_attachments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "revision_id" uuid NOT NULL CONSTRAINT "official_attachment_revision_fk" REFERENCES "network_post_revisions"("id") ON DELETE restrict,
  "input_id" uuid NOT NULL CONSTRAINT "official_attachment_input_fk" REFERENCES "network_official_media"("id") ON DELETE restrict,
  "checksum" text NOT NULL,
  "content_type" text NOT NULL,
  "byte_size" integer NOT NULL,
  "duration_ms" integer,
  "policy_version" text NOT NULL,
  "stored_at" timestamp with time zone,
  "detached_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "network_official_attachments_hash_check" CHECK ("checksum" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "network_official_attachments_media_check" CHECK (("content_type" IN ('image/png','image/jpeg','image/webp') AND "byte_size" BETWEEN 1 AND 3145728 AND "duration_ms" IS NULL) OR ("content_type" = 'video/mp4' AND "byte_size" BETWEEN 1 AND 5242880 AND "duration_ms" IS NOT NULL AND "duration_ms" BETWEEN 1 AND 10000)),
  CONSTRAINT "network_official_attachments_policy_check" CHECK (char_length(btrim("policy_version")) BETWEEN 1 AND 128)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "network_official_attachments_selected_uq" ON "network_official_attachments" ("revision_id") WHERE "detached_at" IS NULL;
--> statement-breakpoint
CREATE FUNCTION network_official_attachment_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE target_post uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'official attachment evidence is retained'; END IF;
  SELECT post_id INTO target_post FROM network_post_revisions WHERE id=NEW.revision_id;
  PERFORM 1 FROM network_posts WHERE id=target_post AND content_class='official' AND state IN ('unpublished','published') FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'official attachment requires editable official post'; END IF;
  PERFORM 1 FROM network_post_revisions r JOIN network_official_media m ON m.id=NEW.input_id
    WHERE r.id=NEW.revision_id AND r.status='draft' AND r.post_id=target_post
      AND m.revision_id=r.id AND m.author_user_id=r.created_by AND m.content_digest=r.content_digest
      AND m.content_type=NEW.content_type FOR UPDATE OF r;
  IF NOT FOUND THEN RAISE EXCEPTION 'official attachment requires current own draft evidence'; END IF;
  IF TG_OP='INSERT' THEN
    IF NEW.stored_at IS NOT NULL OR NEW.detached_at IS NOT NULL THEN RAISE EXCEPTION 'attachment must begin as a reservation'; END IF;
  ELSE
    IF ROW(NEW.id,NEW.revision_id,NEW.input_id,NEW.checksum,NEW.content_type,NEW.byte_size,NEW.duration_ms,NEW.policy_version,NEW.created_at)
      IS DISTINCT FROM ROW(OLD.id,OLD.revision_id,OLD.input_id,OLD.checksum,OLD.content_type,OLD.byte_size,OLD.duration_ms,OLD.policy_version,OLD.created_at)
      OR OLD.detached_at IS NOT NULL
      OR NOT ((OLD.stored_at IS NULL AND NEW.stored_at IS NOT NULL AND NEW.detached_at IS NULL)
           OR (NEW.stored_at IS NOT DISTINCT FROM OLD.stored_at AND NEW.detached_at IS NOT NULL))
      THEN RAISE EXCEPTION 'invalid official attachment transition'; END IF;
  END IF;
  RETURN NEW;
END
$fn$;
--> statement-breakpoint
CREATE TRIGGER network_official_attachment_guard_trg BEFORE INSERT OR UPDATE OR DELETE ON network_official_attachments FOR EACH ROW EXECUTE FUNCTION network_official_attachment_guard();
--> statement-breakpoint
ALTER TABLE network_official_attachments ENABLE ALWAYS TRIGGER network_official_attachment_guard_trg;
--> statement-breakpoint
CREATE TRIGGER network_official_attachment_no_truncate BEFORE TRUNCATE ON network_official_attachments FOR EACH STATEMENT EXECUTE FUNCTION network_truncate_denied();
--> statement-breakpoint
ALTER TABLE network_official_attachments ENABLE ALWAYS TRIGGER network_official_attachment_no_truncate;
--> statement-breakpoint
CREATE FUNCTION network_official_attachment_revision_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF OLD.status='draft' AND EXISTS (
    SELECT 1 FROM network_official_attachments a JOIN network_official_media m ON m.id=a.input_id
      WHERE a.revision_id=OLD.id AND a.detached_at IS NULL
        AND (NEW.content_digest IS DISTINCT FROM m.content_digest OR
             (NEW.status <> 'draft' AND a.stored_at IS NULL))
  ) THEN RAISE EXCEPTION 'remove stale attachment or finish media storage before editing or submitting'; END IF;
  RETURN NEW;
END
$fn$;
--> statement-breakpoint
CREATE TRIGGER network_official_attachment_revision_guard_trg BEFORE UPDATE ON network_post_revisions FOR EACH ROW EXECUTE FUNCTION network_official_attachment_revision_guard();
--> statement-breakpoint
ALTER TABLE network_post_revisions ENABLE ALWAYS TRIGGER network_official_attachment_revision_guard_trg;
