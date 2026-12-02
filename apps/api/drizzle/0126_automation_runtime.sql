CREATE TABLE "automation_run_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"step_id" text NOT NULL,
	"outcome" text NOT NULL,
	"detail" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "automation_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"workflow_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"source_event_id" text NOT NULL,
	"facts" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"idempotency_key" text NOT NULL,
	"status" text DEFAULT 'waiting' NOT NULL,
	"step_index" integer DEFAULT 0 NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_run_at" timestamp with time zone,
	"last_error" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "automation_runs_status_check" CHECK ("automation_runs"."status" IN ('waiting', 'completed', 'stopped', 'failed', 'cancelled')),
	CONSTRAINT "automation_runs_attempts_check" CHECK ("automation_runs"."attempts" BETWEEN 0 AND 10),
	CONSTRAINT "automation_runs_finished_check" CHECK (("automation_runs"."status" IN ('waiting')) = ("automation_runs"."finished_at" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "automation_workflows" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"name" text NOT NULL,
	"trigger" text NOT NULL,
	"definition" jsonb NOT NULL,
	"max_runs_per_customer" integer NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"enabled_at" timestamp with time zone,
	"archived_at" timestamp with time zone,
	CONSTRAINT "automation_workflows_status_check" CHECK ("automation_workflows"."status" IN ('draft', 'enabled', 'paused', 'archived')),
	CONSTRAINT "automation_workflows_name_check" CHECK (char_length("automation_workflows"."name") BETWEEN 1 AND 80),
	CONSTRAINT "automation_workflows_max_runs_check" CHECK ("automation_workflows"."max_runs_per_customer" BETWEEN 1 AND 100)
);
--> statement-breakpoint
ALTER TABLE "automation_run_steps" ADD CONSTRAINT "automation_run_steps_run_id_automation_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."automation_runs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "automation_runs" ADD CONSTRAINT "automation_runs_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "automation_runs" ADD CONSTRAINT "automation_runs_workflow_id_automation_workflows_id_fk" FOREIGN KEY ("workflow_id") REFERENCES "public"."automation_workflows"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "automation_runs" ADD CONSTRAINT "automation_runs_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "automation_workflows" ADD CONSTRAINT "automation_workflows_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "automation_run_steps_run_step_uq" ON "automation_run_steps" USING btree ("run_id","step_id");--> statement-breakpoint
CREATE INDEX "automation_run_steps_run_idx" ON "automation_run_steps" USING btree ("run_id");--> statement-breakpoint
CREATE UNIQUE INDEX "automation_runs_idempotency_uq" ON "automation_runs" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "automation_runs_due_idx" ON "automation_runs" USING btree ("next_run_at") WHERE "automation_runs"."status" = 'waiting';--> statement-breakpoint
CREATE INDEX "automation_runs_workflow_customer_idx" ON "automation_runs" USING btree ("workflow_id","customer_id");--> statement-breakpoint
CREATE INDEX "automation_runs_business_idx" ON "automation_runs" USING btree ("business_id","started_at");--> statement-breakpoint
CREATE INDEX "automation_workflows_business_status_idx" ON "automation_workflows" USING btree ("business_id","status");--> statement-breakpoint
CREATE FUNCTION automation_workflows_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'automation rows are never deleted or truncated';
  END IF;
  IF NEW.business_id <> OLD.business_id OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'automation_workflows ownership is immutable';
  END IF;
  IF OLD.status <> 'draft' AND (NEW.definition <> OLD.definition OR NEW.trigger <> OLD.trigger OR NEW.max_runs_per_customer <> OLD.max_runs_per_customer OR NEW.name <> OLD.name) THEN
    RAISE EXCEPTION 'an automation workflow cannot change once it has left draft (create a new one)';
  END IF;
  IF OLD.status = 'archived' AND NEW.status <> 'archived' THEN
    RAISE EXCEPTION 'an archived automation workflow cannot be revived';
  END IF;
  IF NEW.status = 'draft' AND OLD.status <> 'draft' THEN
    RAISE EXCEPTION 'an automation workflow cannot return to draft';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE FUNCTION automation_runs_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'automation rows are never deleted or truncated';
  END IF;
  IF NEW.business_id <> OLD.business_id OR NEW.workflow_id <> OLD.workflow_id OR NEW.customer_id <> OLD.customer_id
     OR NEW.source_event_id <> OLD.source_event_id OR NEW.idempotency_key <> OLD.idempotency_key OR NEW.started_at <> OLD.started_at OR NEW.facts <> OLD.facts THEN
    RAISE EXCEPTION 'automation_runs identity is immutable';
  END IF;
  IF OLD.status <> 'waiting' THEN
    RAISE EXCEPTION 'a finished automation run cannot change';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE FUNCTION automation_runs_tenant_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM automation_workflows w WHERE w.id = NEW.workflow_id AND w.business_id = NEW.business_id) THEN
    RAISE EXCEPTION 'an automation run must belong to the same business as its workflow';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE FUNCTION automation_run_steps_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'automation_run_steps is append-only';
END
$$;
--> statement-breakpoint
CREATE TRIGGER automation_workflows_guard_trg BEFORE UPDATE OR DELETE ON automation_workflows FOR EACH ROW EXECUTE FUNCTION automation_workflows_guard();
--> statement-breakpoint
ALTER TABLE automation_workflows ENABLE ALWAYS TRIGGER automation_workflows_guard_trg;
--> statement-breakpoint
CREATE TRIGGER automation_workflows_no_truncate BEFORE TRUNCATE ON automation_workflows FOR EACH STATEMENT EXECUTE FUNCTION automation_workflows_guard();
--> statement-breakpoint
ALTER TABLE automation_workflows ENABLE ALWAYS TRIGGER automation_workflows_no_truncate;
--> statement-breakpoint
CREATE TRIGGER automation_runs_guard_trg BEFORE UPDATE OR DELETE ON automation_runs FOR EACH ROW EXECUTE FUNCTION automation_runs_guard();
--> statement-breakpoint
ALTER TABLE automation_runs ENABLE ALWAYS TRIGGER automation_runs_guard_trg;
--> statement-breakpoint
CREATE TRIGGER automation_runs_no_truncate BEFORE TRUNCATE ON automation_runs FOR EACH STATEMENT EXECUTE FUNCTION automation_runs_guard();
--> statement-breakpoint
ALTER TABLE automation_runs ENABLE ALWAYS TRIGGER automation_runs_no_truncate;
--> statement-breakpoint
CREATE TRIGGER automation_run_steps_guard_trg BEFORE UPDATE OR DELETE ON automation_run_steps FOR EACH ROW EXECUTE FUNCTION automation_run_steps_guard();
--> statement-breakpoint
ALTER TABLE automation_run_steps ENABLE ALWAYS TRIGGER automation_run_steps_guard_trg;
--> statement-breakpoint
CREATE TRIGGER automation_run_steps_no_truncate BEFORE TRUNCATE ON automation_run_steps FOR EACH STATEMENT EXECUTE FUNCTION automation_run_steps_guard();
--> statement-breakpoint
ALTER TABLE automation_run_steps ENABLE ALWAYS TRIGGER automation_run_steps_no_truncate;
--> statement-breakpoint
CREATE TRIGGER automation_runs_tenant_check_trg BEFORE INSERT ON automation_runs FOR EACH ROW EXECUTE FUNCTION automation_runs_tenant_check();
--> statement-breakpoint
ALTER TABLE automation_runs ENABLE ALWAYS TRIGGER automation_runs_tenant_check_trg;
