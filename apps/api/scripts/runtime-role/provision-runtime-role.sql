-- R8-G: provision the least-privilege application runtime role (idempotent)
-- GENERATED from scripts/runtime-role/runtime-role-manifest.json by scripts/runtime-role/generate.mjs. DO NOT EDIT BY HAND.
-- Contains no secret, no password and no real login name. NOT part of the Drizzle journal: it is run by the schema owner (migration
-- authority) after migrations, in a controlled workflow. It has NOT been run against staging or production.

-- Run as the schema OWNER / migrator. Before running, create the application LOGIN out of band (the password never appears in this repository):
--   CREATE ROLE <runtime_login> LOGIN PASSWORD :'runtime_password' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
-- then replace REPLACE_WITH_RUNTIME_LOGIN below with that name (or pass it through your provisioning tool).

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'echogrid_app_runtime') THEN
    CREATE ROLE echogrid_app_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
END
$$;
-- A non-superuser owner (the production migrator) may not run ALTER ROLE with NOSUPERUSER / NOBYPASSRLS / NOREPLICATION even to restate a value, so
-- the attributes are VERIFIED, not altered: a pre-existing role with any dangerous attribute stops the script.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'echogrid_app_runtime' AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication OR rolcanlogin)) THEN
    RAISE EXCEPTION 'R8G: role echogrid_app_runtime exists with unsafe attributes (superuser, BYPASSRLS, CREATEROLE, CREATEDB, REPLICATION or LOGIN); refusing to continue';
  END IF;
END
$$;

-- No ownership and no object creation: usage only.
REVOKE ALL ON SCHEMA public FROM echogrid_app_runtime;
GRANT USAGE ON SCHEMA public TO echogrid_app_runtime;

