ALTER TABLE "identity_merge_cases" ADD COLUMN "rollback_dependents" jsonb;--> statement-breakpoint
ALTER TABLE "identity_merge_cases" ADD COLUMN "rollback_justification" text;--> statement-breakpoint
ALTER TABLE "identity_merge_cases" ADD COLUMN "rollback_mfa_verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "identity_merge_cases" ADD COLUMN "rollback_mfa_verified_by_user_id" uuid;--> statement-breakpoint
ALTER TABLE "identity_merge_cases" ADD CONSTRAINT "identity_merge_cases_rollback_mfa_verified_by_user_id_users_id_fk" FOREIGN KEY ("rollback_mfa_verified_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity_merge_cases" ADD CONSTRAINT "identity_merge_cases_executor_distinct" CHECK ("identity_merge_cases"."executed_by_user_id" IS NULL OR ("identity_merge_cases"."executed_by_user_id" <> "identity_merge_cases"."proposed_by_user_id" AND ("identity_merge_cases"."approved_by_user_id" IS NULL OR "identity_merge_cases"."executed_by_user_id" <> "identity_merge_cases"."approved_by_user_id")));--> statement-breakpoint
ALTER TABLE "identity_merge_cases" ADD CONSTRAINT "identity_merge_cases_executor_mfa" CHECK ("identity_merge_cases"."status" NOT IN ('executed','rolled_back') OR ("identity_merge_cases"."executed_by_user_id" IS NOT NULL AND "identity_merge_cases"."mfa_verified_by_user_id" = "identity_merge_cases"."executed_by_user_id"));--> statement-breakpoint
ALTER TABLE "identity_merge_cases" ADD CONSTRAINT "identity_merge_cases_mfa_fresh_at_execution" CHECK ("identity_merge_cases"."status" NOT IN ('executed','rolled_back') OR ("identity_merge_cases"."mfa_verified_at" <= "identity_merge_cases"."executed_at" AND "identity_merge_cases"."executed_at" - "identity_merge_cases"."mfa_verified_at" <= interval '15 minutes'));--> statement-breakpoint
ALTER TABLE "identity_merge_cases" ADD CONSTRAINT "identity_merge_cases_rollback_evidence" CHECK ("identity_merge_cases"."status" <> 'rolled_back' OR (char_length("identity_merge_cases"."rollback_justification") BETWEEN 10 AND 500 AND "identity_merge_cases"."rolled_back_by_user_id" IS NOT NULL AND "identity_merge_cases"."rollback_mfa_verified_at" IS NOT NULL AND "identity_merge_cases"."rollback_mfa_verified_by_user_id" = "identity_merge_cases"."rolled_back_by_user_id" AND "identity_merge_cases"."rollback_mfa_verified_at" <= "identity_merge_cases"."rolled_back_at" AND "identity_merge_cases"."rolled_back_at" - "identity_merge_cases"."rollback_mfa_verified_at" <= interval '15 minutes'));
--> statement-breakpoint
-- HFR-12-R01C: a merge case is evidence. It is never deleted; a cancelled or rolled-back case is final; an executed case may only move to rolled_back (recording the rollback evidence) and its executed evidence can never change.
CREATE OR REPLACE FUNCTION identity_merge_cases_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'identity_merge_cases rows are never deleted' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status IN ('cancelled', 'rolled_back') THEN
    RAISE EXCEPTION 'identity_merge_cases: a % case is final', OLD.status USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status = 'executed' THEN
    IF NEW.status <> 'rolled_back' THEN
      RAISE EXCEPTION 'identity_merge_cases: an executed case can only be rolled back' USING ERRCODE = 'check_violation';
    END IF;
    IF (to_jsonb(NEW) - 'status' - 'rolled_back_by_user_id' - 'rolled_back_at' - 'rollback_justification' - 'rollback_mfa_verified_at' - 'rollback_mfa_verified_by_user_id')
       IS DISTINCT FROM (to_jsonb(OLD) - 'status' - 'rolled_back_by_user_id' - 'rolled_back_at' - 'rollback_justification' - 'rollback_mfa_verified_at' - 'rollback_mfa_verified_by_user_id') THEN
      RAISE EXCEPTION 'identity_merge_cases: executed evidence is immutable' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END
$fn$;
--> statement-breakpoint
CREATE TRIGGER identity_merge_cases_guard_trg BEFORE UPDATE OR DELETE ON identity_merge_cases FOR EACH ROW EXECUTE FUNCTION identity_merge_cases_guard();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION identity_merge_truncate_denied() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  RAISE EXCEPTION 'identity_merge_cases evidence cannot be truncated' USING ERRCODE = 'check_violation';
END
$fn$;
--> statement-breakpoint
CREATE TRIGGER identity_merge_cases_no_truncate BEFORE TRUNCATE ON identity_merge_cases FOR EACH STATEMENT EXECUTE FUNCTION identity_merge_truncate_denied();
--> statement-breakpoint
ALTER TABLE identity_merge_cases ENABLE ALWAYS TRIGGER identity_merge_cases_no_truncate;
--> statement-breakpoint
ALTER TABLE identity_merge_cases ENABLE ALWAYS TRIGGER identity_merge_cases_guard_trg;
