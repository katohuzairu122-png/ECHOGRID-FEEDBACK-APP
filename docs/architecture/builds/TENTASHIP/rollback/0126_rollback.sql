-- ROLLBACK EVIDENCE for migration 0126 (automation_workflows, automation_runs, automation_run_steps). NOT EXECUTED against any shared database. Run only on Owner instruction,
-- in a transaction, after a restore point. 0126 is purely additive (three tables, four guard functions, seven triggers). It refuses to run once any row exists, because dropping
-- the tables deletes the only record of what automations did for customers. Afterwards delete the newest drizzle ledger row (0126).
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM automation_workflows) OR EXISTS (SELECT 1 FROM automation_runs) OR EXISTS (SELECT 1 FROM automation_run_steps) THEN
    RAISE EXCEPTION '0126 rollback refused: automation rows exist and would be deleted';
  END IF;
END
$$;
DROP TRIGGER automation_runs_tenant_check_trg ON automation_runs;
DROP TRIGGER automation_run_steps_no_truncate ON automation_run_steps;
DROP TRIGGER automation_run_steps_guard_trg ON automation_run_steps;
DROP TRIGGER automation_runs_no_truncate ON automation_runs;
DROP TRIGGER automation_runs_guard_trg ON automation_runs;
DROP TRIGGER automation_workflows_no_truncate ON automation_workflows;
DROP TRIGGER automation_workflows_guard_trg ON automation_workflows;
DROP FUNCTION automation_runs_tenant_check();
DROP FUNCTION automation_run_steps_guard();
DROP FUNCTION automation_runs_guard();
DROP FUNCTION automation_workflows_guard();
DROP TABLE automation_run_steps;
DROP TABLE automation_runs;
DROP TABLE automation_workflows;
COMMIT;
