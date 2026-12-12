-- ROLLBACK for migrations 0154-0161 (post images, legal center, acceptances, privacy requests, community screening, publication, moderation).
-- PREPARATION EVIDENCE ONLY. Never run against a shared database without the Owner's explicit instruction naming the environment.
-- The normal rollback is a Neon restore from the snapshot taken immediately before the migration; this script is the logical alternative for a
-- restore that must keep data written elsewhere. Rehearsed on a disposable PostgreSQL 16 (see RELEASE_PREPARATION_0154_0161_2026-12-11.md).
-- Run with: psql -v ON_ERROR_STOP=1 -1 -f 0154_0161_rollback.sql   (single transaction)
-- Refuses to run if the new tables hold data, unless: SET rollback.allow_data_loss = 'on';  (that data is append-only legal / enforcement evidence).
-- Restores the pre-0154 definitions captured from a database at ledger 154 (0000-0153).

DO $$
DECLARE n bigint; t text; allow text := coalesce(current_setting('rollback.allow_data_loss', true), 'off');
BEGIN
  FOREACH t IN ARRAY ARRAY['community_appeal_decisions','community_appeals','community_moderation_notices','business_post_reports','community_publication_decisions',
    'community_enforcement_actions','business_posting_acknowledgements','publication_policy_bundles','community_screening_decisions','community_screening_policies',
    'privacy_rights_requests','business_agreement_acceptances','legal_document_events','legal_document_versions'] LOOP
    EXECUTE format('select count(*) from %I', t) INTO n;
    IF n > 0 AND allow <> 'on' THEN
      RAISE EXCEPTION 'rollback refused: % holds % row(s). Take a snapshot and set rollback.allow_data_loss=on only on the Owner''s instruction.', t, n;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM network_post_revisions WHERE decision_basis <> 'human' OR publication_decision_id IS NOT NULL OR image_asset_id IS NOT NULL) AND allow <> 'on' THEN
    RAISE EXCEPTION 'rollback refused: network_post_revisions carry direct-publication or image evidence';
  END IF;
END $$;

-- 0161
DROP TABLE community_appeal_decisions;
DROP TABLE community_appeals;
DROP TABLE community_moderation_notices;
DROP TABLE business_post_reports;
DROP FUNCTION business_post_report_guard();
DROP FUNCTION community_moderation_notice_check();
DROP FUNCTION community_appeal_check();
DROP FUNCTION community_appeal_decision_check();

-- 0160
-- restores network_post_guard() as defined at ledger 154 (0160 added the direct-publication branch)
CREATE OR REPLACE FUNCTION network_post_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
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
$$;
ALTER TABLE network_post_revisions DROP CONSTRAINT network_post_revisions_publication_decision_id_fk;
ALTER TABLE network_post_revisions DROP CONSTRAINT network_rev_decision_evidence;
ALTER TABLE network_post_revisions DROP CONSTRAINT network_rev_direct_evidence;
ALTER TABLE network_post_revisions DROP CONSTRAINT network_rev_decision_basis_valid;
ALTER TABLE network_post_revisions DROP COLUMN publication_decision_id;
ALTER TABLE network_post_revisions DROP COLUMN decision_basis;
ALTER TABLE network_post_revisions ADD CONSTRAINT network_rev_decision_evidence CHECK (((status <> ALL (ARRAY['approved'::text, 'rejected'::text])) OR ((decided_at IS NOT NULL) AND (decided_by IS NOT NULL))));
DROP TABLE community_publication_decisions;
DROP TABLE community_enforcement_actions;
DROP TABLE business_posting_acknowledgements;
DROP TABLE publication_policy_bundles;
DROP FUNCTION community_publication_append_only();
DROP FUNCTION community_publication_decision_check();
DROP FUNCTION community_enforcement_tenant_check();
DROP FUNCTION publication_policy_bundle_guard();

-- 0159
DROP TABLE community_screening_decisions;
DROP TABLE community_screening_policies;
DROP FUNCTION community_screening_decision_append_only();
DROP FUNCTION community_screening_policy_guard();

-- 0158, 0157
DROP TABLE privacy_rights_requests;
DROP TABLE business_agreement_acceptances;

-- 0156 (restores the narrower purpose set; fails if any consent_grants row already uses a new purpose: that is intended)
ALTER TABLE consent_grants DROP CONSTRAINT consent_grants_purpose_check;
ALTER TABLE consent_grants ADD CONSTRAINT consent_grants_purpose_check CHECK ((purpose = ANY (ARRAY['join_loyalty'::text, 'marketing'::text, 'survey_participation'::text, 'settlement_access'::text, 'contact_sharing'::text, 'community_membership'::text])));

-- 0155 (the 20+ seeded legal_documents rows go with the table)
DROP TABLE legal_document_events;
DROP TABLE legal_document_versions;
DROP TABLE legal_documents;
DROP FUNCTION legal_version_guard();
DROP FUNCTION legal_event_guard();
DROP FUNCTION legal_documents_guard();
DROP FUNCTION legal_truncate_denied();

-- 0154
-- restores network_revision_guard() as defined at ledger 154 (before 0154 added the image rule and 0160 the direct-publication rule)
CREATE OR REPLACE FUNCTION public.network_revision_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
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
$function$;
ALTER TABLE business_assets DROP CONSTRAINT business_assets_kind_check;
ALTER TABLE business_assets ADD CONSTRAINT business_assets_kind_check CHECK ((kind = ANY (ARRAY['card_logo'::text, 'card_stamp'::text, 'card_background'::text, 'profile_logo'::text, 'profile_cover'::text, 'reward_image'::text, 'illustration'::text])));
ALTER TABLE network_post_revisions DROP CONSTRAINT network_post_revisions_image_asset_id_business_assets_id_fk;
ALTER TABLE network_post_revisions DROP COLUMN image_asset_id;


-- Ledger: forget 0154-0161 so a later forward migration re-applies them (journal 'when' of 0154 and later).
DELETE FROM drizzle.__drizzle_migrations WHERE created_at >= 1796832932941;
