import { describe, expect, it } from 'vitest';
import { findAutomationLoops, previewRun, runIdempotencyKey, validateWorkflow, WorkflowDefinitionError, type WorkflowDefinition, type WorkflowStep } from './workflow-definition';

const welcome: WorkflowDefinition = {
  version: 1, trigger: 'customer_enrolled', maxRunsPerCustomer: 1,
  steps: [
    { id: 'wait', type: 'delay', minutes: 60 },
    { id: 'consented', type: 'condition', check: 'consent_granted', channel: 'email' },
    { id: 'hello', type: 'action', action: 'send_message', channel: 'email', templateId: 'welcome_1' },
  ],
};
const withSteps = (steps: WorkflowStep[], extra: Partial<WorkflowDefinition> = {}): WorkflowDefinition => ({ ...welcome, steps, ...extra });
const msg: WorkflowStep = { id: 'm', type: 'action', action: 'send_message', channel: 'in_app', templateId: 't1' };

describe('definition validation', () => {
  it('accepts a normal TRIGGER -> CONDITION -> DELAY -> ACTION workflow', () => expect(() => validateWorkflow(welcome)).not.toThrow());
  it('requires an action, a bounded run limit, a known trigger and a sane step count', () => {
    expect(() => validateWorkflow(withSteps([{ id: 'w', type: 'delay', minutes: 5 }]))).toThrow(/at least one action/);
    expect(() => validateWorkflow({ ...welcome, maxRunsPerCustomer: 0 })).toThrow(WorkflowDefinitionError);
    expect(() => validateWorkflow({ ...welcome, trigger: 'qr_scanned' as never })).toThrow(/unknown trigger/);
    expect(() => validateWorkflow(withSteps([]))).toThrow(/1 to 12/);
    expect(() => validateWorkflow(withSteps(Array.from({ length: 13 }, (_, i) => ({ ...msg, id: `m${i}` }) as WorkflowStep)))).toThrow(/1 to 12/);
  });
  it('refuses duplicate or malformed step ids', () => {
    expect(() => validateWorkflow(withSteps([msg, msg]))).toThrow(/duplicate/);
    expect(() => validateWorkflow(withSteps([{ ...msg, id: 'Bad Id' } as WorkflowStep]))).toThrow(/identifiers/);
  });
  it('allows only allowlisted steps: no code, scripts or outbound requests', () => {
    for (const step of [
      { id: 'x', type: 'action', action: 'http_request', url: 'https://example.com' },
      { id: 'x', type: 'action', action: 'run_script', source: 'process.exit()' },
      { id: 'x', type: 'condition', check: 'expression', expr: '1==1' },
      { id: 'x', type: 'webhook' },
    ]) expect(() => validateWorkflow(withSteps([step as never]))).toThrow(WorkflowDefinitionError);
  });
  it('bounds delays, rewards and bonuses', () => {
    expect(() => validateWorkflow(withSteps([{ id: 'd', type: 'delay', minutes: 0 }, msg]))).toThrow(/delay/);
    expect(() => validateWorkflow(withSteps([{ id: 'd', type: 'delay', minutes: 60 * 24 * 60 }, { id: 'e', type: 'delay', minutes: 60 * 24 * 40 }, msg]))).toThrow(/total delay/);
    expect(() => validateWorkflow(withSteps([{ id: 'b', type: 'action', action: 'grant_bonus_points', points: 10_001 }]))).toThrow(/points/);
    expect(() => validateWorkflow(withSteps([{ id: 'b', type: 'action', action: 'grant_bonus_points', points: 1.5 }]))).toThrow(/points/);
    expect(() => validateWorkflow(withSteps([msg, { id: 'd', type: 'delay', minutes: 5 }]))).toThrow(/end with a delay/);
  });
  it('requires exact decimal amounts in conditions', () => {
    expect(() => validateWorkflow(withSteps([{ id: 'a', type: 'condition', check: 'purchase_amount_at_least', amount: '10.5' }, msg]))).not.toThrow();
    expect(() => validateWorkflow(withSteps([{ id: 'a', type: 'condition', check: 'purchase_amount_at_least', amount: '1e3' }, msg]))).toThrow(/exact decimal/);
  });
});

