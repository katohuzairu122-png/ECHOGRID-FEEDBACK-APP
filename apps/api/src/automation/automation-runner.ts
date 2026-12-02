/**
 * CONT-07: the deterministic core of automation execution (CCP-10). Given a validated workflow, the run's position and the facts, it decides what
 * the next stretch of the run does and reports it; it performs actions only through the injected executor and never reads a clock (`now` is passed).
 * - A false condition ENDS the run (`stopped`); a delay parks the run until a computed time; actions run in order.
 * - A `send_message` step whose channel has no consent is skipped as `blocked_no_consent` (the delivery gate still re-checks at send time).
 * - An executor failure is retried with exponential backoff up to MAX_ATTEMPTS, then the run `failed`; a non-retryable failure fails at once.
 * - Exactly-once effects are the executor's contract, via the idempotency key handed to it; the runner never repeats a completed step because
 *   persistence records each step before the run moves past it.
 */
import { conditionHolds, validateWorkflow, type ActionStep, type PreviewContext, type WorkflowDefinition } from './workflow-definition';

export const MAX_ATTEMPTS = 3;
export const BACKOFF_BASE_MINUTES = 5;
const MINUTE_MS = 60_000;

export type ExecResult = { ok: true; detail?: Record<string, unknown> } | { ok: false; retryable: boolean; error: string };
export type ActionExecutor = (step: ActionStep, call: { idempotencyKey: string }) => Promise<ExecResult>;

export type StepOutcome = 'done' | 'blocked_no_consent' | 'condition_true' | 'condition_false_stopped' | 'delayed' | 'failed';
export interface StepLog { stepId: string; outcome: StepOutcome; detail?: Record<string, unknown> | undefined }

export type RunStatus = 'waiting' | 'completed' | 'stopped' | 'failed';
export interface RunAdvance {
  status: RunStatus;
  /** Index of the next step to run when the run is resumed. */
  stepIndex: number;
  /** When a waiting run is due again. */
  nextRunAt: Date | null;
  /** Attempts used on the CURRENT step after this advance (0 when the step moved on). */
  attempts: number;
  lastError: string | null;
  log: StepLog[];
}

export const backoffMinutes = (attempt: number): number => BACKOFF_BASE_MINUTES * 2 ** (attempt - 1);

export async function advanceRun(
  def: WorkflowDefinition,
  position: { stepIndex: number; attempts: number },
  now: Date,
  ctx: PreviewContext,
  execute: ActionExecutor,
  runKey: string,
): Promise<RunAdvance> {
  validateWorkflow(def);
  const log: StepLog[] = [];
  let i = position.stepIndex;
  let attempts = position.attempts;
  while (i < def.steps.length) {
    const step = def.steps[i]!;
    if (step.type === 'condition') {
      const holds = conditionHolds(step, ctx);
      log.push({ stepId: step.id, outcome: holds ? 'condition_true' : 'condition_false_stopped' });
      if (!holds) return { status: 'stopped', stepIndex: i, nextRunAt: null, attempts: 0, lastError: null, log };
      i += 1;
      continue;
    }
    if (step.type === 'delay') {
      log.push({ stepId: step.id, outcome: 'delayed', detail: { minutes: step.minutes } });
      return { status: 'waiting', stepIndex: i + 1, nextRunAt: new Date(now.getTime() + step.minutes * MINUTE_MS), attempts: 0, lastError: null, log };
    }
    if (step.action === 'send_message' && ctx.consent[step.channel] !== true) {
      log.push({ stepId: step.id, outcome: 'blocked_no_consent' });
      i += 1;
      attempts = 0;
      continue;
    }
    let result: ExecResult;
    try {
      result = await execute(step, { idempotencyKey: `${runKey}|${step.id}` });
    } catch (error) {
      result = { ok: false, retryable: true, error: error instanceof Error ? error.message.slice(0, 200) : 'executor error' };
    }
    if (result.ok) {
      log.push({ stepId: step.id, outcome: 'done', detail: result.detail });
      i += 1;
      attempts = 0;
      continue;
    }
    attempts += 1;
    log.push({ stepId: step.id, outcome: 'failed', detail: { attempt: attempts, retryable: result.retryable } });
    if (!result.retryable || attempts >= MAX_ATTEMPTS) return { status: 'failed', stepIndex: i, nextRunAt: null, attempts, lastError: result.error.slice(0, 200), log };
    return { status: 'waiting', stepIndex: i, nextRunAt: new Date(now.getTime() + backoffMinutes(attempts) * MINUTE_MS), attempts, lastError: result.error.slice(0, 200), log };
  }
  return { status: 'completed', stepIndex: i, nextRunAt: null, attempts: 0, lastError: null, log };
}

/** The synthetic executor: performs nothing and reports what it would have done. The only executor shipped until real action adapters are authorised. */
export const syntheticExecutor: ActionExecutor = async (step, call) => ({ ok: true, detail: { synthetic: true, action: step.action, idempotencyKey: call.idempotencyKey } });