-- Tables the runtime may use, with exactly the verbs the application code uses (see the manifest). Everything else gets nothing.
-- Tables that do not exist yet in the target database are skipped, so the script is safe at any migration level.
DO $$
DECLARE
  rec record;
  grants text[][] := ARRAY[
    ['ai_usage_log', 'INSERT, SELECT, UPDATE'],
    ['appeal_messages', 'INSERT, SELECT'],
    ['audit_log', 'INSERT, SELECT'],
    ['automation_ingest_checkpoints', 'INSERT, SELECT, UPDATE'],
    ['automation_run_steps', 'INSERT, SELECT'],
    ['automation_runs', 'INSERT, SELECT, UPDATE'],
    ['automation_workflows', 'INSERT, SELECT, UPDATE'],
    ['b2b_abuse_reports', 'INSERT, SELECT, UPDATE'],
    ['b2b_commercial_blocks', 'INSERT, SELECT'],
    ['b2b_commercial_contacts', 'INSERT, SELECT, UPDATE'],
    ['b2b_commercial_listings', 'INSERT, SELECT, UPDATE'],
    ['b2b_commercial_profiles', 'INSERT, SELECT, UPDATE'],
    ['b2b_inquiries', 'INSERT, SELECT'],
    ['b2b_inquiry_preferences', 'DELETE, INSERT, SELECT'],
    ['b2b_message_reads', 'INSERT, SELECT'],
    ['b2b_messages', 'INSERT, SELECT'],
    ['b2b_moderation_actions', 'INSERT, SELECT'],
    ['b2b_notification_reads', 'INSERT, SELECT'],
    ['b2b_notifications', 'INSERT, SELECT'],
    ['b2b_participation_events', 'INSERT, SELECT'],
    ['b2b_participations', 'INSERT, SELECT, UPDATE'],
    ['b2b_partner_marketing_consent_events', 'INSERT, SELECT'],
    ['b2b_partner_marketing_preferences', 'INSERT, SELECT, UPDATE'],
    ['b2b_partnership_events', 'INSERT, SELECT'],
    ['b2b_partnership_request_events', 'INSERT, SELECT'],
    ['b2b_partnership_requests', 'INSERT, SELECT, UPDATE'],
    ['b2b_partnerships', 'INSERT, SELECT, UPDATE'],
    ['b2b_proposal_events', 'INSERT, SELECT'],
    ['b2b_proposals', 'INSERT, SELECT, UPDATE'],
    ['b2b_research_consent_events', 'INSERT, SELECT'],
    ['b2b_research_participations', 'INSERT, SELECT, UPDATE'],
    ['b2b_research_request_events', 'INSERT, SELECT'],
    ['b2b_research_requests', 'INSERT, SELECT, UPDATE'],
    ['b2b_research_responses', 'INSERT, SELECT, UPDATE'],
    ['b2b_terms_acceptance_receipts', 'INSERT, SELECT, UPDATE'],
    ['b2b_terms_documents', 'INSERT, SELECT'],
    ['b2b_terms_lifecycle_events', 'INSERT, SELECT'],
    ['b2b_terms_versions', 'INSERT, SELECT'],
    ['benefit_application_compensations', 'INSERT, SELECT'],
    ['benefit_application_intents', 'INSERT, SELECT, UPDATE'],
    ['benefit_application_transitions', 'INSERT, SELECT'],
    ['benefit_provider_attempts', 'INSERT, SELECT'],
    ['benefit_provider_observations', 'INSERT, SELECT'],
    ['benefit_reconciliation_attempts', 'INSERT, SELECT, UPDATE'],
    ['billing_partner_credit_applications', 'INSERT, SELECT'],
    ['branches', 'INSERT, SELECT, UPDATE'],
    ['business_agreement_acceptances', 'INSERT, SELECT'],
    ['business_appearance', 'INSERT, SELECT, UPDATE'],
    ['business_assets', 'INSERT, SELECT, UPDATE'],
    ['business_categories', 'SELECT'],
    ['business_closure_requests', 'INSERT, SELECT, UPDATE'],
    ['business_customer_memberships', 'INSERT, SELECT, UPDATE'],
    ['business_notification_settings', 'INSERT, SELECT, UPDATE'],
    ['business_post_reports', 'INSERT, SELECT, UPDATE'],
    ['business_posting_acknowledgements', 'INSERT, SELECT'],
    ['business_profile_revision_locations', 'DELETE, INSERT, SELECT'],
    ['business_profile_revision_presentation', 'DELETE, INSERT, SELECT'],
    ['business_profile_revision_translations', 'DELETE, INSERT, SELECT'],
    ['business_profile_revisions', 'INSERT, SELECT, UPDATE'],
    ['business_public_profiles', 'INSERT, SELECT, UPDATE'],
    ['business_rfm_configs', 'INSERT, SELECT, UPDATE'],
    ['business_segments', 'INSERT, SELECT, UPDATE'],
    ['business_subscriptions', 'INSERT, SELECT, UPDATE'],
    ['business_verification_events', 'INSERT, SELECT'],
    ['business_verification_evidence', 'INSERT, SELECT, UPDATE'],
    ['business_verifications', 'INSERT, SELECT, UPDATE'],
    ['businesses', 'INSERT, SELECT, UPDATE'],
    ['communication_campaigns', 'INSERT, SELECT, UPDATE'],
    ['communication_deliveries', 'INSERT, SELECT, UPDATE'],
    ['communication_policies', 'INSERT, SELECT, UPDATE'],
    ['communication_suppressions', 'INSERT, SELECT'],
    ['community_appeal_decisions', 'INSERT, SELECT'],
    ['community_appeals', 'INSERT, SELECT'],
    ['community_business_reviews', 'INSERT, SELECT, UPDATE'],
    ['community_content_reports', 'INSERT, SELECT, UPDATE'],
    ['community_customer_blocks', 'DELETE, INSERT, SELECT'],
    ['community_customer_follows', 'DELETE, INSERT, SELECT'],
    ['community_customer_media', 'INSERT, SELECT, UPDATE'],
    ['community_customer_post_comments', 'INSERT, SELECT, UPDATE'],
    ['community_customer_post_likes', 'DELETE, INSERT, SELECT'],
    ['community_customer_post_revisions', 'INSERT, SELECT, UPDATE'],
    ['community_customer_posts', 'INSERT, SELECT, UPDATE'],
    ['community_customer_profiles', 'INSERT, SELECT, UPDATE'],
    ['community_customer_publications', 'INSERT, SELECT'],
    ['community_customer_reshares', 'DELETE, INSERT, SELECT'],
    ['community_enforcement_actions', 'INSERT, SELECT'],
    ['community_journey_shares', 'INSERT, SELECT, UPDATE'],
    ['community_memberships', 'INSERT, SELECT, UPDATE'],
    ['community_moderation_notices', 'INSERT, SELECT'],
    ['community_notification_preferences', 'INSERT, SELECT, UPDATE'],
    ['community_notifications', 'INSERT, SELECT, UPDATE'],
    ['community_pilot_eligibility_events', 'INSERT, SELECT'],
    ['community_point_accounts', 'INSERT, SELECT, UPDATE'],
    ['community_point_award_decisions', 'INSERT, SELECT, UPDATE'],
    ['community_point_rules', 'INSERT, SELECT, UPDATE'],
    ['community_point_transactions', 'INSERT, SELECT'],
    ['community_publication_decisions', 'INSERT, SELECT'],
    ['community_review_responses', 'INSERT, SELECT, UPDATE'],
    ['community_screening_decisions', 'INSERT, SELECT'],
    ['community_screening_policies', 'SELECT'],
    ['community_terms_current', 'SELECT'],
    ['community_terms_publications', 'SELECT'],
    ['consent_grants', 'INSERT, SELECT, UPDATE'],
    ['conversations', 'INSERT, SELECT, UPDATE'],
    ['critical_incidents', 'INSERT, SELECT, UPDATE'],
    ['customer_action_authorizations', 'INSERT, SELECT, UPDATE'],
    ['customer_auth_challenges', 'INSERT, SELECT, UPDATE'],
    ['customer_auth_events', 'DELETE, INSERT, SELECT'],
    ['customer_credentials', 'INSERT, SELECT, UPDATE'],
    ['customer_deletion_requests', 'INSERT, SELECT, UPDATE'],
    ['customer_guidance_progress', 'INSERT, SELECT'],
    ['customer_invitations', 'INSERT, SELECT, UPDATE'],
    ['customer_notification_categories', 'INSERT, SELECT, UPDATE'],
    ['customer_onboarding_events', 'INSERT, SELECT'],
    ['customer_recovery_attempts', 'INSERT, SELECT, UPDATE'],
    ['customer_recovery_code_sets', 'INSERT, SELECT, UPDATE'],
    ['customer_recovery_codes', 'INSERT, SELECT, UPDATE'],
    ['customer_referral_events', 'INSERT, SELECT'],
    ['customer_referrals', 'INSERT, SELECT'],
    ['customer_refresh_tokens', 'DELETE, INSERT, SELECT, UPDATE'],
    ['customer_reward_notifications', 'INSERT, SELECT, UPDATE'],
    ['customer_sanction_appeals', 'INSERT, SELECT, UPDATE'],
    ['customer_sanctions', 'INSERT, SELECT'],
    ['customer_sessions', 'DELETE, INSERT, SELECT, UPDATE'],
    ['customers', 'INSERT, SELECT, UPDATE'],
    ['discovery_business_participation', 'INSERT, SELECT'],
    ['discovery_customer_interests', 'DELETE, INSERT, SELECT'],
    ['discovery_customer_preferences', 'DELETE, INSERT, SELECT'],
    ['discovery_exposures', 'DELETE, INSERT, SELECT'],
    ['drop_events', 'INSERT, SELECT'],
    ['drop_fulfilment_policies', 'SELECT'],
    ['drop_inventory', 'INSERT, SELECT'],
    ['drop_reservations', 'INSERT, SELECT, UPDATE'],
    ['drop_sponsorship_versions', 'INSERT, SELECT'],
    ['drop_sponsorships', 'INSERT, SELECT, UPDATE'],
    ['email_verification_tokens', 'INSERT, SELECT, UPDATE'],
    ['feedback', 'INSERT, SELECT, UPDATE'],
    ['feedback_answers', 'INSERT, SELECT'],
    ['feedback_form_drafts', 'DELETE, INSERT, SELECT, UPDATE'],
    ['feedback_form_versions', 'INSERT, SELECT'],
    ['feedback_forms', 'INSERT, SELECT'],
    ['feedback_questions', 'INSERT, SELECT'],
    ['feedback_summaries', 'INSERT, SELECT'],
    ['fraud_signals', 'INSERT, SELECT, UPDATE'],
    ['governance_case_evidence', 'INSERT, SELECT'],
    ['governance_cases', 'INSERT, SELECT, UPDATE'],
    ['governance_decision_policies', 'SELECT'],
    ['governance_events', 'INSERT, SELECT'],
    ['governance_operator_events', 'SELECT'],
    ['governance_operators', 'SELECT'],
    ['governance_overrides', 'INSERT, SELECT, UPDATE'],
    ['guided_task_reminder_states', 'INSERT, SELECT, UPDATE'],
    ['heta_provenance_comparisons', 'INSERT, SELECT'],
    ['heta_reconciliation_work', 'INSERT, SELECT, UPDATE'],
    ['heta_record_revisions', 'INSERT, SELECT'],
    ['identity_links', 'INSERT, SELECT, UPDATE'],
    ['integration_connection_events', 'INSERT, SELECT'],
    ['integration_connections', 'INSERT, SELECT, UPDATE'],
    ['kiosk_checkins', 'INSERT, SELECT'],
    ['kiosk_terminals', 'INSERT, SELECT, UPDATE'],
    ['legal_document_events', 'INSERT, SELECT'],
    ['legal_document_versions', 'INSERT, SELECT, UPDATE'],
    ['legal_documents', 'SELECT'],
    ['legal_translation_reports', 'INSERT, SELECT, UPDATE'],
    ['loyalty_accounts', 'INSERT, SELECT, UPDATE'],
    ['loyalty_card_designs', 'INSERT, SELECT, UPDATE'],
    ['loyalty_cashback_ledger', 'INSERT, SELECT'],
    ['loyalty_coalition_liability_entries', 'INSERT, SELECT'],
    ['loyalty_coalition_members', 'INSERT, SELECT, UPDATE'],
    ['loyalty_coalitions', 'INSERT, SELECT, UPDATE'],
    ['loyalty_family_settings', 'INSERT, SELECT, UPDATE'],
    ['loyalty_membership_plans', 'INSERT, SELECT, UPDATE'],
    ['loyalty_memberships', 'INSERT, SELECT, UPDATE'],
    ['loyalty_program_entitlements', 'INSERT, SELECT, UPDATE'],
    ['loyalty_program_events', 'INSERT, SELECT'],
    ['loyalty_program_progress', 'INSERT, SELECT, UPDATE'],
    ['loyalty_program_progress_events', 'INSERT, SELECT'],
    ['loyalty_program_setup', 'INSERT, SELECT, UPDATE'],
    ['loyalty_program_versions', 'INSERT, SELECT'],
    ['loyalty_programs', 'INSERT, SELECT, UPDATE'],
    ['loyalty_purchase_events', 'INSERT, SELECT'],
    ['loyalty_redemption_schedules', 'INSERT, SELECT'],
    ['loyalty_referrals', 'INSERT, SELECT, UPDATE'],
    ['loyalty_rewards', 'INSERT, SELECT, UPDATE'],
    ['loyalty_settings', 'INSERT, SELECT, UPDATE'],
    ['loyalty_starter_drafts', 'INSERT, SELECT, UPDATE'],
    ['loyalty_tiers', 'INSERT, SELECT, UPDATE'],
    ['loyalty_transactions', 'INSERT, SELECT, UPDATE'],
    ['messages', 'INSERT, SELECT, UPDATE'],
    ['network_engagement_events', 'INSERT, SELECT'],
    ['network_follows', 'DELETE, INSERT, SELECT'],
    ['network_official_attachments', 'INSERT, SELECT, UPDATE'],
    ['network_official_media', 'INSERT, SELECT'],
    ['network_official_media_jobs', 'INSERT, SELECT, UPDATE'],
    ['network_official_publications', 'INSERT, SELECT'],
    ['network_post_revisions', 'INSERT, SELECT, UPDATE'],
    ['network_posts', 'INSERT, SELECT, UPDATE'],
    ['network_publishing_delegations', 'INSERT, SELECT, UPDATE'],
    ['network_revision_approvals', 'INSERT, SELECT'],
    ['notification_preferences', 'INSERT, SELECT, UPDATE'],
    ['notifications', 'INSERT, SELECT, UPDATE'],
    ['operational_inbox_preferences', 'INSERT, SELECT, UPDATE'],
    ['operational_inbox_reads', 'INSERT, SELECT, UPDATE'],
    ['orphan_reward_claims', 'INSERT, SELECT, UPDATE'],
    ['orphan_settlement_events', 'INSERT, SELECT'],
    ['orphan_settlements', 'INSERT, SELECT, UPDATE'],
    ['otp_codes', 'DELETE, INSERT, SELECT, UPDATE'],
    ['otp_request_cooldowns', 'DELETE, INSERT, SELECT, UPDATE'],
    ['partner_capability_applications', 'INSERT, SELECT'],
    ['partner_capability_terms', 'SELECT'],
    ['partner_credit_accounts', 'INSERT, SELECT, UPDATE'],
    ['partner_credit_award_decisions', 'INSERT, SELECT, UPDATE'],
    ['partner_credit_award_disputes', 'INSERT, SELECT, UPDATE'],
    ['partner_credit_corrections', 'INSERT, SELECT, UPDATE'],
    ['partner_credit_dispute_events', 'INSERT, SELECT'],
    ['partner_credit_ledger', 'INSERT, SELECT'],
    ['partner_credit_lots', 'INSERT, SELECT, UPDATE'],
    ['partner_credit_policies', 'SELECT'],
    ['partner_credit_recovery_obligations', 'INSERT, SELECT, UPDATE'],
    ['partner_credit_reservations', 'INSERT, SELECT, UPDATE'],
    ['partner_program_enrollments', 'INSERT, SELECT'],
    ['password_reset_tokens', 'INSERT, SELECT, UPDATE'],
    ['permissions', 'INSERT, SELECT'],
    ['platform_announcement_recipients', 'INSERT, SELECT, UPDATE'],
    ['platform_announcements', 'INSERT, SELECT, UPDATE'],
    ['platform_messaging_policy', 'INSERT, SELECT, UPDATE'],
    ['platform_owner_designations', 'SELECT'],
    ['platform_segment_versions', 'INSERT, SELECT'],
    ['platform_segments', 'INSERT, SELECT, UPDATE'],
    ['platform_staff_grants', 'INSERT, SELECT'],
    ['platform_staff_invitations', 'INSERT, SELECT'],
    ['privacy_rights_requests', 'INSERT, SELECT, UPDATE'],
    ['promotion_award_records', 'INSERT, SELECT, UPDATE'],
    ['promotions', 'INSERT, SELECT, UPDATE'],
    ['publication_policy_bundles', 'SELECT'],
    ['qr_codes', 'INSERT, SELECT, UPDATE'],
    ['qr_scan_events', 'INSERT, SELECT'],
    ['qualification_evidence_consumptions', 'INSERT, SELECT'],
    ['qualification_rule_versions', 'INSERT, SELECT, UPDATE'],
    ['quality_attachment_tombstones', 'DELETE, INSERT, SELECT'],
    ['quality_report_attachments', 'INSERT, SELECT'],
    ['quality_report_events', 'INSERT, SELECT'],
    ['quality_report_handling', 'INSERT, SELECT'],
    ['quality_reports', 'INSERT, SELECT'],
    ['refresh_tokens', 'DELETE, INSERT, SELECT, UPDATE'],
    ['role_permissions', 'DELETE, INSERT, SELECT'],
    ['roles', 'INSERT, SELECT, UPDATE'],
    ['s08_allocation_freeze_items', 'INSERT, SELECT'],
    ['s08_allocation_freezes', 'INSERT, SELECT'],
    ['shuffle_allocation_events', 'INSERT, SELECT'],
    ['shuffle_campaign_versions', 'INSERT, SELECT'],
    ['shuffle_campaigns', 'INSERT, SELECT, UPDATE'],
    ['shuffle_drop_allocations', 'INSERT, SELECT'],
    ['shuffle_eligibility_snapshots', 'INSERT, SELECT'],
    ['shuffle_entries', 'INSERT, SELECT, UPDATE'],
    ['shuffle_invitation_events', 'INSERT, SELECT'],
    ['shuffle_invitations', 'INSERT, SELECT, UPDATE'],
    ['shuffle_notification_deliveries', 'INSERT, SELECT'],
    ['shuffle_notification_intents', 'INSERT, SELECT'],
    ['shuffle_selection_results', 'INSERT, SELECT'],
    ['sponsor_application_events', 'SELECT'],
    ['sponsor_applications', 'SELECT'],
    ['staff_guidance_progress', 'INSERT, SELECT'],
    ['staff_mfa_action_proofs', 'INSERT, SELECT, UPDATE'],
    ['staff_mfa_recovery_requests', 'INSERT, SELECT, UPDATE'],
    ['staff_totp_factors', 'INSERT, SELECT, UPDATE'],
    ['stripe_evidence_control_events', 'INSERT, SELECT'],
    ['stripe_evidence_keys', 'INSERT, SELECT'],
    ['stripe_provider_event_conflicts', 'INSERT, SELECT'],
    ['stripe_provider_event_dispositions', 'INSERT, SELECT'],
    ['stripe_provider_events', 'INSERT, SELECT'],
    ['stripe_provider_malformed_receipts', 'INSERT, SELECT'],
    ['stripe_subscription_tier_observations', 'INSERT, SELECT'],
    ['subscription_plans', 'INSERT, SELECT, UPDATE'],
    ['survey_answers', 'INSERT, SELECT'],
    ['survey_campaigns', 'INSERT, SELECT, UPDATE'],
    ['survey_participations', 'INSERT, SELECT, UPDATE'],
    ['survey_questions', 'INSERT, SELECT'],
    ['survey_versions', 'INSERT, SELECT, UPDATE'],
    ['surveys', 'INSERT, SELECT, UPDATE'],
    ['tcsa_discovery_preferences', 'INSERT, SELECT'],
    ['tcsa_evidence_consumptions', 'INSERT, SELECT'],
    ['tcsa_product_sales', 'INSERT, SELECT'],
    ['tcsa_publication_reviews', 'INSERT, SELECT'],
    ['tcsa_publications', 'INSERT, SELECT'],
    ['tcsa_ticket_redemptions', 'INSERT, SELECT'],
    ['tcsa_tickets', 'INSERT, SELECT'],
    ['tcsa_usage_events', 'INSERT, SELECT'],
    ['team_invitations', 'INSERT, SELECT, UPDATE'],
    ['tentaship_badge_awards', 'INSERT, SELECT'],
    ['tentaship_badge_definition_versions', 'INSERT, SELECT, UPDATE'],
    ['tentaship_badge_definitions', 'INSERT, SELECT'],
    ['tentaship_badge_revocations', 'INSERT, SELECT'],
    ['translation_correction_events', 'INSERT, SELECT'],
    ['translation_corrections', 'INSERT, SELECT'],
    ['translation_notice_acknowledgements', 'INSERT, SELECT'],
    ['user_business_roles', 'INSERT, SELECT, UPDATE'],
    ['users', 'INSERT, SELECT, UPDATE'],
    ['visit_sessions', 'INSERT, SELECT, UPDATE']
  ];
  i int;
