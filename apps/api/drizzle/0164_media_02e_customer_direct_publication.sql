CREATE TABLE "community_customer_publications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"revision_id" uuid NOT NULL,
	"post_id" uuid NOT NULL,
	"author_customer_id" uuid NOT NULL,
	"content_digest" text NOT NULL,
	"screening_outcome" text NOT NULL,
	"policy_version" text NOT NULL,
	"findings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_customer_publications_pass_only" CHECK ("community_customer_publications"."screening_outcome" = 'PASS'),
	CONSTRAINT "community_customer_publications_digest_valid" CHECK ("community_customer_publications"."content_digest" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "community_customer_post_revisions" DROP CONSTRAINT "community_customer_rev_decision_evidence";--> statement-breakpoint
ALTER TABLE "community_customer_post_revisions" ADD COLUMN "decision_basis" text DEFAULT 'human' NOT NULL;--> statement-breakpoint
ALTER TABLE "community_customer_post_revisions" ADD COLUMN "publication_id" uuid;--> statement-breakpoint
ALTER TABLE "community_customer_publications" ADD CONSTRAINT "community_customer_publications_revision_id_community_customer_post_revisions_id_fk" FOREIGN KEY ("revision_id") REFERENCES "public"."community_customer_post_revisions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_customer_publications" ADD CONSTRAINT "community_customer_publications_post_id_community_customer_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."community_customer_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_customer_publications" ADD CONSTRAINT "community_customer_publications_author_customer_id_customers_id_fk" FOREIGN KEY ("author_customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "community_customer_publications_revision_uq" ON "community_customer_publications" USING btree ("revision_id");--> statement-breakpoint
CREATE INDEX "community_customer_publications_post_idx" ON "community_customer_publications" USING btree ("post_id","created_at");--> statement-breakpoint
ALTER TABLE "community_customer_post_revisions" ADD CONSTRAINT "community_customer_post_revisions_publication_id_community_customer_publications_id_fk" FOREIGN KEY ("publication_id") REFERENCES "public"."community_customer_publications"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_customer_post_revisions" ADD CONSTRAINT "community_customer_rev_basis_valid" CHECK ("community_customer_post_revisions"."decision_basis" IN ('human','direct'));--> statement-breakpoint
ALTER TABLE "community_customer_post_revisions" ADD CONSTRAINT "community_customer_rev_direct_evidence" CHECK ("community_customer_post_revisions"."decision_basis" = 'human' OR ("community_customer_post_revisions"."publication_id" IS NOT NULL AND "community_customer_post_revisions"."decided_by" IS NULL));--> statement-breakpoint
ALTER TABLE "community_customer_post_revisions" ADD CONSTRAINT "community_customer_rev_decision_evidence" CHECK ("community_customer_post_revisions"."status" NOT IN ('approved','rejected') OR ("community_customer_post_revisions"."decided_at" IS NOT NULL AND ("community_customer_post_revisions"."decided_by" IS NOT NULL OR ("community_customer_post_revisions"."status" = 'approved' AND "community_customer_post_revisions"."decision_basis" = 'direct' AND "community_customer_post_revisions"."publication_id" IS NOT NULL))));

--> statement-breakpoint
-- MEDIA-02E hand-written guards. Customer direct publication is evidence-bound: a revision may be approved WITHOUT a human decider only when an append-only
-- PASS evidence row exists for exactly that revision, its text digest, its author and a still-eligible account. Human moderation (decided_by) is unchanged.
CREATE OR REPLACE FUNCTION community_customer_publication_check() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE rev community_customer_post_revisions%ROWTYPE; post community_customer_posts%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- Only the erasure cascade (the parent post is already gone) may remove evidence; no direct delete.
    IF EXISTS (SELECT 1 FROM community_customer_posts WHERE id = OLD.post_id) THEN
      RAISE EXCEPTION 'customer publication evidence is append-only' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'customer publication evidence is append-only' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  SELECT * INTO rev FROM community_customer_post_revisions WHERE id = NEW.revision_id;
  SELECT * INTO post FROM community_customer_posts WHERE id = NEW.post_id;
  IF rev.id IS NULL OR post.id IS NULL OR rev.post_id <> post.id OR rev.status <> 'pending' OR post.state NOT IN ('pending','published') THEN
    RAISE EXCEPTION 'customer publication must match a pending revision of a live post' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW.author_customer_id <> post.author_customer_id THEN
    RAISE EXCEPTION 'customer publication must name the post author' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW.content_digest <> encode(sha256(convert_to(rev.body || chr(1) || rev.content_locale, 'UTF8')), 'hex') THEN
    RAISE EXCEPTION 'customer publication digest does not match the stored text' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM community_customer_profiles pf JOIN customers c ON c.id = pf.customer_id
                  WHERE pf.customer_id = NEW.author_customer_id AND pf.discoverable AND c.anonymized_at IS NULL AND c.status = 'active') THEN
    RAISE EXCEPTION 'customer publication needs an active account with a discoverable Community profile' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END
$fn$;
--> statement-breakpoint
CREATE TRIGGER community_customer_publication_check_trg BEFORE INSERT OR UPDATE OR DELETE ON community_customer_publications
  FOR EACH ROW EXECUTE FUNCTION community_customer_publication_check();
--> statement-breakpoint
CREATE TRIGGER community_customer_publications_no_truncate BEFORE TRUNCATE ON community_customer_publications
  FOR EACH STATEMENT EXECUTE FUNCTION network_truncate_denied();
--> statement-breakpoint
ALTER TABLE community_customer_publications ENABLE ALWAYS TRIGGER community_customer_publication_check_trg;
--> statement-breakpoint
ALTER TABLE community_customer_publications ENABLE ALWAYS TRIGGER community_customer_publications_no_truncate;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION community_customer_revision_direct_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF NEW.decision_basis = 'direct' AND NOT EXISTS (
       SELECT 1 FROM community_customer_publications p WHERE p.id = NEW.publication_id AND p.revision_id = NEW.id) THEN
    RAISE EXCEPTION 'a directly published revision needs its own PASS evidence' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF OLD.decision_basis = 'direct' AND (NEW.decision_basis IS DISTINCT FROM OLD.decision_basis OR NEW.publication_id IS DISTINCT FROM OLD.publication_id
       OR NEW.body IS DISTINCT FROM OLD.body) THEN
    RAISE EXCEPTION 'direct publication evidence and text are immutable' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END
$fn$;
--> statement-breakpoint
CREATE TRIGGER community_customer_revision_direct_guard_trg BEFORE UPDATE ON community_customer_post_revisions
  FOR EACH ROW EXECUTE FUNCTION community_customer_revision_direct_guard();
--> statement-breakpoint
ALTER TABLE community_customer_post_revisions ENABLE ALWAYS TRIGGER community_customer_revision_direct_guard_trg;
--> statement-breakpoint
CREATE TRIGGER community_customer_post_revisions_no_truncate BEFORE TRUNCATE ON community_customer_post_revisions
  FOR EACH STATEMENT EXECUTE FUNCTION network_truncate_denied();
--> statement-breakpoint
ALTER TABLE community_customer_post_revisions ENABLE ALWAYS TRIGGER community_customer_post_revisions_no_truncate;
