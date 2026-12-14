-- PROPOSAL ONLY. Do not execute on shared databases without separately approved GE-D02/D04/D11/D13.
-- Create dedicated LOGIN via secure provider operation, NO role membership, not the migrator.
-- For staging use tentaship_gov_ops_staging; production use tentaship_gov_ops_production.
-- psql -v governance_role=<approved dedicated role> ...; never include credentials.
-- The ordinary echogrid_app_runtime remains NO_ACCESS to governance tables.
BEGIN;
GRANT USAGE ON SCHEMA public TO :"governance_role";
GRANT SELECT, INSERT ON TABLE gov_eng_support_cases TO :"governance_role";
GRANT UPDATE (status,revision,updated_at) ON TABLE gov_eng_support_cases TO :"governance_role";
GRANT SELECT, INSERT ON TABLE gov_eng_support_case_events TO :"governance_role";
GRANT SELECT, INSERT ON TABLE gov_eng_support_appeals TO :"governance_role";
GRANT UPDATE (status,revision,reviewed_by,reviewed_at) ON TABLE gov_eng_support_appeals TO :"governance_role";
GRANT SELECT, INSERT ON TABLE gov_eng_complaints TO :"governance_role";
GRANT UPDATE (status,assigned_to,revision,outcome,updated_at) ON TABLE gov_eng_complaints TO :"governance_role";
GRANT SELECT, INSERT ON TABLE gov_eng_complaint_events TO :"governance_role";
GRANT SELECT (id,status,is_deleted,managed_business_id,platform_role) ON TABLE users TO :"governance_role";
GRANT SELECT (user_id,business_id,role_id,branch_id,deleted_at) ON TABLE user_business_roles TO :"governance_role";
GRANT SELECT (id,business_id,is_system,name,is_deleted) ON TABLE roles TO :"governance_role";
GRANT SELECT (customer_id,business_id) ON TABLE business_customer_memberships TO :"governance_role";
-- This read grant exposes audit actor/entity IDs across domains; must be replaced with
-- a scoped support-transition view or independently approved as a residual risk before live use.
GRANT SELECT (actor_user_id,action,entity_type,entity_id) ON TABLE audit_log TO :"governance_role";
GRANT INSERT ON TABLE audit_log TO :"governance_role";
COMMIT;
-- No DELETE, TRUNCATE, ownership, role membership or provider tokens.
