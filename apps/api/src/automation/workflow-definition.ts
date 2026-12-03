/**
 * CCP-10/11: marketing-automation workflow definitions.
 *
 * A workflow is data, never code: one TRIGGER, then an ordered list of CONDITION, DELAY and ACTION steps, each drawn from a fixed allowlist
 * with typed parameters. There is no expression language, no scripting and no outbound request step, so a definition cannot run arbitrary
 * code or reach an arbitrary network address. A condition that is false ends the run (the supported branch). This module is pure: it validates
 * a definition, finds automation loops across a business's workflows, computes the idempotency key of a run, and produces a synthetic preview
 * that performs nothing. Execution, scheduling and persistence are separate groups.
 */

export const WORKFLOW_TRIGGERS = [
  'customer_enrolled', 'first_purchase', 'qualifying_purchase', 'reward_earned', 'reward_redeemed', 'tier_changed',
  'birthday_approaching', 'customer_inactive', 'segment_changed', 'feedback_submitted', 'referral_qualified', 'scheduled_event',
] as const;
export type WorkflowTrigger = (typeof WORKFLOW_TRIGGERS)[number];

export const MESSAGE_CHANNELS = ['in_app', 'push', 'email', 'sms', 'whatsapp'] as const;
export type MessageChannel = (typeof MESSAGE_CHANNELS)[number];

export type ConditionStep =
  | { id: string; type: 'condition'; check: 'segment_is'; segment: string }
  | { id: string; type: 'condition'; check: 'tier_is'; tierId: string }
  | { id: string; type: 'condition'; check: 'branch_is'; branchId: string }
  | { id: string; type: 'condition'; check: 'programme_is'; programmeId: string }
  | { id: string; type: 'condition'; check: 'purchase_amount_at_least'; amount: string }
  | { id: string; type: 'condition'; check: 'days_since_last_purchase_at_least'; days: number }
  | { id: string; type: 'condition'; check: 'consent_granted'; channel: MessageChannel };

export interface DelayStep { id: string; type: 'delay'; minutes: number }

export type ActionStep =
  | { id: string; type: 'action'; action: 'send_message'; channel: MessageChannel; templateId: string }
  | { id: string; type: 'action'; action: 'grant_bonus_points'; points: number }
  | { id: string; type: 'action'; action: 'grant_bonus_stamps'; stamps: number }
  | { id: string; type: 'action'; action: 'issue_reward'; rewardId: string }
  | { id: string; type: 'action'; action: 'add_tag' | 'remove_tag'; tag: string };

export type WorkflowStep = ConditionStep | DelayStep | ActionStep;

export interface WorkflowDefinition {
  version: number;
  trigger: WorkflowTrigger;
  steps: WorkflowStep[];
  /** A customer may start a given workflow at most this many times (deduplication across triggers). Required. */
  maxRunsPerCustomer: number;
}

export const WORKFLOW_LIMITS = {
  maxSteps: 12,
  maxDelayMinutes: 90 * 24 * 60,
  maxTotalDelayMinutes: 90 * 24 * 60,
  maxBonusPoints: 10_000,
  maxBonusStamps: 100,
  maxRunsPerCustomer: 100,
} as const;

const ID = /^[a-z][a-z0-9_]{0,39}$/;
const REF = /^[A-Za-z0-9_-]{1,64}$/;
const TAG = /^[\p{L}\p{N}_ -]{1,40}$/u;
const AMOUNT = /^\d{1,12}(?:\.\d{1,3})?$/;

export class WorkflowDefinitionError extends Error {}

const wholeIn = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

