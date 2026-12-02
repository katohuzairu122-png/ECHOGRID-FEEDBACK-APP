import { pgTable, uuid, text, integer, jsonb, timestamp, uniqueIndex, index, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { businesses } from './businesses';
import { customers } from './customers';

/**
 * CONT-07 automation persistence (migration 0126, NOT applied anywhere). A workflow's DEFINITION is data (see automation/workflow-definition.ts) and is
 * immutable once it leaves draft; a change is a new workflow row. A run is one customer's pass through one workflow; its idempotency key is unique, so the
 * same trigger event can never start it twice. Run steps are an append-only record: one row per (run, step), which is what makes an action happen at most
 * once. No row of any of these tables is ever deleted.
 */
export const AUTOMATION_WORKFLOW_STATUSES = ['draft', 'enabled', 'paused', 'archived'] as const;
export const AUTOMATION_RUN_STATUSES = ['waiting', 'completed', 'stopped', 'failed', 'cancelled'] as const;

export const automationWorkflows = pgTable(
  'automation_workflows',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    trigger: text('trigger').notNull(),
    definition: jsonb('definition').$type<Record<string, unknown>>().notNull(),
    maxRunsPerCustomer: integer('max_runs_per_customer').notNull(),
    status: text('status').notNull().default('draft'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    enabledAt: timestamp('enabled_at', { withTimezone: true }),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
  },
  (t) => [
    index('automation_workflows_business_status_idx').on(t.businessId, t.status),
    check('automation_workflows_status_check', sql`${t.status} IN ('draft', 'enabled', 'paused', 'archived')`),
    check('automation_workflows_name_check', sql`char_length(${t.name}) BETWEEN 1 AND 80`),
    check('automation_workflows_max_runs_check', sql`${t.maxRunsPerCustomer} BETWEEN 1 AND 100`),
  ],
);

export const automationRuns = pgTable(
  'automation_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
    workflowId: uuid('workflow_id').notNull().references(() => automationWorkflows.id, { onDelete: 'restrict' }),
    customerId: uuid('customer_id').notNull().references(() => customers.id, { onDelete: 'restrict' }),
    sourceEventId: text('source_event_id').notNull(),
    /** Facts the producing event supplied (segment, tier, branch, consent ...), kept so a run resumed after a delay evaluates the same facts. */
    facts: jsonb('facts').$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    idempotencyKey: text('idempotency_key').notNull(),
    status: text('status').notNull().default('waiting'),
    stepIndex: integer('step_index').notNull().default(0),
    attempts: integer('attempts').notNull().default(0),
    nextRunAt: timestamp('next_run_at', { withTimezone: true }),
    lastError: text('last_error'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('automation_runs_idempotency_uq').on(t.idempotencyKey),
    index('automation_runs_due_idx').on(t.nextRunAt).where(sql`${t.status} = 'waiting'`),
    index('automation_runs_workflow_customer_idx').on(t.workflowId, t.customerId),
    index('automation_runs_business_idx').on(t.businessId, t.startedAt),
    check('automation_runs_status_check', sql`${t.status} IN ('waiting', 'completed', 'stopped', 'failed', 'cancelled')`),
    check('automation_runs_attempts_check', sql`${t.attempts} BETWEEN 0 AND 10`),
    check('automation_runs_finished_check', sql`(${t.status} IN ('waiting')) = (${t.finishedAt} IS NULL)`),
  ],
);

export const automationRunSteps = pgTable(
  'automation_run_steps',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id').notNull().references(() => automationRuns.id, { onDelete: 'restrict' }),
    stepId: text('step_id').notNull(),
    outcome: text('outcome').notNull(),
    detail: jsonb('detail').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('automation_run_steps_run_step_uq').on(t.runId, t.stepId),
    index('automation_run_steps_run_idx').on(t.runId),
  ],
);
