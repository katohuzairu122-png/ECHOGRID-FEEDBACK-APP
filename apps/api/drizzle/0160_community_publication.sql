CREATE TABLE "business_posting_acknowledgements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"acknowledged_by_user_id" uuid NOT NULL,
	"legal_document_version_id" uuid NOT NULL,
	"version_no" integer NOT NULL,
	"locale" text NOT NULL,
	"content_digest" text NOT NULL,
	"acknowledged_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "business_posting_acknowledgements_digest_valid" CHECK ("business_posting_acknowledgements"."content_digest" ~ '^[a-f0-9]{64}$')
);
--> statement-breakpoint
CREATE TABLE "community_enforcement_actions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"severity" text NOT NULL,
	"reason_code" text,
	"post_id" uuid,
	"revision_id" uuid,
	"voids_action_id" uuid,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"recorded_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_enforcement_actions_kind_valid" CHECK ("community_enforcement_actions"."kind" IN ('pre_publication_rejection','post_removal','reinstatement','voided')),
	CONSTRAINT "community_enforcement_actions_severity_valid" CHECK ("community_enforcement_actions"."severity" IN ('S1','S2','S3')),
	CONSTRAINT "community_enforcement_actions_void_shape" CHECK (("community_enforcement_actions"."kind" = 'voided') = ("community_enforcement_actions"."voids_action_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "community_publication_decisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"revision_id" uuid NOT NULL,
	"content_digest" text NOT NULL,
	"bundle_id" uuid,
	"outcome" text NOT NULL,
	"reasons" jsonb NOT NULL,
	"snapshot" jsonb NOT NULL,
	"snapshot_hash" text NOT NULL,
	"decided_by" uuid NOT NULL,
	"decided_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "community_publication_decisions_outcome_valid" CHECK ("community_publication_decisions"."outcome" IN ('correction_required','publish_direct','route_to_review')),
	CONSTRAINT "community_publication_decisions_direct_needs_bundle" CHECK ("community_publication_decisions"."outcome" <> 'publish_direct' OR "community_publication_decisions"."bundle_id" IS NOT NULL),
	CONSTRAINT "community_publication_decisions_hash_valid" CHECK ("community_publication_decisions"."snapshot_hash" ~ '^[a-f0-9]{64}$')
);
--> statement-breakpoint
CREATE TABLE "publication_policy_bundles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version" text NOT NULL,
	"state" text DEFAULT 'draft' NOT NULL,
	"content_policy_version" text NOT NULL,
	"screening_rules_version" text NOT NULL,
	"eligibility_rules_version" text NOT NULL,
	"parameters" jsonb NOT NULL,
	"parameters_digest" text NOT NULL,
	"owner_approval_reference" text,
	"counsel_review_reference" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"activated_by" uuid,
	"activated_at" timestamp with time zone,
	CONSTRAINT "publication_policy_bundles_state_valid" CHECK ("publication_policy_bundles"."state" IN ('draft','active','retired')),
	CONSTRAINT "publication_policy_bundles_active_evidence" CHECK ("publication_policy_bundles"."state" <> 'active' OR ("publication_policy_bundles"."activated_at" IS NOT NULL AND "publication_policy_bundles"."activated_by" IS NOT NULL AND "publication_policy_bundles"."owner_approval_reference" IS NOT NULL AND "publication_policy_bundles"."counsel_review_reference" IS NOT NULL)),
	CONSTRAINT "publication_policy_bundles_digest_valid" CHECK ("publication_policy_bundles"."parameters_digest" ~ '^[a-f0-9]{64}$')
);
--> statement-breakpoint
ALTER TABLE "network_post_revisions" DROP CONSTRAINT "network_rev_decision_evidence";--> statement-breakpoint
ALTER TABLE "network_post_revisions" ADD COLUMN "decision_basis" text DEFAULT 'human' NOT NULL;--> statement-breakpoint
ALTER TABLE "network_post_revisions" ADD COLUMN "publication_decision_id" uuid;--> statement-breakpoint
ALTER TABLE "business_posting_acknowledgements" ADD CONSTRAINT "business_posting_acknowledgements_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_posting_acknowledgements" ADD CONSTRAINT "business_posting_acknowledgements_acknowledged_by_user_id_users_id_fk" FOREIGN KEY ("acknowledged_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_posting_acknowledgements" ADD CONSTRAINT "business_posting_acknowledgements_legal_document_version_id_legal_document_versions_id_fk" FOREIGN KEY ("legal_document_version_id") REFERENCES "public"."legal_document_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_enforcement_actions" ADD CONSTRAINT "community_enforcement_actions_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_enforcement_actions" ADD CONSTRAINT "community_enforcement_actions_post_id_network_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."network_posts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_enforcement_actions" ADD CONSTRAINT "community_enforcement_actions_revision_id_network_post_revisions_id_fk" FOREIGN KEY ("revision_id") REFERENCES "public"."network_post_revisions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_enforcement_actions" ADD CONSTRAINT "community_enforcement_actions_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_publication_decisions" ADD CONSTRAINT "community_publication_decisions_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_publication_decisions" ADD CONSTRAINT "community_publication_decisions_revision_id_network_post_revisions_id_fk" FOREIGN KEY ("revision_id") REFERENCES "public"."network_post_revisions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_publication_decisions" ADD CONSTRAINT "community_publication_decisions_bundle_id_publication_policy_bundles_id_fk" FOREIGN KEY ("bundle_id") REFERENCES "public"."publication_policy_bundles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_publication_decisions" ADD CONSTRAINT "community_publication_decisions_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publication_policy_bundles" ADD CONSTRAINT "publication_policy_bundles_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publication_policy_bundles" ADD CONSTRAINT "publication_policy_bundles_activated_by_users_id_fk" FOREIGN KEY ("activated_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "business_posting_acknowledgements_uq" ON "business_posting_acknowledgements" USING btree ("business_id","legal_document_version_id");--> statement-breakpoint
CREATE INDEX "community_enforcement_actions_business_idx" ON "community_enforcement_actions" USING btree ("business_id","occurred_at");--> statement-breakpoint
CREATE UNIQUE INDEX "community_enforcement_actions_one_void_uq" ON "community_enforcement_actions" USING btree ("voids_action_id") WHERE "community_enforcement_actions"."voids_action_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "community_publication_decisions_idem_uq" ON "community_publication_decisions" USING btree ("revision_id","content_digest");--> statement-breakpoint
CREATE INDEX "community_publication_decisions_business_idx" ON "community_publication_decisions" USING btree ("business_id","decided_at");--> statement-breakpoint
CREATE UNIQUE INDEX "publication_policy_bundles_version_uq" ON "publication_policy_bundles" USING btree ("version");--> statement-breakpoint
CREATE UNIQUE INDEX "publication_policy_bundles_one_active_uq" ON "publication_policy_bundles" USING btree ("state") WHERE "publication_policy_bundles"."state" = 'active';--> statement-breakpoint
ALTER TABLE "network_post_revisions" ADD CONSTRAINT "network_rev_decision_basis_valid" CHECK ("network_post_revisions"."decision_basis" IN ('human','direct_publication'));--> statement-breakpoint
ALTER TABLE "network_post_revisions" ADD CONSTRAINT "network_rev_direct_evidence" CHECK ("network_post_revisions"."decision_basis" = 'human' OR ("network_post_revisions"."publication_decision_id" IS NOT NULL AND "network_post_revisions"."decided_by" IS NULL AND "network_post_revisions"."status" IN ('approved','superseded')));--> statement-breakpoint
ALTER TABLE "network_post_revisions" ADD CONSTRAINT "network_rev_decision_evidence" CHECK ("network_post_revisions"."status" NOT IN ('approved','rejected') OR ("network_post_revisions"."decided_at" IS NOT NULL AND ("network_post_revisions"."decided_by" IS NOT NULL OR ("network_post_revisions"."status" = 'approved' AND "network_post_revisions"."decision_basis" = 'direct_publication'))));--> statement-breakpoint
-- COMMUNITY-SCREEN-01E. The revision -> decision foreign key is written here (not in the Drizzle schema) to avoid a circular schema import.
ALTER TABLE "network_post_revisions" ADD CONSTRAINT "network_post_revisions_publication_decision_id_fk" FOREIGN KEY ("publication_decision_id") REFERENCES "public"."community_publication_decisions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_enforcement_actions" ADD CONSTRAINT "community_enforcement_actions_voids_fk" FOREIGN KEY ("voids_action_id") REFERENCES "public"."community_enforcement_actions"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
-- Append-only tables: ledger, acknowledgements and decisions can only be inserted.
CREATE OR REPLACE FUNCTION community_publication_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'integrity_constraint_violation';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER community_enforcement_actions_append_only_trg BEFORE UPDATE OR DELETE ON community_enforcement_actions FOR EACH ROW EXECUTE FUNCTION community_publication_append_only();
--> statement-breakpoint
CREATE TRIGGER business_posting_acknowledgements_append_only_trg BEFORE UPDATE OR DELETE ON business_posting_acknowledgements FOR EACH ROW EXECUTE FUNCTION community_publication_append_only();
--> statement-breakpoint
CREATE TRIGGER community_publication_decisions_append_only_trg BEFORE UPDATE OR DELETE ON community_publication_decisions FOR EACH ROW EXECUTE FUNCTION community_publication_append_only();
--> statement-breakpoint
-- Bundles: the document is immutable; only state and activation evidence move; never deleted.
CREATE OR REPLACE FUNCTION publication_policy_bundle_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'publication policy bundles are never deleted' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.version IS DISTINCT FROM OLD.version OR NEW.content_policy_version IS DISTINCT FROM OLD.content_policy_version
     OR NEW.screening_rules_version IS DISTINCT FROM OLD.screening_rules_version OR NEW.eligibility_rules_version IS DISTINCT FROM OLD.eligibility_rules_version
     OR NEW.parameters IS DISTINCT FROM OLD.parameters OR NEW.parameters_digest IS DISTINCT FROM OLD.parameters_digest
     OR NEW.created_by IS DISTINCT FROM OLD.created_by OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'a publication policy bundle is immutable' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF OLD.state <> 'draft' AND (NEW.owner_approval_reference IS DISTINCT FROM OLD.owner_approval_reference
     OR NEW.counsel_review_reference IS DISTINCT FROM OLD.counsel_review_reference) THEN
    RAISE EXCEPTION 'approval references are fixed once a bundle leaves draft' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW.state IS DISTINCT FROM OLD.state AND NOT (
       (OLD.state = 'draft' AND NEW.state IN ('active', 'retired')) OR (OLD.state = 'active' AND NEW.state = 'retired')) THEN
    RAISE EXCEPTION 'illegal bundle transition % -> %', OLD.state, NEW.state USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER publication_policy_bundle_guard_trg BEFORE UPDATE OR DELETE ON publication_policy_bundles FOR EACH ROW EXECUTE FUNCTION publication_policy_bundle_guard();
--> statement-breakpoint
CREATE TRIGGER publication_policy_bundles_no_truncate BEFORE TRUNCATE ON publication_policy_bundles FOR EACH STATEMENT EXECUTE FUNCTION network_truncate_denied();
--> statement-breakpoint
CREATE TRIGGER community_enforcement_actions_no_truncate BEFORE TRUNCATE ON community_enforcement_actions FOR EACH STATEMENT EXECUTE FUNCTION network_truncate_denied();
--> statement-breakpoint
CREATE TRIGGER business_posting_acknowledgements_no_truncate BEFORE TRUNCATE ON business_posting_acknowledgements FOR EACH STATEMENT EXECUTE FUNCTION network_truncate_denied();
--> statement-breakpoint
CREATE TRIGGER community_publication_decisions_no_truncate BEFORE TRUNCATE ON community_publication_decisions FOR EACH STATEMENT EXECUTE FUNCTION network_truncate_denied();
--> statement-breakpoint
-- A decision may only describe a revision of the business it names, for the digest the revision holds.
CREATE OR REPLACE FUNCTION community_publication_decision_check() RETURNS trigger AS $$
DECLARE rev network_post_revisions%ROWTYPE; owner_business uuid;
BEGIN
  SELECT * INTO rev FROM network_post_revisions WHERE id = NEW.revision_id;
  SELECT business_id INTO owner_business FROM network_posts WHERE id = rev.post_id AND content_class = 'business';
  IF rev.id IS NULL OR owner_business IS NULL OR owner_business <> NEW.business_id OR rev.content_digest <> NEW.content_digest THEN
    RAISE EXCEPTION 'a publication decision must match its revision, digest and business' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW.outcome = 'publish_direct' AND NOT EXISTS (SELECT 1 FROM publication_policy_bundles b WHERE b.id = NEW.bundle_id AND b.state = 'active') THEN
    RAISE EXCEPTION 'a direct publication decision needs the active bundle' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER community_publication_decision_check_trg BEFORE INSERT ON community_publication_decisions FOR EACH ROW EXECUTE FUNCTION community_publication_decision_check();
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
    IF NEW.decision_basis IS DISTINCT FROM 'human' OR NEW.publication_decision_id IS NOT NULL THEN
      RAISE EXCEPTION 'a draft or submitted revision cannot carry a publication decision' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  ELSE
    IF NEW.post_id IS DISTINCT FROM OLD.post_id OR NEW.revision_no IS DISTINCT FROM OLD.revision_no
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
      IF NEW.decided_by IS NOT NULL OR NOT EXISTS (
      SELECT 1 FROM community_publication_decisions d
        JOIN network_post_revisions r ON r.id = d.revision_id
        JOIN network_posts p ON p.id = r.post_id
        LEFT JOIN publication_policy_bundles b ON b.id = d.bundle_id
       WHERE d.id = NEW.publication_decision_id AND d.revision_id = NEW.id AND r.id = NEW.id
         AND d.outcome = 'publish_direct' AND d.content_digest = r.content_digest
         AND p.content_class = 'business' AND p.business_id = d.business_id AND b.state = 'active' AND now() <= d.expires_at) THEN
        RAISE EXCEPTION 'direct publication needs a current publish_direct decision for this exact revision' USING ERRCODE = 'integrity_constraint_violation';
      END IF;
    ELSIF NEW.decision_basis IS DISTINCT FROM OLD.decision_basis OR NEW.publication_decision_id IS DISTINCT FROM OLD.publication_decision_id THEN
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
      -- COMMUNITY-SCREEN-01E: a BUSINESS post (never an official one) may instead go live on a recorded publish_direct decision bound to this exact revision.
      -- First publication needs the decision to be current (inside its window, bundle still active). Lifting a suspension of the SAME live revision needs only that the
      -- binding is intact, so a moderator's lift is never blocked by the window; it is still a human act.
      IF NEW.content_class = 'business' AND rev.decision_basis = 'direct_publication' AND rev.decided_by IS NULL THEN
        -- the validity window and the active bundle are required unless this is a lift of the same live revision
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
--> statement-breakpoint
ALTER TABLE community_enforcement_actions ENABLE ALWAYS TRIGGER community_enforcement_actions_append_only_trg;
--> statement-breakpoint
ALTER TABLE business_posting_acknowledgements ENABLE ALWAYS TRIGGER business_posting_acknowledgements_append_only_trg;
--> statement-breakpoint
ALTER TABLE community_publication_decisions ENABLE ALWAYS TRIGGER community_publication_decisions_append_only_trg;
--> statement-breakpoint
ALTER TABLE community_publication_decisions ENABLE ALWAYS TRIGGER community_publication_decision_check_trg;
--> statement-breakpoint
ALTER TABLE publication_policy_bundles ENABLE ALWAYS TRIGGER publication_policy_bundle_guard_trg;
--> statement-breakpoint
ALTER TABLE publication_policy_bundles ENABLE ALWAYS TRIGGER publication_policy_bundles_no_truncate;
--> statement-breakpoint
ALTER TABLE community_enforcement_actions ENABLE ALWAYS TRIGGER community_enforcement_actions_no_truncate;
--> statement-breakpoint
ALTER TABLE business_posting_acknowledgements ENABLE ALWAYS TRIGGER business_posting_acknowledgements_no_truncate;
--> statement-breakpoint
ALTER TABLE community_publication_decisions ENABLE ALWAYS TRIGGER community_publication_decisions_no_truncate;
--> statement-breakpoint
-- Tenant integrity of the ledger: a void, a post and a revision named by a ledger row must belong to the SAME business (guards the foreign keys the tenant-reference specification classifies as GUARDED_BY_TRIGGER).
CREATE OR REPLACE FUNCTION community_enforcement_tenant_check() RETURNS trigger AS $$
BEGIN
  IF NEW.voids_action_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM community_enforcement_actions a WHERE a.id = NEW.voids_action_id AND a.business_id = NEW.business_id) THEN
    RAISE EXCEPTION 'a void must name an action of the same business' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW.post_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM network_posts p WHERE p.id = NEW.post_id AND p.business_id = NEW.business_id) THEN
    RAISE EXCEPTION 'an enforcement action must name a post of the same business' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW.revision_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM network_post_revisions r JOIN network_posts p ON p.id = r.post_id WHERE r.id = NEW.revision_id AND p.business_id = NEW.business_id) THEN
    RAISE EXCEPTION 'an enforcement action must name a revision of the same business' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER community_enforcement_tenant_check_trg BEFORE INSERT ON community_enforcement_actions FOR EACH ROW EXECUTE FUNCTION community_enforcement_tenant_check();
--> statement-breakpoint
ALTER TABLE community_enforcement_actions ENABLE ALWAYS TRIGGER community_enforcement_tenant_check_trg;
