-- Run only in the existing isolated CI database as the synthetic schema owner.
-- No production credentials or provider connection. The role is a synthetic non-login.
DO $$
BEGIN
 IF current_database()<>'echogrid_ci_gov_eng' THEN RAISE EXCEPTION 'not isolated acceptance database'; END IF;
END; $$;
CREATE ROLE gov_ops_ci_restricted NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
\set governance_role gov_ops_ci_restricted
\ir gov-ops-role-proposal.sql
SET ROLE gov_ops_ci_restricted;
DO $$
BEGIN
 IF has_table_privilege(current_user,'public.audit_log','SELECT') OR has_table_privilege(current_user,'public.audit_log','INSERT')
 OR has_column_privilege(current_user,'public.users','password_hash','SELECT')
 OR has_table_privilege(current_user,'public.customers','SELECT')
 OR has_table_privilege(current_user,'public.gov_eng_complaint_events','UPDATE')
 OR has_table_privilege(current_user,'public.gov_eng_complaints','DELETE')
 OR has_table_privilege(current_user,'public.gov_eng_support_appeals','TRUNCATE')
 THEN RAISE EXCEPTION 'governance role outside approved proposal'; END IF;
 IF NOT has_table_privilege(current_user,'public.gov_eng_support_audit','SELECT')
 OR NOT has_table_privilege(current_user,'public.gov_eng_support_audit','INSERT')
 OR NOT has_column_privilege(current_user,'public.gov_eng_complaints','status','UPDATE')
 THEN RAISE EXCEPTION 'missing scoped governance permission'; END IF;
END; $$;
-- The view must refuse an unrelated audit event, even from the dedicated role.
DO $$
BEGIN
 BEGIN
  INSERT INTO public.gov_eng_support_audit(actor_user_id,action,entity_type,metadata) VALUES('10000000-0000-4000-8000-000000000001','unrelated.action','other','{}');
  RAISE EXCEPTION 'scoped view accepted unrelated audit';
 EXCEPTION WHEN with_check_option_violation THEN NULL;
 END;
END; $$;
SELECT count(*) AS scoped_support_evidence FROM public.gov_eng_support_audit WHERE entity_type='support_case';
RESET ROLE;
-- Keep disposable backup/restore independent of the CI-only role; remove all role grants before dumping.
DROP OWNED BY gov_ops_ci_restricted;
DROP ROLE gov_ops_ci_restricted;
