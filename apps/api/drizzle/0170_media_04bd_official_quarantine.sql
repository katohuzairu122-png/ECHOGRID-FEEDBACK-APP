CREATE TABLE "network_official_media" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "revision_id" uuid NOT NULL CONSTRAINT "network_official_media_revision_id_network_post_revisions_id_fk" REFERENCES "network_post_revisions"("id") ON DELETE restrict,
  "author_user_id" uuid NOT NULL CONSTRAINT "network_official_media_author_user_id_users_id_fk" REFERENCES "users"("id") ON DELETE restrict,
  "content_digest" text NOT NULL,
  "checksum" text NOT NULL,
  "content_type" text NOT NULL,
  "byte_size" integer NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "network_official_media_digest_check" CHECK ("content_digest" ~ '^[0-9a-f]{64}$' AND "checksum" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "network_official_media_type_size_check" CHECK (("content_type" IN ('image/png','image/jpeg','image/webp') AND "byte_size" BETWEEN 1 AND 3145728) OR ("content_type" = 'video/mp4' AND "byte_size" BETWEEN 1 AND 5242880))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "network_official_media_scope_uq" ON "network_official_media" USING btree ("revision_id","author_user_id","content_digest","checksum");
--> statement-breakpoint
CREATE FUNCTION network_official_media_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE
  target_post uuid;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'official quarantine evidence is immutable' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  SELECT post_id INTO target_post FROM network_post_revisions WHERE id = NEW.revision_id;
  -- Lock order matches the existing draft and publishing services: post, then revision.
  PERFORM 1 FROM network_posts p WHERE p.id = target_post AND p.content_class = 'official'
    AND p.author_user_id = NEW.author_user_id AND p.state IN ('unpublished','published') FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'official quarantine requires own editable official post' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  PERFORM 1 FROM network_post_revisions r WHERE r.id = NEW.revision_id AND r.post_id = target_post
    AND r.status = 'draft' AND r.created_by = NEW.author_user_id AND r.content_digest = NEW.content_digest FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'official quarantine requires current own draft digest' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END
$fn$;
--> statement-breakpoint
CREATE TRIGGER network_official_media_guard_trg BEFORE INSERT OR UPDATE OR DELETE ON network_official_media FOR EACH ROW EXECUTE FUNCTION network_official_media_guard();
--> statement-breakpoint
ALTER TABLE network_official_media ENABLE ALWAYS TRIGGER network_official_media_guard_trg;
--> statement-breakpoint
CREATE TRIGGER network_official_media_no_truncate BEFORE TRUNCATE ON network_official_media FOR EACH STATEMENT EXECUTE FUNCTION network_truncate_denied();
--> statement-breakpoint
ALTER TABLE network_official_media ENABLE ALWAYS TRIGGER network_official_media_no_truncate;
