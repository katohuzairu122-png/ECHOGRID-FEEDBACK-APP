-- ROLLBACK EVIDENCE for migration 0160 (COMMUNITY-SCREEN-01E). Run only on a disposable or backed-up database, never by a runtime role.
-- Restores the pre-0160 state: approver-only go-live (network_post_guard of 0091, network_revision_guard of 0154) and the 0077 decision-evidence CHECK.
-- PRECONDITION: no directly published revision may exist; those rows have no human decider and would violate the restored CHECK. The block below aborts if one does.
-- Deleting that history is a decision for the Owner, not something this script does silently.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM network_post_revisions WHERE decision_basis = 'direct_publication') THEN
    RAISE EXCEPTION 'rollback refused: directly published revisions exist; retire the bundle and obtain an Owner decision first';
  END IF;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION network_post_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE rev network_post_revisions%ROWTYPE; approvals integer; needed integer;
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
    -- Official posts need two distinct approvers (NETWORK-00 N-09); a business post needs one platform approver who is not its author.
    needed := CASE WHEN NEW.content_class = 'official' THEN 2 ELSE 1 END;
    SELECT count(DISTINCT approver_user_id) INTO approvals
      FROM network_revision_approvals WHERE revision_id = rev.id AND approver_user_id <> rev.created_by;
    IF approvals < needed THEN
      IF NEW.content_class = 'official' THEN
        RAISE EXCEPTION 'publication needs two distinct approvers (has %)', approvals USING ERRCODE = 'integrity_constraint_violation';
      END IF;
      RAISE EXCEPTION 'a business post needs one distinct platform approver (has %)', approvals USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    -- A business post may only go live while its business has a PUBLISHED public profile and is active (NETWORK-00 section 4).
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
CREATE OR REPLACE FUNCTION network_revision_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'network revisions are never deleted' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF OLD.status = 'draft' THEN
    IF NEW.status NOT IN ('draft', 'submitted') THEN
      RAISE EXCEPTION 'a draft revision can only be submitted' USING ERRCODE = 'integrity_constraint_violation';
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
  END IF;
  RETURN NEW;
END
$fn$;
--> statement-breakpoint
ALTER TABLE network_post_revisions DROP CONSTRAINT network_rev_direct_evidence;
--> statement-breakpoint
ALTER TABLE network_post_revisions DROP CONSTRAINT network_rev_decision_basis_valid;
--> statement-breakpoint
ALTER TABLE network_post_revisions DROP CONSTRAINT network_rev_decision_evidence;
--> statement-breakpoint
ALTER TABLE network_post_revisions ADD CONSTRAINT "network_rev_decision_evidence" CHECK ("network_post_revisions"."status" NOT IN ('approved','rejected') OR ("network_post_revisions"."decided_at" IS NOT NULL AND "network_post_revisions"."decided_by" IS NOT NULL));
--> statement-breakpoint
ALTER TABLE network_post_revisions DROP CONSTRAINT network_post_revisions_publication_decision_id_fk;
--> statement-breakpoint
ALTER TABLE network_post_revisions DROP COLUMN publication_decision_id;
--> statement-breakpoint
ALTER TABLE network_post_revisions DROP COLUMN decision_basis;
--> statement-breakpoint
DROP FUNCTION community_direct_decision_valid(uuid, uuid, boolean);
--> statement-breakpoint
DROP TABLE community_publication_decisions;
--> statement-breakpoint
DROP TABLE community_enforcement_actions;
--> statement-breakpoint
DROP TABLE business_posting_acknowledgements;
--> statement-breakpoint
DROP TABLE publication_policy_bundles;
--> statement-breakpoint
DROP FUNCTION community_publication_decision_check();
--> statement-breakpoint
DROP FUNCTION publication_policy_bundle_guard();
--> statement-breakpoint
DROP FUNCTION community_publication_append_only();
--> statement-breakpoint
DROP FUNCTION community_enforcement_tenant_check();
