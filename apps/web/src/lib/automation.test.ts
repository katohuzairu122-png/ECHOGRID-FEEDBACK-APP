import { describe, expect, it } from 'vitest';
import { addStep, emptyModel, fromDefinition, hasMessageStep, MAX_STEPS, moveStep, removeStep, STEP_KINDS, toDefinition, updateStep, type BuilderModel } from './automation';

describe('automation builder model', () => {
  it('adds steps with unique ids up to the limit', () => {
    let steps = addStep([], 'delay');
    steps = addStep(steps, 'add_tag');
    expect(steps.map((s) => s.id)).toEqual(['s1', 's2']);
    steps = removeStep(steps, 's1');
    expect(addStep(steps, 'add_tag').map((s) => s.id)).toEqual(['s2', 's1']);
    let full = [] as ReturnType<typeof addStep>;
    for (let i = 0; i < MAX_STEPS + 3; i += 1) full = addStep(full, 'delay');
    expect(full).toHaveLength(MAX_STEPS);
    expect(new Set(full.map((s) => s.id)).size).toBe(MAX_STEPS);
  });
  it('moves steps and ignores moves off the ends', () => {
    const steps = addStep(addStep(addStep([], 'delay'), 'add_tag'), 'grant_bonus_points');
    expect(moveStep(steps, 's2', -1).map((s) => s.id)).toEqual(['s2', 's1', 's3']);
    expect(moveStep(steps, 's1', -1).map((s) => s.id)).toEqual(['s1', 's2', 's3']);
    expect(moveStep(steps, 's3', 1).map((s) => s.id)).toEqual(['s1', 's2', 's3']);
    expect(moveStep(steps, 'nope', 1)).toEqual(steps);
  });
  it('builds the exact API shape for every kind, keeping money as text', () => {
    let steps = [] as ReturnType<typeof addStep>;
    for (const k of STEP_KINDS) steps = addStep(steps, k);
    expect(steps.length).toBe(MAX_STEPS); // 14 kinds, capped at 12
    const m: BuilderModel = { trigger: 'qualifying_purchase', maxRunsPerCustomer: '3', steps: [] };
    const def = (kind: (typeof STEP_KINDS)[number], p: string, p2 = '') => (toDefinition({ ...m, steps: [{ id: 's1', kind, param: p, param2: p2 }] }).steps as unknown[])[0];
    expect(def('purchase_amount_at_least', '12.500')).toEqual({ id: 's1', type: 'condition', check: 'purchase_amount_at_least', amount: '12.500' });
    expect(def('delay', '60')).toEqual({ id: 's1', type: 'delay', minutes: 60 });
    expect(def('send_message', 'email', 'welcome')).toEqual({ id: 's1', type: 'action', action: 'send_message', channel: 'email', templateId: 'welcome' });
    expect(def('grant_bonus_points', '25')).toEqual({ id: 's1', type: 'action', action: 'grant_bonus_points', points: 25 });
    expect(def('add_tag', 'vip')).toEqual({ id: 's1', type: 'action', action: 'add_tag', tag: 'vip' });
    expect(def('days_since_last_purchase_at_least', '30')).toEqual({ id: 's1', type: 'condition', check: 'days_since_last_purchase_at_least', days: 30 });
  });
  it('sends unparseable numbers as null for the API to reject (never silently corrects)', () => {
    const d = toDefinition({ trigger: 'first_purchase', maxRunsPerCustomer: 'x', steps: [{ id: 's1', kind: 'grant_bonus_points', param: '1.5', param2: '' }, { id: 's2', kind: 'delay', param: '-3', param2: '' }] });
    expect(d.maxRunsPerCustomer).toBeNull();
    expect((d.steps as Record<string, unknown>[]).map((s) => ('points' in s ? s.points : s.minutes))).toEqual([null, null]);
  });
  it('round-trips a stored definition and skips unknown steps', () => {
    const model: BuilderModel = { trigger: 'tier_changed', maxRunsPerCustomer: '2', steps: [
      { id: 's1', kind: 'tier_is', param: 'gold', param2: '' }, { id: 's2', kind: 'delay', param: '30', param2: '' }, { id: 's3', kind: 'send_message', param: 'push', param2: 'tpl_1' }] };
    expect(fromDefinition(toDefinition(model))).toEqual(model);
    const odd = fromDefinition({ trigger: 'nope', maxRunsPerCustomer: 5, steps: [{ id: 'a', type: 'action', action: 'run_script' }, { id: 'b', type: 'delay', minutes: 5 }, 'x'] as never });
    expect(odd.trigger).toBe('customer_enrolled');
    expect(odd.steps).toEqual([{ id: 'b', kind: 'delay', param: '5', param2: '' }]);
    expect(fromDefinition(undefined)).toEqual(emptyModel());
  });
  it('updates one step and flags message steps', () => {
    const steps = updateStep(addStep([], 'send_message'), 's1', { param2: 'x' });
    expect(steps[0]).toMatchObject({ param: 'in_app', param2: 'x' });
    expect(hasMessageStep({ ...emptyModel(), steps })).toBe(true);
    expect(hasMessageStep(emptyModel())).toBe(false);
  });
});