describe('automation loops', () => {
  const issuing = (id: string, trigger: WorkflowDefinition['trigger'], action: WorkflowStep) => ({ id, definition: { ...welcome, trigger, steps: [action] } });
  it('finds a workflow that can cause its own trigger', () => {
    const w = issuing('a', 'reward_earned', { id: 'r', type: 'action', action: 'issue_reward', rewardId: 'rw1' });
    expect(findAutomationLoops([w])).toEqual(['a']);
  });
  it('finds a cycle through two workflows and reports only the members', () => {
    const a = issuing('a', 'tier_changed', { id: 'r', type: 'action', action: 'issue_reward', rewardId: 'rw1' });
    const b = issuing('b', 'reward_earned', { id: 'p', type: 'action', action: 'grant_bonus_points', points: 5 });
    const c = issuing('c', 'first_purchase', msg);
    expect(findAutomationLoops([a, b, c])).toEqual(['a', 'b']);
  });
  it('reports nothing for acyclic workflows', () => {
    const a = issuing('a', 'first_purchase', { id: 'r', type: 'action', action: 'issue_reward', rewardId: 'rw1' });
    const b = issuing('b', 'reward_earned', msg);
    expect(findAutomationLoops([a, b])).toEqual([]);
  });
});

describe('run deduplication', () => {
  it('derives one stable key per workflow version, customer and source event', () => {
    const k = runIdempotencyKey('wf1', 2, 'c1', 'evt9');
    expect(k).toBe(runIdempotencyKey('wf1', 2, 'c1', 'evt9'));
    expect(k).not.toBe(runIdempotencyKey('wf1', 3, 'c1', 'evt9'));
    expect(k).not.toBe(runIdempotencyKey('wf1', 2, 'c2', 'evt9'));
  });
  it('refuses parts that could forge another key', () => {
    expect(() => runIdempotencyKey('wf1|x', 1, 'c', 'e')).toThrow(WorkflowDefinitionError);
    expect(() => runIdempotencyKey('wf1', 1, '', 'e')).toThrow(WorkflowDefinitionError);
  });
});

describe('synthetic preview', () => {
  it('shows what would run, with timing, and performs nothing', () => {
    const steps = previewRun(welcome, { consent: { email: true } });
    expect(steps).toEqual([
      { stepId: 'consented', outcome: 'condition_true', atMinute: 60 },
      { stepId: 'hello', outcome: 'would_run', atMinute: 60 },
    ]);
  });
  it('stops at a false condition', () => {
    expect(previewRun(welcome, { consent: {} })).toEqual([{ stepId: 'consented', outcome: 'condition_false_stopped', atMinute: 60 }]);
  });
  it('blocks a message without consent even when no condition checks it', () => {
    const def = withSteps([{ id: 'm', type: 'action', action: 'send_message', channel: 'sms', templateId: 't' }]);
    expect(previewRun(def, { consent: { email: true } })).toEqual([{ stepId: 'm', outcome: 'blocked_no_consent', atMinute: 0 }]);
  });
  it('compares purchase amounts exactly', () => {
    const def = withSteps([{ id: 'a', type: 'condition', check: 'purchase_amount_at_least', amount: '10.000' }, msg]);
    expect(previewRun(def, { consent: { in_app: true }, purchaseAmountMinor: 9999n })[0]!.outcome).toBe('condition_false_stopped');
    expect(previewRun(def, { consent: { in_app: true }, purchaseAmountMinor: 10000n })[0]!.outcome).toBe('condition_true');
  });
  it('refuses to preview an invalid definition', () => {
    expect(() => previewRun(withSteps([]), { consent: {} })).toThrow(WorkflowDefinitionError);
  });
});