function checkCondition(s: ConditionStep): void {
  switch (s.check) {
    case 'segment_is': if (!REF.test(s.segment)) throw new WorkflowDefinitionError(`${s.id}: bad segment`); return;
    case 'tier_is': if (!REF.test(s.tierId)) throw new WorkflowDefinitionError(`${s.id}: bad tier`); return;
    case 'branch_is': if (!REF.test(s.branchId)) throw new WorkflowDefinitionError(`${s.id}: bad branch`); return;
    case 'programme_is': if (!REF.test(s.programmeId)) throw new WorkflowDefinitionError(`${s.id}: bad programme`); return;
    case 'purchase_amount_at_least': if (!AMOUNT.test(s.amount)) throw new WorkflowDefinitionError(`${s.id}: amount must be an exact decimal`); return;
    case 'days_since_last_purchase_at_least': if (!wholeIn(s.days, 1, 3650)) throw new WorkflowDefinitionError(`${s.id}: days out of range`); return;
    case 'consent_granted': if (!MESSAGE_CHANNELS.includes(s.channel)) throw new WorkflowDefinitionError(`${s.id}: unknown channel`); return;
    default: throw new WorkflowDefinitionError(`${(s as { id: string }).id}: unknown condition`);
  }
}

function checkAction(s: ActionStep): void {
  switch (s.action) {
    case 'send_message':
      if (!MESSAGE_CHANNELS.includes(s.channel)) throw new WorkflowDefinitionError(`${s.id}: unknown channel`);
      if (!REF.test(s.templateId)) throw new WorkflowDefinitionError(`${s.id}: bad template`);
      return;
    case 'grant_bonus_points': if (!wholeIn(s.points, 1, WORKFLOW_LIMITS.maxBonusPoints)) throw new WorkflowDefinitionError(`${s.id}: points out of range`); return;
    case 'grant_bonus_stamps': if (!wholeIn(s.stamps, 1, WORKFLOW_LIMITS.maxBonusStamps)) throw new WorkflowDefinitionError(`${s.id}: stamps out of range`); return;
    case 'issue_reward': if (!REF.test(s.rewardId)) throw new WorkflowDefinitionError(`${s.id}: bad reward`); return;
    case 'add_tag': case 'remove_tag': if (!TAG.test(s.tag)) throw new WorkflowDefinitionError(`${s.id}: bad tag`); return;
    default: throw new WorkflowDefinitionError(`${(s as { id: string }).id}: unknown action`);
  }
}

/** Validates a definition (including unknown keys on steps). Throws WorkflowDefinitionError. */
export function validateWorkflow(def: WorkflowDefinition): void {
  if (!wholeIn(def.version, 1, 1_000_000)) throw new WorkflowDefinitionError('version must be a positive whole number');
  if (!WORKFLOW_TRIGGERS.includes(def.trigger)) throw new WorkflowDefinitionError('unknown trigger');
  if (!wholeIn(def.maxRunsPerCustomer, 1, WORKFLOW_LIMITS.maxRunsPerCustomer)) throw new WorkflowDefinitionError('maxRunsPerCustomer is required and bounded');
  if (def.steps.length === 0 || def.steps.length > WORKFLOW_LIMITS.maxSteps) throw new WorkflowDefinitionError(`a workflow has 1 to ${WORKFLOW_LIMITS.maxSteps} steps`);
  const seen = new Set<string>();
  let totalDelay = 0;
  let actions = 0;
  for (const step of def.steps) {
    if (typeof step.id !== 'string' || !ID.test(step.id)) throw new WorkflowDefinitionError('step ids are short lowercase identifiers');
    if (seen.has(step.id)) throw new WorkflowDefinitionError(`duplicate step id ${step.id}`);
    seen.add(step.id);
    if (step.type === 'condition') checkCondition(step);
    else if (step.type === 'delay') {
      if (!wholeIn(step.minutes, 1, WORKFLOW_LIMITS.maxDelayMinutes)) throw new WorkflowDefinitionError(`${step.id}: delay out of range`);
      totalDelay += step.minutes;
    } else if (step.type === 'action') { checkAction(step); actions += 1; }
    else throw new WorkflowDefinitionError('unknown step type');
  }
  if (totalDelay > WORKFLOW_LIMITS.maxTotalDelayMinutes) throw new WorkflowDefinitionError('total delay exceeds the limit');
  if (actions === 0) throw new WorkflowDefinitionError('a workflow needs at least one action');
  if (def.steps[def.steps.length - 1]!.type === 'delay') throw new WorkflowDefinitionError('a workflow cannot end with a delay');
}

