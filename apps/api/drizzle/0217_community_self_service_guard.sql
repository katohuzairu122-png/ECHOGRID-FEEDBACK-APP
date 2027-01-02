-- TSL-COMMUNITY-ACCESS-R01 (FILE ONLY; applied to a shared environment only by the Owner through the governed migrate workflow).
-- Replaces network_post_guard() with the 0163 body plus ONE narrow relaxation: see the comment inside. No table, column, constraint or data changes.
-- The foreign key network_posts.business_id -> business_public_profiles is untouched: createDraft already creates the (unpublished) profile row.
-- Rollback: re-apply the function body from 0163_media_01_official_direct_publishing.sql.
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
       WHERE p.business_id = NEW.business_id AND b.status = 'active'
         AND ( p.publication_state = 'published'
               -- TSL-COMMUNITY-ACCESS-R01: a published public profile is not needed ONLY for a recorded direct-publication decision that was made under an
               -- independently approved bundle which itself states requirePublishedProfile = false. The business must still be ACTIVE. Every other route
               -- (two-approver or one-approver moderation, official posts, restoration outside that decision) keeps the published-profile rule.
               OR EXISTS (SELECT 1 FROM network_post_revisions r2
                            JOIN community_publication_decisions d3 ON d3.id = r2.publication_decision_id
                            JOIN publication_policy_bundles b3 ON b3.id = d3.bundle_id
                           WHERE r2.id = NEW.live_revision_id AND r2.decision_basis = 'direct_publication'
                             AND d3.outcome = 'publish_direct' AND d3.business_id = NEW.business_id
                             AND b3.parameters ->> 'requirePublishedProfile' = 'false') )
    ) THEN
      RAISE EXCEPTION 'a business post needs a published profile and an active business' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  END IF;
  RETURN NEW;
END
$fn$;