BEGIN
  FOR i IN 1 .. array_length(grants, 1) LOOP
    IF to_regclass('public.' || grants[i][1]) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM echogrid_app_runtime', grants[i][1]);
      EXECUTE format('GRANT %s ON TABLE public.%I TO echogrid_app_runtime', grants[i][2], grants[i][1]);
    END IF;
  END LOOP;
END
$$;

-- Column-level UPDATE (STG-DB-02): only the listed columns of the listed tables, never table-wide UPDATE.
DO $$
DECLARE
  cols text[][] := ARRAY[
    ['b2b_inquiries', 'status, closed_by, closed_at'],
    ['b2b_inquiry_preferences', 'updated_at'],
    ['customer_guidance_progress', 'revision, state, updated_at'],
    ['customer_referrals', 'attributed_at'],
    ['discovery_business_participation', 'consented_at, consented_by, disclosure_version, status, updated_at, withdrawn_at, withdrawn_by'],
    ['discovery_customer_preferences', 'city, country_code, region, updated_at'],
    ['discovery_exposures', 'opened_at'],
    ['loyalty_purchase_events', 'payment_status'],
    ['loyalty_redemption_schedules', 'configuration, updated_at'],
    ['partner_capability_applications', 'status, updated_at, updated_by'],
    ['platform_staff_grants', 'revoke_reason, revoked_at, revoked_by_user_id'],
    ['platform_staff_invitations', 'accepted_at, accepted_by_user_id, revoke_reason, revoked_at, revoked_by_user_id'],
    ['quality_report_attachments', 'scan_status, scanned_at'],
    ['quality_report_handling', 'assignee_user_id, escalated_at, legal_hold, priority, retention_class, updated_at'],
    ['quality_reports', 'duplicate_of_id, public_message, status, updated_at'],
    ['staff_guidance_progress', 'revision, state, updated_at'],
    ['tcsa_discovery_preferences', 'discover_community, discover_network, updated_at'],
    ['tcsa_publications', 'closed_at, status'],
    ['tcsa_tickets', 'activated_at, redeemed_at, state'],
    ['translation_corrections', 'approved_by_user_id, release_reference, status, updated_at']
  ];
  i int;