/** Triggers an action can cause as a side effect. A workflow that can cause its own trigger (directly or through others) is a loop. */
export function emittedTriggers(step: ActionStep): WorkflowTrigger[] {
  switch (step.action) {
    case 'grant_bonus_points': return ['tier_changed'];
    case 'grant_bonus_stamps': case 'issue_reward': return ['reward_earned'];
    default: return [];
  }
}

/** Returns the ids of workflows that take part in an automation cycle across one business's enabled workflows. */
export function findAutomationLoops(workflows: ReadonlyArray<{ id: string; definition: WorkflowDefinition }>): string[] {
  const edges = new Map<string, Set<string>>();
  for (const a of workflows) {
    const out = new Set<string>();
    const emitted = new Set(a.definition.steps.flatMap((s) => (s.type === 'action' ? emittedTriggers(s) : [])));
    for (const b of workflows) if (emitted.has(b.definition.trigger)) out.add(b.id);
    edges.set(a.id, out);
  }
  const inCycle = new Set<string>();
  for (const start of edges.keys()) {
    const stack = [...(edges.get(start) ?? [])];
    const visited = new Set<string>();
    while (stack.length > 0) {
      const next = stack.pop()!;
      if (next === start) { inCycle.add(start); break; }
      if (visited.has(next)) continue;
      visited.add(next);
      for (const n of edges.get(next) ?? []) stack.push(n);
    }
  }
  return [...inCycle].sort();
}

/** The deduplication key of one run: the same workflow version for the same customer and source event is only ever started once. */
export function runIdempotencyKey(workflowId: string, version: number, customerId: string, sourceEventId: string): string {
  for (const part of [workflowId, customerId, sourceEventId]) if (part.includes('|') || part.length === 0) throw new WorkflowDefinitionError('invalid key part');
  return `wf|${workflowId}|v${version}|${customerId}|${sourceEventId}`;
}

export interface PreviewContext {
  segment?: string; tierId?: string; branchId?: string; programmeId?: string;
  purchaseAmountMinor?: bigint; daysSinceLastPurchase?: number;
  consent: Partial<Record<MessageChannel, boolean>>;
}
export interface PreviewStep { stepId: string; outcome: 'would_run' | 'condition_true' | 'condition_false_stopped' | 'blocked_no_consent'; atMinute: number }

function amountMinor(a: string): bigint {
  const [w, f = ''] = a.split('.');
  return BigInt(w!) * 1000n + BigInt(f.padEnd(3, '0'));
}

export function conditionHolds(c: ConditionStep, ctx: PreviewContext): boolean {
  switch (c.check) {
    case 'segment_is': return ctx.segment === c.segment;
    case 'tier_is': return ctx.tierId === c.tierId;
    case 'branch_is': return ctx.branchId === c.branchId;
    case 'programme_is': return ctx.programmeId === c.programmeId;
    case 'purchase_amount_at_least': return ctx.purchaseAmountMinor !== undefined && ctx.purchaseAmountMinor >= amountMinor(c.amount);
    case 'days_since_last_purchase_at_least': return ctx.daysSinceLastPurchase !== undefined && ctx.daysSinceLastPurchase >= c.days;
    case 'consent_granted': return ctx.consent[c.channel] === true;
  }
}

/** Synthetic preview: reports what a run would do for the given facts. It performs no action and sends nothing. Messages need consent. */
export function previewRun(def: WorkflowDefinition, ctx: PreviewContext): PreviewStep[] {
  validateWorkflow(def);
  const out: PreviewStep[] = [];
  let minute = 0;
  for (const step of def.steps) {
    if (step.type === 'delay') { minute += step.minutes; continue; }
    if (step.type === 'condition') {
      const holds = conditionHolds(step, ctx);
      out.push({ stepId: step.id, outcome: holds ? 'condition_true' : 'condition_false_stopped', atMinute: minute });
      if (!holds) return out;
      continue;
    }
    if (step.action === 'send_message' && ctx.consent[step.channel] !== true) {
      out.push({ stepId: step.id, outcome: 'blocked_no_consent', atMinute: minute });
      continue;
    }
    out.push({ stepId: step.id, outcome: 'would_run', atMinute: minute });
  }
  return out;
}
