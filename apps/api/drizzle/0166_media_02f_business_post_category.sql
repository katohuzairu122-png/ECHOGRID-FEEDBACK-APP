ALTER TABLE "network_post_revisions" ADD COLUMN "category" text;--> statement-breakpoint
ALTER TABLE "network_post_revisions" ADD CONSTRAINT "network_rev_category_valid" CHECK ("network_post_revisions"."category" IS NULL OR "network_post_revisions"."category" IN ('announcement','business_update','product','service','special_offer','loyalty_reward','event','customer_appreciation','branch_announcement','education','recruitment'));
--> statement-breakpoint
-- MEDIA-02F: a submitted revision's category is immutable like its title (the guard from 0162, with category added to the immutable columns).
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
       OR NEW.title IS DISTINCT FROM OLD.title OR NEW.category IS DISTINCT FROM OLD.category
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
