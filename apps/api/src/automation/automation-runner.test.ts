import { describe, expect, it } from 'vitest';
import { MAX_ATTEMPTS, advanceRun, backoffMinutes, syntheticExecutor, type ActionExecutor } from './automation-runner';
import type { PreviewContext, WorkflowDefinition } from './workflow-definition';

const NOW = new Date('2026-12-01T00:00:00Z');
const ctx: PreviewContext = { consent: { email: true } };
const def = (steps: WorkflowDefinition['steps']): WorkflowDefinition => ({ version: 1, trigger: 'qualifying_purchase', maxRunsPerCustomer: 3, steps });
const bonus = { id: 'a1', type: 'action', action: 'grant_bonus_points', points: 5 } as const;
const mail = { id: 'a2', type: 'action', action: 'send_message', channel: 'email', templateId: 'welcome' } as const;
const sms = { id: 'a3', type: 'action', action: 'send_message', channel: 'sms', templateId: 'welcome' } as const;

describe('advanceRun (CONT-07)', () => {
  it('runs actions in order and completes', async () => {
    const r = await advanceRun(def([bonus, mail]), { stepIndex: 0, attempts: 0 }, NOW, ctx, syntheticExecutor, 'k');
    expect(r.status).toBe('completed');
    expect(r.log.map((l) => [l.stepId, l.outcome])).toEqual([['a1', 'done'], ['a2', 'done']]);
    expect(r.log[0]!.detail).toMatchObject({ synthetic: true, idempotencyKey: 'k|a1' });
  });
  it('stops at a false condition and runs nothing after it', async () => {
    const calls: string[] = [];
    const exec: ActionExecutor = async (s) => { calls.push(s.id); return { ok: true }; };
    const r = await advanceRun(def([{ id: 'c1', type: 'condition', check: 'tier_is', tierId: 'gold' }, bonus]), { stepIndex: 0, attempts: 0 }, NOW, { consent: {} , tierId: 'silver' }, exec, 'k');
    expect(r.status).toBe('stopped');
    expect(calls).toEqual([]);
  });
  it('parks on a delay and resumes after it without repeating earlier steps', async () => {
    const d = def([bonus, { id: 'd1', type: 'delay', minutes: 60 }, mail]);
    const calls: string[] = [];
    const exec: ActionExecutor = async (s) => { calls.push(s.id); return { ok: true }; };
    const first = await advanceRun(d, { stepIndex: 0, attempts: 0 }, NOW, ctx, exec, 'k');
    expect(first).toMatchObject({ status: 'waiting', stepIndex: 2 });
    expect(first.nextRunAt!.getTime()).toBe(NOW.getTime() + 3_600_000);
    const later = new Date(NOW.getTime() + 3_600_000);
    const second = await advanceRun(d, { stepIndex: first.stepIndex, attempts: 0 }, later, ctx, exec, 'k');
    expect(second.status).toBe('completed');
    expect(calls).toEqual(['a1', 'a2']);
  });
  it('skips a message with no consent instead of sending it', async () => {
    const calls: string[] = [];
    const exec: ActionExecutor = async (s) => { calls.push(s.id); return { ok: true }; };
    const r = await advanceRun(def([sms, bonus]), { stepIndex: 0, attempts: 0 }, NOW, ctx, exec, 'k');
    expect(r.log[0]).toMatchObject({ stepId: 'a3', outcome: 'blocked_no_consent' });
    expect(calls).toEqual(['a1']);
  });
  it('retries a retryable failure with exponential backoff, then fails after the attempt limit', async () => {
    const exec: ActionExecutor = async () => ({ ok: false, retryable: true, error: 'down' });
    let pos = { stepIndex: 0, attempts: 0 };
    const waits: number[] = [];
    for (let n = 1; n < MAX_ATTEMPTS; n += 1) {
      const r = await advanceRun(def([bonus]), pos, NOW, ctx, exec, 'k');
      expect(r.status).toBe('waiting');
      waits.push((r.nextRunAt!.getTime() - NOW.getTime()) / 60_000);
      pos = { stepIndex: r.stepIndex, attempts: r.attempts };
    }
    expect(waits).toEqual([backoffMinutes(1), backoffMinutes(2)]);
    const last = await advanceRun(def([bonus]), pos, NOW, ctx, exec, 'k');
    expect(last).toMatchObject({ status: 'failed', lastError: 'down' });
  });
  it('fails at once on a non-retryable failure and treats a throwing executor as retryable', async () => {
    const hard = await advanceRun(def([bonus]), { stepIndex: 0, attempts: 0 }, NOW, ctx, async () => ({ ok: false, retryable: false, error: 'bad' }), 'k');
    expect(hard.status).toBe('failed');
    const thrown = await advanceRun(def([bonus]), { stepIndex: 0, attempts: 0 }, NOW, ctx, async () => { throw new Error('boom'); }, 'k');
    expect(thrown).toMatchObject({ status: 'waiting', attempts: 1 });
  });
  it('refuses an invalid definition before doing anything', async () => {
    let called = false;
    await expect(advanceRun(def([]), { stepIndex: 0, attempts: 0 }, NOW, ctx, async () => { called = true; return { ok: true }; }, 'k')).rejects.toThrow();
    expect(called).toBe(false);
  });
});
