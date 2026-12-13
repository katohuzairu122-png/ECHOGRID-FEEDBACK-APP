CREATE TABLE "network_official_publications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"revision_id" uuid NOT NULL,
	"post_id" uuid NOT NULL,
	"publisher_user_id" uuid NOT NULL,
	"content_digest" text NOT NULL,
	"screening_outcome" text NOT NULL,
	"policy_version" text NOT NULL,
	"findings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "network_official_publications_pass_only" CHECK ("network_official_publications"."screening_outcome" = 'PASS'),
	CONSTRAINT "network_official_publications_digest_valid" CHECK ("network_official_publications"."content_digest" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "network_post_revisions" DROP CONSTRAINT "network_rev_body_length";--> statement-breakpoint
ALTER TABLE "network_post_revisions" DROP CONSTRAINT "network_rev_body_plain_text";--> statement-breakpoint
ALTER TABLE "network_post_revisions" DROP CONSTRAINT "network_rev_decision_evidence";--> statement-breakpoint
ALTER TABLE "network_post_revisions" DROP CONSTRAINT "network_rev_decision_basis_valid";--> statement-breakpoint
ALTER TABLE "network_post_revisions" DROP CONSTRAINT "network_rev_direct_evidence";--> statement-breakpoint
ALTER TABLE "network_posts" DROP CONSTRAINT "network_posts_state_valid";--> statement-breakpoint
ALTER TABLE "network_posts" DROP CONSTRAINT "network_posts_published_has_evidence";--> statement-breakpoint
ALTER TABLE "network_post_revisions" ADD COLUMN "title" text;--> statement-breakpoint
ALTER TABLE "network_post_revisions" ADD COLUMN "official_publication_id" uuid;--> statement-breakpoint
ALTER TABLE "network_official_publications" ADD CONSTRAINT "network_official_publications_revision_id_network_post_revisions_id_fk" FOREIGN KEY ("revision_id") REFERENCES "public"."network_post_revisions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "network_official_publications" ADD CONSTRAINT "network_official_publications_post_id_network_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."network_posts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "network_official_publications" ADD CONSTRAINT "network_official_publications_publisher_user_id_users_id_fk" FOREIGN KEY ("publisher_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "network_official_publications_revision_uq" ON "network_official_publications" USING btree ("revision_id");--> statement-breakpoint
CREATE INDEX "network_official_publications_post_idx" ON "network_official_publications" USING btree ("post_id","created_at");--> statement-breakpoint
ALTER TABLE "network_post_revisions" ADD CONSTRAINT "network_post_revisions_official_publication_id_network_official_publications_id_fk" FOREIGN KEY ("official_publication_id") REFERENCES "public"."network_official_publications"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "network_post_revisions" ADD CONSTRAINT "network_rev_title_plain" CHECK ("network_post_revisions"."title" IS NULL OR (char_length("network_post_revisions"."title") BETWEEN 1 AND 120 AND "network_post_revisions"."title" !~ '[<>]' AND "network_post_revisions"."title" !~ '[\x00-\x1F\x7F]'));--> statement-breakpoint
ALTER TABLE "network_post_revisions" ADD CONSTRAINT "network_rev_body_length" CHECK (char_length("network_post_revisions"."body") BETWEEN 1 AND 4000);--> statement-breakpoint
ALTER TABLE "network_post_revisions" ADD CONSTRAINT "network_rev_body_plain_text" CHECK ("network_post_revisions"."body" !~ '<' AND "network_post_revisions"."body" !~ '[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]');--> statement-breakpoint
ALTER TABLE "network_post_revisions" ADD CONSTRAINT "network_rev_decision_evidence" CHECK ("network_post_revisions"."status" NOT IN ('approved','rejected') OR ("network_post_revisions"."decided_at" IS NOT NULL AND ("network_post_revisions"."decided_by" IS NOT NULL OR ("network_post_revisions"."status" = 'approved' AND "network_post_revisions"."decision_basis" IN ('direct_publication','official_direct')))));--> statement-breakpoint
ALTER TABLE "network_post_revisions" ADD CONSTRAINT "network_rev_decision_basis_valid" CHECK ("network_post_revisions"."decision_basis" IN ('human','direct_publication','official_direct'));--> statement-breakpoint
ALTER TABLE "network_post_revisions" ADD CONSTRAINT "network_rev_direct_evidence" CHECK ("network_post_revisions"."decision_basis" = 'human' OR ("network_post_revisions"."decision_basis" = 'direct_publication' AND "network_post_revisions"."publication_decision_id" IS NOT NULL AND "network_post_revisions"."official_publication_id" IS NULL AND "network_post_revisions"."decided_by" IS NULL AND "network_post_revisions"."status" IN ('approved','superseded')) OR ("network_post_revisions"."decision_basis" = 'official_direct' AND "network_post_revisions"."official_publication_id" IS NOT NULL AND "network_post_revisions"."publication_decision_id" IS NULL AND "network_post_revisions"."decided_by" IS NULL AND "network_post_revisions"."status" IN ('approved','superseded')));--> statement-breakpoint
ALTER TABLE "network_posts" ADD CONSTRAINT "network_posts_state_valid" CHECK ("network_posts"."state" IN ('unpublished','published','suspended','withdrawn','archived'));--> statement-breakpoint
ALTER TABLE "network_posts" ADD CONSTRAINT "network_posts_published_has_evidence" CHECK ("network_posts"."state" NOT IN ('published','suspended','archived') OR ("network_posts"."live_revision_id" IS NOT NULL AND "network_posts"."published_at" IS NOT NULL AND "network_posts"."expires_at" IS NOT NULL));--> statement-breakpoint
-- MEDIA-01A. Narrow amendment of the approval-enforcement triggers. Official posts still need TWO distinct approvers EXCEPT when the live revision carries
-- decision_basis = 'official_direct': an append-only network_official_publications row, written by the application after the authoritative screening
-- returned PASS, naming the post's OWN author (who must hold the platform admin role), bound to the exact content digest. Nothing else changes: business posts,
-- the two-approver path, immutability, append-only evidence and the never-delete rules are exactly as in 0160.
CREATE OR REPLACE FUNCTION network_official_publication_check() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE rev network_post_revisions%ROWTYPE; post network_posts%ROWTYPE;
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
  IF NOT EXISTS (SELECT 1 FROM users u WHERE u.id = NEW.publisher_user_id AND u.platform_role = 'admin') THEN
    RAISE EXCEPTION 'direct official publication needs the platform admin role' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END
$fn$;
--> statement-breakpoint
CREATE TRIGGER network_official_publication_check_trg BEFORE INSERT OR UPDATE OR DELETE ON network_official_publications
  FOR EACH ROW EXECUTE FUNCTION network_official_publication_check();
--> statement-breakpoint
CREATE TRIGGER network_official_publications_no_truncate BEFORE TRUNCATE ON network_official_publications
  FOR EACH STATEMENT EXECUTE FUNCTION network_truncate_denied();
--> statement-breakpoint
ALTER TABLE network_official_publications ENABLE ALWAYS TRIGGER network_official_publication_check_trg;
--> statement-breakpoint
ALTER TABLE network_official_publications ENABLE ALWAYS TRIGGER network_official_publications_no_truncate;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION network_revision_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'network revisions are never deleted' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF OLD.status = 'draft' THEN
    IF NEW.status NOT IN ('draft', 'submitted') THEN
      RAISE EXCEPTION 'a draft revision can only be submitted' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF NEW.decision_basis IS DISTINCT FROM 'human' OR NEW.publication_decision_id IS NOT NULL OR NEW.official_publication_id IS NOT NULL THEN
      RAISE EXCEPTION 'a draft or submitted revision cannot carry a publication decision' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  ELSE
    IF NEW.post_id IS DISTINCT FROM OLD.post_id OR NEW.revision_no IS DISTINCT FROM OLD.revision_no
       OR NEW.title IS DISTINCT FROM OLD.title
       OR NEW.body IS DISTINCT FROM OLD.body OR NEW.link_url IS DISTINCT FROM OLD.link_url
       OR NEW.image_asset_id IS DISTINCT FROM OLD.image_asset_id
       OR NEW.content_locale IS DISTINCT FROM OLD.content_locale OR NEW.content_digest IS DISTINCT FROM OLD.content_digest
       OR NEW.created_by IS DISTINCT FROM OLD.created_by OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'a submitted network revision is immutable' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF NOT ((OLD.status = 'submitted' AND NEW.status IN ('submitted', 'approved', 'rejected'))
         OR (OLD.status = 'approved' AND NEW.status IN ('approved', 'superseded'))
         OR (OLD.status = NEW.status)) THEN
      RAISE EXCEPTION 'illegal network revision transition % -> %', OLD.status, NEW.status
        USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF OLD.status IN ('rejected', 'superseded') AND ROW(NEW.*) IS DISTINCT FROM ROW(OLD.*) THEN
      RAISE EXCEPTION 'a % network revision is final', OLD.status USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    -- The decision basis is set once, at the moment a submitted revision is approved, and never changes.
    IF OLD.status = 'submitted' AND NEW.status = 'approved' AND NEW.decision_basis = 'direct_publication' THEN
      IF NEW.decided_by IS NOT NULL OR NEW.official_publication_id IS NOT NULL OR NOT EXISTS (
      SELECT 1 FROM community_publication_decisions d
        JOIN network_post_revisions r ON r.id = d.revision_id
        JOIN network_posts p ON p.id = r.post_id
        LEFT JOIN publication_policy_bundles b ON b.id = d.bundle_id
       WHERE d.id = NEW.publication_decision_id AND d.revision_id = NEW.id AND r.id = NEW.id
         AND d.outcome = 'publish_direct' AND d.content_digest = r.content_digest
         AND p.content_class = 'business' AND p.business_id = d.business_id AND b.state = 'active' AND now() <= d.expires_at) THEN
        RAISE EXCEPTION 'direct publication needs a current publish_direct decision for this exact revision' USING ERRCODE = 'integrity_constraint_violation';
      END IF;
    ELSIF OLD.status = 'submitted' AND NEW.status = 'approved' AND NEW.decision_basis = 'official_direct' THEN
      IF NEW.decided_by IS NOT NULL OR NEW.publication_decision_id IS NOT NULL OR NOT EXISTS (
      SELECT 1 FROM network_official_publications o
        JOIN network_post_revisions r ON r.id = o.revision_id
        JOIN network_posts p ON p.id = r.post_id
       WHERE o.id = NEW.official_publication_id AND o.revision_id = NEW.id AND r.id = NEW.id
         AND o.screening_outcome = 'PASS' AND o.content_digest = r.content_digest
         AND p.content_class = 'official' AND o.publisher_user_id = p.author_user_id AND r.created_by = o.publisher_user_id) THEN
        RAISE EXCEPTION 'official direct publication needs a recorded PASS publication for this exact revision' USING ERRCODE = 'integrity_constraint_violation';
      END IF;
    ELSIF NEW.decision_basis IS DISTINCT FROM OLD.decision_basis OR NEW.publication_decision_id IS DISTINCT FROM OLD.publication_decision_id
          OR NEW.official_publication_id IS DISTINCT FROM OLD.official_publication_id THEN
      RAISE EXCEPTION 'the decision basis of a revision is fixed' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  END IF;
  RETURN NEW;
END
$fn$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION network_post_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE rev network_post_revisions%ROWTYPE; approvals integer; needed integer; direct_ok boolean := false;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'network posts are never deleted' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.state <> 'unpublished' OR NEW.live_revision_id IS NOT NULL OR NEW.pinned THEN
      RAISE EXCEPTION 'a network post starts unpublished' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.handle IS DISTINCT FROM OLD.handle OR NEW.author_user_id IS DISTINCT FROM OLD.author_user_id
     OR NEW.content_class IS DISTINCT FROM OLD.content_class OR NEW.business_id IS DISTINCT FROM OLD.business_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'network post identity is immutable' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF OLD.state = 'withdrawn' AND NEW.state <> 'withdrawn' THEN
    RAISE EXCEPTION 'a withdrawn post stays withdrawn' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW.state = 'published'
     AND (OLD.state <> 'published' OR OLD.live_revision_id IS DISTINCT FROM NEW.live_revision_id) THEN
    SELECT * INTO rev FROM network_post_revisions WHERE id = NEW.live_revision_id;
    IF rev.id IS NULL OR rev.post_id <> NEW.id OR rev.status <> 'approved' THEN
      RAISE EXCEPTION 'only an approved revision of this post can go live' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    needed := CASE WHEN NEW.content_class = 'official' THEN 2 ELSE 1 END;
    SELECT count(DISTINCT approver_user_id) INTO approvals
      FROM network_revision_approvals WHERE revision_id = rev.id AND approver_user_id <> rev.created_by;
    IF approvals < needed THEN
      -- COMMUNITY-SCREEN-01E (unchanged): a BUSINESS post may go live on a recorded publish_direct decision bound to this exact revision.
      IF NEW.content_class = 'business' AND rev.decision_basis = 'direct_publication' AND rev.decided_by IS NULL THEN
        direct_ok := EXISTS (
      SELECT 1 FROM community_publication_decisions d
        JOIN network_post_revisions r ON r.id = d.revision_id
        JOIN network_posts p ON p.id = r.post_id
        LEFT JOIN publication_policy_bundles b ON b.id = d.bundle_id
       WHERE d.id = rev.publication_decision_id AND d.revision_id = rev.id AND r.id = rev.id
         AND d.outcome = 'publish_direct' AND d.content_digest = r.content_digest
         AND p.content_class = 'business' AND p.business_id = d.business_id )
          AND (( OLD.state = 'suspended' AND OLD.live_revision_id IS NOT DISTINCT FROM NEW.live_revision_id)
               OR EXISTS (SELECT 1 FROM community_publication_decisions d2 JOIN publication_policy_bundles b2 ON b2.id = d2.bundle_id
                           WHERE d2.id = rev.publication_decision_id AND b2.state = 'active' AND now() <= d2.expires_at));
      -- MEDIA-01A: an OFFICIAL post may go live (first publication, a later edit, or the restoration of an archived/suspended post) on its recorded official direct publication.
      ELSIF NEW.content_class = 'official' AND rev.decision_basis = 'official_direct' AND rev.decided_by IS NULL THEN
        direct_ok := EXISTS (
      SELECT 1 FROM network_official_publications o
        JOIN network_post_revisions r ON r.id = o.revision_id
        JOIN network_posts p ON p.id = r.post_id
       WHERE o.id = rev.official_publication_id AND o.revision_id = rev.id AND r.id = rev.id
         AND o.screening_outcome = 'PASS' AND o.content_digest = r.content_digest
         AND p.content_class = 'official' AND o.publisher_user_id = p.author_user_id AND r.created_by = o.publisher_user_id);
      END IF;
      IF NOT direct_ok THEN
        IF NEW.content_class = 'official' THEN
          RAISE EXCEPTION 'publication needs two distinct approvers (has %)', approvals USING ERRCODE = 'integrity_constraint_violation';
        END IF;
        RAISE EXCEPTION 'a business post needs one distinct platform approver (has %)', approvals USING ERRCODE = 'integrity_constraint_violation';
      END IF;
    END IF;
    IF NEW.content_class = 'business' AND NOT EXISTS (
      SELECT 1 FROM business_public_profiles p JOIN businesses b ON b.id = p.business_id
       WHERE p.business_id = NEW.business_id AND p.publication_state = 'published' AND b.status = 'active'
    ) THEN
      RAISE EXCEPTION 'a business post needs a published profile and an active business' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  END IF;
  RETURN NEW;
END
$fn$;