BEGIN
  FOR i IN 1 .. array_length(cols, 1) LOOP
    IF cols[i][1] <> '' AND to_regclass('public.' || cols[i][1]) IS NOT NULL THEN
      EXECUTE format('GRANT UPDATE (%s) ON TABLE public.%I TO echogrid_app_runtime', cols[i][2], cols[i][1]);
    END IF;
  END LOOP;
END
$$;

-- Tables the runtime must NOT touch (dedicated-role families, operator-only tables, dormant tables): explicitly revoked.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['business_category_translations', 'business_exit_cohort', 'business_exit_evidence', 'business_exit_occurrences', 'business_exit_policies', 'gov_eng_complaint_events', 'gov_eng_complaints', 'gov_eng_support_appeals', 'gov_eng_support_case_events', 'gov_eng_support_cases', 'identity_merge_cases', 'legal_holds', 'loyalty_account_reports', 'onboarding_erasure_operations', 'partner_credit_multiunit_lot_allocations', 'partner_credit_multiunit_movements', 'partner_credit_settlement_authorizations', 'privacy_request_transitions', 'privacy_requests', 'retention_policies', 'retention_runs', 'settlement_custody_authorization_links', 'signed_evidence_events', 'signed_evidence_records', 'stripe_read_authorization_events', 'stripe_read_authorization_policy', 'stripe_read_authorizations', 'stripe_read_policy_changes', 'stripe_read_policy_events'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM echogrid_app_runtime', t);
    END IF;
  END LOOP;
END
$$;

-- Sequences used by the tables above (ids); nothing else.
DO $$
DECLARE s text;
BEGIN
  FOREACH s IN ARRAY ARRAY['benefit_application_transitions_seq_seq', 'community_pilot_eligibility_events_seq_seq', 'partner_credit_dispute_events_seq_seq', 'stripe_evidence_control_events_seq_seq', 'stripe_provider_event_dispositions_seq_seq'] LOOP
    IF to_regclass('public.' || s) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON SEQUENCE public.%I FROM echogrid_app_runtime', s);
      EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE public.%I TO echogrid_app_runtime', s);
    END IF;
  END LOOP;
END
$$;

-- Attach the login. INHERIT is required for the login to use the group's grants; the group is a member of nothing.
GRANT echogrid_app_runtime TO REPLACE_WITH_RUNTIME_LOGIN;
