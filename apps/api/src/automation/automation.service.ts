/**
 * CONT-07: persistence and orchestration for automation (CCP-10). Definitions are validated by the pure `validateWorkflow`; enabling is refused while it would
 * create an automation loop (`findAutomationLoops`); trigger events start at most one run per (workflow version, customer, source event) and at most
 * `maxRunsPerCustomer` per customer; due runs are advanced one at a time under a row lock (SKIP LOCKED), so concurrent workers never double-run a step and a
 * cancellation always wins over an in-flight advance. Executors are injected: only the synthetic one ships, so nothing here reaches a customer.
 */
import { and, asc, count, eq, gte, lt, lte, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { automationRuns, automationRunSteps, automationWorkflows } from '../db/schema/automation';
import { businessCustomerMemberships } from '../db/schema/business-customer-memberships';
import { loyaltyPurchaseEvents } from '../db/schema/loyalty-purchase-events';
import { AppError } from '../lib/errors';
import { purchaseToEvents } from './automation-events';
import { advanceRun, type ActionExecutor } from './automation-runner';
import {
  MESSAGE_CHANNELS, WORKFLOW_TRIGGERS, WorkflowDefinitionError, findAutomationLoops, runIdempotencyKey, validateWorkflow,
  type PreviewContext, type WorkflowDefinition, type WorkflowTrigger,
} from './workflow-definition';

export type WorkflowRow = typeof automationWorkflows.$inferSelect;
export type RunRow = typeof automationRuns.$inferSelect;

export const EVENT_FACT_KEYS = ['segment', 'tierId', 'branchId', 'programmeId', 'purchaseAmountMinor', 'daysSinceLastPurchase', 'consent'] as const;

/** Reduces producer-supplied facts to the known keys with safe types. Unknown keys are dropped; consent defaults to none (messages are then blocked). */
export function sanitiseFacts(input: Record<string, unknown> | undefined): Record<string, unknown> {
  const f = input ?? {};
  const out: Record<string, unknown> = {};
  for (const k of ['segment', 'tierId', 'branchId', 'programmeId'] as const) if (typeof f[k] === 'string' && (f[k] as string).length <= 64) out[k] = f[k];
  if (typeof f.purchaseAmountMinor === 'string' && /^\d{1,15}$/.test(f.purchaseAmountMinor)) out.purchaseAmountMinor = f.purchaseAmountMinor;
  if (typeof f.daysSinceLastPurchase === 'number' && Number.isInteger(f.daysSinceLastPurchase) && f.daysSinceLastPurchase >= 0) out.daysSinceLastPurchase = f.daysSinceLastPurchase;
  const consent: Record<string, boolean> = {};
  if (f.consent && typeof f.consent === 'object') for (const ch of MESSAGE_CHANNELS) if ((f.consent as Record<string, unknown>)[ch] === true) consent[ch] = true;
  out.consent = consent;
  return out;
}

export function contextFromFacts(facts: Record<string, unknown>): PreviewContext {
  const ctx: PreviewContext = { consent: (facts.consent as PreviewContext['consent']) ?? {} };
  for (const k of ['segment', 'tierId', 'branchId', 'programmeId'] as const) if (typeof facts[k] === 'string') ctx[k] = facts[k] as string;
  if (typeof facts.purchaseAmountMinor === 'string') ctx.purchaseAmountMinor = BigInt(facts.purchaseAmountMinor);
  if (typeof facts.daysSinceLastPurchase === 'number') ctx.daysSinceLastPurchase = facts.daysSinceLastPurchase;
  return ctx;
}

function parseDefinition(input: unknown): WorkflowDefinition {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new AppError('The workflow must be an object.', 422, 'WORKFLOW_INVALID');
  try {
    validateWorkflow(input as WorkflowDefinition);
    return input as WorkflowDefinition;
  } catch (error) {
    if (error instanceof WorkflowDefinitionError) throw new AppError(error.message, 422, 'WORKFLOW_INVALID');
    throw new AppError('The workflow is not valid.', 422, 'WORKFLOW_INVALID');
  }
}

export interface EventResult { started: number; duplicates: number; limited: number; skippedNotMember: number }

export class AutomationService {
  constructor(private readonly db: Db) {}

  async createWorkflow(businessId: string, actorUserId: string, name: string, input: unknown): Promise<WorkflowRow> {
    const trimmed = name.trim();
    if (trimmed.length < 1 || trimmed.length > 80) throw new AppError('The name must be 1 to 80 characters.', 422, 'WORKFLOW_INVALID');
    const def = parseDefinition(input);
    const [row] = await this.db.insert(automationWorkflows).values({
      businessId, name: trimmed, trigger: def.trigger, definition: def as unknown as Record<string, unknown>, maxRunsPerCustomer: def.maxRunsPerCustomer, status: 'draft', createdBy: actorUserId,
    }).returning();
    return row!;
  }

  async list(businessId: string): Promise<WorkflowRow[]> {
    return this.db.select().from(automationWorkflows).where(eq(automationWorkflows.businessId, businessId)).orderBy(asc(automationWorkflows.createdAt));
  }

  async getWorkflow(businessId: string, id: string): Promise<WorkflowRow> {
    const [row] = await this.db.select().from(automationWorkflows).where(and(eq(automationWorkflows.id, id), eq(automationWorkflows.businessId, businessId))).limit(1);
    if (!row) throw new AppError('Workflow not found.', 404, 'NOT_FOUND');
    return row;
  }

  /** Enables a draft or paused workflow unless that would create an automation loop among this business's enabled workflows. */
  async enable(businessId: string, id: string): Promise<WorkflowRow> {
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT id FROM businesses WHERE id = ${businessId} FOR UPDATE`);
      const [row] = await tx.select().from(automationWorkflows).where(and(eq(automationWorkflows.id, id), eq(automationWorkflows.businessId, businessId))).limit(1);
      if (!row) throw new AppError('Workflow not found.', 404, 'NOT_FOUND');
      if (row.status !== 'draft' && row.status !== 'paused') throw new AppError('Only a draft or paused workflow can be enabled.', 409, 'WORKFLOW_NOT_ENABLEABLE');
      const enabled = await tx.select().from(automationWorkflows).where(and(eq(automationWorkflows.businessId, businessId), eq(automationWorkflows.status, 'enabled')));
      const candidates = [...enabled.filter((w) => w.id !== id), row].map((w) => ({ id: w.id, definition: w.definition as unknown as WorkflowDefinition }));
      if (findAutomationLoops(candidates).includes(id)) throw new AppError('Enabling this workflow would create an automation loop.', 409, 'AUTOMATION_LOOP');
      const [updated] = await tx.update(automationWorkflows).set({ status: 'enabled', enabledAt: row.enabledAt ?? new Date() }).where(eq(automationWorkflows.id, id)).returning();
      return updated!;
    });
  }

  async pause(businessId: string, id: string): Promise<WorkflowRow> {
    const row = await this.getWorkflow(businessId, id);
    if (row.status !== 'enabled') throw new AppError('Only an enabled workflow can be paused.', 409, 'WORKFLOW_NOT_ENABLED');
    const [updated] = await this.db.update(automationWorkflows).set({ status: 'paused' }).where(eq(automationWorkflows.id, id)).returning();
    return updated!;
  }

  async archive(businessId: string, id: string): Promise<WorkflowRow> {
    const row = await this.getWorkflow(businessId, id);
    if (row.status === 'archived') throw new AppError('Already archived.', 409, 'WORKFLOW_ARCHIVED');
    const [updated] = await this.db.update(automationWorkflows).set({ status: 'archived', archivedAt: new Date() }).where(eq(automationWorkflows.id, id)).returning();
    return updated!;
  }

  /**
   * Event capture: starts a run for every ENABLED workflow of this business with this trigger. Only an ACTIVE member of this business can start a run;
   * the same source event never starts a workflow twice (unique idempotency key); a customer never exceeds `maxRunsPerCustomer`.
   */
  async recordEvent(businessId: string, event: { trigger: WorkflowTrigger; customerId: string; sourceEventId: string; facts?: Record<string, unknown> | undefined }, now: Date): Promise<EventResult> {
    if (!(WORKFLOW_TRIGGERS as readonly string[]).includes(event.trigger)) throw new AppError('Unknown trigger.', 422, 'TRIGGER_INVALID');
    if (event.sourceEventId.length < 1 || event.sourceEventId.length > 100 || event.sourceEventId.includes('|')) throw new AppError('Invalid source event id.', 422, 'EVENT_INVALID');
    const result: EventResult = { started: 0, duplicates: 0, limited: 0, skippedNotMember: 0 };
    const [member] = await this.db.select({ id: businessCustomerMemberships.id }).from(businessCustomerMemberships)
      .where(and(eq(businessCustomerMemberships.businessId, businessId), eq(businessCustomerMemberships.customerId, event.customerId), eq(businessCustomerMemberships.status, 'active'), eq(businessCustomerMemberships.isDeleted, false))).limit(1);
    const workflows = await this.db.select().from(automationWorkflows).where(and(eq(automationWorkflows.businessId, businessId), eq(automationWorkflows.status, 'enabled'), eq(automationWorkflows.trigger, event.trigger)));
    if (!member) { result.skippedNotMember = workflows.length; return result; }
    const facts = sanitiseFacts(event.facts);
    for (const wf of workflows) {
      const [{ n } = { n: 0 }] = await this.db.select({ n: count() }).from(automationRuns).where(and(eq(automationRuns.workflowId, wf.id), eq(automationRuns.customerId, event.customerId)));
      const key = runIdempotencyKey(wf.id, (wf.definition as unknown as WorkflowDefinition).version, event.customerId, event.sourceEventId);
      const existing = await this.db.select({ id: automationRuns.id }).from(automationRuns).where(eq(automationRuns.idempotencyKey, key)).limit(1);
      if (existing.length > 0) { result.duplicates += 1; continue; }
      if (Number(n) >= wf.maxRunsPerCustomer) { result.limited += 1; continue; }
      const inserted = await this.db.insert(automationRuns).values({ businessId, workflowId: wf.id, customerId: event.customerId, sourceEventId: event.sourceEventId, idempotencyKey: key, facts, status: 'waiting', nextRunAt: now })
        .onConflictDoNothing({ target: automationRuns.idempotencyKey }).returning({ id: automationRuns.id });
      if (inserted.length > 0) result.started += 1; else result.duplicates += 1;
    }
    return result;
  }

  /**
   * CONT-14: derives trigger events from recorded confirmed purchases in the window [since, now) and records them. Idempotent: a purchase's source id is fixed, so a
   * re-read (an overlapping window, a retry, two workers) starts nothing twice. Bounded by `limit` (oldest first), so a backlog drains over successive sweeps.
   */
  async ingestPurchases(businessId: string, since: Date, now: Date, limit = 200): Promise<{ purchases: number; started: number; duplicates: number }> {
    const e = loyaltyPurchaseEvents;
    const rows = await this.db.select({ id: e.id, customerId: e.customerId, branchId: e.branchId, paymentStatus: e.paymentStatus, amount: e.qualifyingAmount, occurredAt: e.occurredAt })
      .from(e).where(and(eq(e.businessId, businessId), gte(e.occurredAt, since), lt(e.occurredAt, now), eq(e.paymentStatus, 'confirmed'))).orderBy(asc(e.occurredAt), asc(e.id)).limit(limit);
    const out = { purchases: rows.length, started: 0, duplicates: 0 };
    for (const r of rows) {
      const [earlier] = await this.db.select({ id: e.id }).from(e)
        .where(and(eq(e.businessId, businessId), eq(e.customerId, r.customerId), eq(e.paymentStatus, 'confirmed'), lt(e.occurredAt, r.occurredAt))).limit(1);
      for (const ev of purchaseToEvents({ id: r.id, customerId: r.customerId, branchId: r.branchId, paymentStatus: 'confirmed', qualifyingAmount: String(r.amount), isFirstConfirmedPurchase: !earlier })) {
        const res = await this.recordEvent(businessId, ev, now);
        out.started += res.started; out.duplicates += res.duplicates;
      }
    }
    return out;
  }

  /** Businesses that currently have at least one enabled workflow (the only ones whose events are worth deriving). */
  async businessesWithEnabledWorkflows(): Promise<string[]> {
    const rows = await this.db.selectDistinct({ businessId: automationWorkflows.businessId }).from(automationWorkflows).where(eq(automationWorkflows.status, 'enabled'));
    return rows.map((r) => r.businessId);
  }

  /** Cancels a waiting run. A finished run cannot be cancelled. */
  async cancelRun(businessId: string, runId: string, now: Date): Promise<RunRow> {
    return this.db.transaction(async (tx) => {
      const [row] = await tx.select().from(automationRuns).where(and(eq(automationRuns.id, runId), eq(automationRuns.businessId, businessId))).for('update').limit(1);
      if (!row) throw new AppError('Run not found.', 404, 'NOT_FOUND');
      if (row.status !== 'waiting') throw new AppError('Only a waiting run can be cancelled.', 409, 'RUN_NOT_WAITING');
      const [updated] = await tx.update(automationRuns).set({ status: 'cancelled', finishedAt: now, nextRunAt: null }).where(eq(automationRuns.id, runId)).returning();
      return updated!;
    });
  }

  async listRuns(businessId: string, workflowId?: string): Promise<RunRow[]> {
    const where = workflowId ? and(eq(automationRuns.businessId, businessId), eq(automationRuns.workflowId, workflowId)) : eq(automationRuns.businessId, businessId);
    return this.db.select().from(automationRuns).where(where).orderBy(asc(automationRuns.startedAt)).limit(200);
  }

  async stepsOf(businessId: string, runId: string) {
    const [run] = await this.db.select({ id: automationRuns.id }).from(automationRuns).where(and(eq(automationRuns.id, runId), eq(automationRuns.businessId, businessId))).limit(1);
    if (!run) throw new AppError('Run not found.', 404, 'NOT_FOUND');
    return this.db.select().from(automationRunSteps).where(eq(automationRunSteps.runId, runId)).orderBy(asc(automationRunSteps.createdAt));
  }

  /** Advances every due run (at most `limit`), one transaction each. Returns how many were processed. A paused workflow's runs wait; an archived one's are cancelled. */
  async runDue(now: Date, execute: ActionExecutor, limit = 50): Promise<number> {
    let processed = 0;
    for (let n = 0; n < limit; n += 1) {
      const did = await this.db.transaction(async (tx) => {
        const [run] = await tx.select().from(automationRuns).where(and(eq(automationRuns.status, 'waiting'), lte(automationRuns.nextRunAt, now))).orderBy(asc(automationRuns.nextRunAt)).for('update', { skipLocked: true }).limit(1);
        if (!run) return false;
        const [wf] = await tx.select().from(automationWorkflows).where(eq(automationWorkflows.id, run.workflowId)).limit(1);
        if (!wf || wf.status === 'archived') {
          await tx.update(automationRuns).set({ status: 'cancelled', finishedAt: now, nextRunAt: null, lastError: 'workflow archived' }).where(eq(automationRuns.id, run.id));
          return true;
        }
        if (wf.status !== 'enabled') {
          // paused (or still draft): leave the run waiting; it is picked up again once the workflow is enabled.
          await tx.update(automationRuns).set({ nextRunAt: new Date(now.getTime() + 15 * 60_000) }).where(eq(automationRuns.id, run.id));
          return true;
        }
        const def = wf.definition as unknown as WorkflowDefinition;
        const advance = await advanceRun(def, { stepIndex: run.stepIndex, attempts: run.attempts }, now, contextFromFacts(run.facts), execute, run.idempotencyKey);
        for (const entry of advance.log) {
          if (entry.outcome === 'failed') continue;
          await tx.insert(automationRunSteps).values({ runId: run.id, stepId: entry.stepId, outcome: entry.outcome, detail: entry.detail ?? null }).onConflictDoNothing({ target: [automationRunSteps.runId, automationRunSteps.stepId] });
        }
        const finished = advance.status !== 'waiting';
        await tx.update(automationRuns).set({
          status: advance.status, stepIndex: advance.stepIndex, attempts: advance.attempts, nextRunAt: advance.nextRunAt, lastError: advance.lastError, finishedAt: finished ? now : null,
        }).where(eq(automationRuns.id, run.id));
        return true;
      });
      if (!did) break;
      processed += 1;
    }
    return processed;
  }
}
