CREATE TABLE network_official_media_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  revision_id uuid NOT NULL CONSTRAINT official_media_job_revision_fk REFERENCES network_post_revisions(id) ON DELETE restrict,
  input_id uuid NOT NULL CONSTRAINT official_media_job_input_fk REFERENCES network_official_media(id) ON DELETE restrict,
  state text DEFAULT 'VALIDATING' NOT NULL,
  attempts integer DEFAULT 0 NOT NULL,
  lease_id uuid, lease_until timestamptz, uploaded_at timestamptz,
  attachment_id uuid CONSTRAINT official_media_job_attachment_fk REFERENCES network_official_attachments(id) ON DELETE restrict,
  error_code text, cancelled_at timestamptz,
  created_at timestamptz DEFAULT now() NOT NULL, updated_at timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT official_media_job_state_check CHECK (state IN ('VALIDATING','UPLOADED','PROCESSING','MODERATION_PENDING','READY','REJECTED','FAILED')),
  CONSTRAINT official_media_job_attempt_check CHECK (attempts BETWEEN 0 AND 3),
  CONSTRAINT official_media_job_lease_check CHECK ((state IN ('PROCESSING','MODERATION_PENDING') AND lease_id IS NOT NULL AND lease_until IS NOT NULL) OR (state NOT IN ('PROCESSING','MODERATION_PENDING') AND lease_id IS NULL AND lease_until IS NULL)),
  CONSTRAINT official_media_job_result_check CHECK ((state='READY')=(attachment_id IS NOT NULL)),
  CONSTRAINT official_media_job_error_check CHECK ((state IN ('REJECTED','FAILED'))=(error_code IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX official_media_job_selected_uq ON network_official_media_jobs(revision_id) WHERE cancelled_at IS NULL;
--> statement-breakpoint
CREATE FUNCTION official_media_job_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE target_post uuid;
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'official media job evidence is retained'; END IF;
  SELECT post_id INTO target_post FROM network_post_revisions WHERE id=NEW.revision_id;
  PERFORM 1 FROM network_posts p WHERE p.id=target_post AND p.content_class='official' AND p.state IN ('unpublished','published') FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'media job requires editable official post'; END IF;
  PERFORM 1 FROM network_post_revisions r JOIN network_official_media m ON m.id=NEW.input_id
    WHERE r.id=NEW.revision_id AND r.status='draft' AND m.revision_id=r.id AND m.author_user_id=r.created_by AND m.content_digest=r.content_digest FOR UPDATE OF r;
  IF NOT FOUND THEN RAISE EXCEPTION 'media job requires current draft evidence'; END IF;
  IF TG_OP='INSERT' THEN
    IF NEW.state<>'VALIDATING' OR NEW.attempts<>0 OR NEW.uploaded_at IS NOT NULL OR NEW.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'invalid media job creation'; END IF;
  ELSE
    IF OLD.cancelled_at IS NOT NULL OR ROW(NEW.id,NEW.revision_id,NEW.input_id,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.revision_id,OLD.input_id,OLD.created_at)
      OR (OLD.uploaded_at IS NOT NULL AND NEW.uploaded_at IS DISTINCT FROM OLD.uploaded_at)
      OR (OLD.attachment_id IS NOT NULL AND NEW.attachment_id IS DISTINCT FROM OLD.attachment_id) THEN RAISE EXCEPTION 'media job evidence immutable'; END IF;
    IF NEW.cancelled_at IS NOT NULL THEN
      IF NEW.attempts<>OLD.attempts OR NEW.state IN ('PROCESSING','MODERATION_PENDING') THEN RAISE EXCEPTION 'invalid media job cancellation'; END IF;
    ELSIF NEW.state='PROCESSING' THEN
      IF NEW.uploaded_at IS NULL OR NEW.attempts<>OLD.attempts+1 OR NOT (OLD.state IN ('UPLOADED','FAILED') OR (OLD.state IN ('PROCESSING','MODERATION_PENDING') AND OLD.lease_until<=now())) THEN RAISE EXCEPTION 'invalid processing lease'; END IF;
    ELSIF NEW.attempts<>OLD.attempts OR NOT (
      (OLD.state='VALIDATING' AND NEW.state IN ('UPLOADED','FAILED'))
      OR (OLD.state='PROCESSING' AND NEW.state IN ('MODERATION_PENDING','FAILED','REJECTED'))
      OR (OLD.state='MODERATION_PENDING' AND NEW.state IN ('READY','FAILED','REJECTED'))
    ) THEN RAISE EXCEPTION 'invalid media job transition'; END IF;
    IF NEW.state='UPLOADED' AND NEW.uploaded_at IS NULL THEN RAISE EXCEPTION 'input storage not confirmed'; END IF;
    IF NEW.state='READY' AND NEW.cancelled_at IS NULL AND NOT EXISTS (
      SELECT 1 FROM network_official_attachments a WHERE a.id=NEW.attachment_id AND a.input_id=NEW.input_id AND a.revision_id=NEW.revision_id AND a.stored_at IS NOT NULL AND a.detached_at IS NULL
    ) THEN RAISE EXCEPTION 'media job requires exact stored screened attachment'; END IF;
  END IF;
  RETURN NEW;
END
$fn$;
--> statement-breakpoint
CREATE TRIGGER official_media_job_guard_trg BEFORE INSERT OR UPDATE OR DELETE ON network_official_media_jobs FOR EACH ROW EXECUTE FUNCTION official_media_job_guard();
--> statement-breakpoint
ALTER TABLE network_official_media_jobs ENABLE ALWAYS TRIGGER official_media_job_guard_trg;
--> statement-breakpoint
CREATE TRIGGER official_media_job_no_truncate BEFORE TRUNCATE ON network_official_media_jobs FOR EACH STATEMENT EXECUTE FUNCTION network_truncate_denied();
--> statement-breakpoint
ALTER TABLE network_official_media_jobs ENABLE ALWAYS TRIGGER official_media_job_no_truncate;
--> statement-breakpoint
CREATE FUNCTION official_media_job_revision_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF OLD.status='draft' AND EXISTS (
    SELECT 1 FROM network_official_media_jobs j JOIN network_official_media m ON m.id=j.input_id
    WHERE j.revision_id=OLD.id AND j.cancelled_at IS NULL AND
      (NEW.content_digest IS DISTINCT FROM m.content_digest OR (NEW.status<>'draft' AND j.state<>'READY'))
  ) THEN RAISE EXCEPTION 'media job must be ready or removed before editing or submitting'; END IF;
  RETURN NEW;
END
$fn$;
--> statement-breakpoint
CREATE TRIGGER official_media_job_revision_guard_trg BEFORE UPDATE ON network_post_revisions FOR EACH ROW EXECUTE FUNCTION official_media_job_revision_guard();
--> statement-breakpoint
ALTER TABLE network_post_revisions ENABLE ALWAYS TRIGGER official_media_job_revision_guard_trg;
