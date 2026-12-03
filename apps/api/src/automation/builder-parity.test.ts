import { describe, expect, it } from 'vitest';
// The web builder helpers are dependency-free; importing them here keeps one authoritative check that the two packages cannot drift apart.
import { CHANNELS, KIND_META, MAX_STEPS, STEP_KINDS, TRIGGERS, fromDefinition, toDefinition, type BuilderModel, type StepKind } from '../../../web/src/lib/automation';
import { MESSAGE_CHANNELS, WORKFLOW_LIMITS, WORKFLOW_TRIGGERS, validateWorkflow, type WorkflowDefinition } from './workflow-definition';

/** CONT-15 builder acceptance: what the visual builder can produce is exactly what the API accepts, in both directions. */
const VALID: Record<StepKind, { param: string; param2?: string }> = {
  segment_is: { param: 'champions' }, tier_is: { param: 'tier_1' }, branch_is: { param: 'branch_1' }, programme_is: { param: 'prog_1' },
  purchase_amount_at_least: { param: '10.500' }, days_since_last_purchase_at_least: { param: '30' }, consent_granted: { param: 'email' },
  delay: { param: '60' }, send_message: { param: 'email', param2: 'tpl_welcome' }, grant_bonus_points: { param: '50' }, grant_bonus_stamps: { param: '2' },
  issue_reward: { param: 'reward_1' }, add_tag: { param: 'vip' }, remove_tag: { param: 'vip' },
};

type S = BuilderModel['steps'][number];
/** The API requires at least one action, so a condition or delay is always followed by a valid action; this keeps each case failing (or passing) for the step under test only. */
const closing: S = { id: 's9', kind: 'add_tag', param: 'x', param2: '' };
const withAction = (step: S): S[] => (KIND_META[step.kind].group === 'action' ? [step] : [step, closing]);

describe('web workflow builder and API validator agree', () => {
  it('trigger, channel and limit allowlists are identical', () => {
    expect([...TRIGGERS].sort()).toEqual([...WORKFLOW_TRIGGERS].sort());
    expect([...CHANNELS].sort()).toEqual([...MESSAGE_CHANNELS].sort());
    expect(MAX_STEPS).toBe(WORKFLOW_LIMITS.maxSteps);
  });

  it('every kind the builder offers has a valid example and a metadata entry (nothing untested)', () => {
    expect(Object.keys(VALID).sort()).toEqual([...STEP_KINDS].sort());
    expect(Object.keys(KIND_META).sort()).toEqual([...STEP_KINDS].sort());
  });

  for (const kind of STEP_KINDS) {
    it(`a builder ${kind} step passes the API validator and round-trips`, () => {
      const v = VALID[kind];
      const model: BuilderModel = { trigger: 'qualifying_purchase', maxRunsPerCustomer: '3', steps: withAction({ id: 's1', kind, param: v.param, param2: v.param2 ?? '' }) };
      const def = toDefinition(model) as unknown as WorkflowDefinition;
      expect(() => validateWorkflow(def)).not.toThrow();
      expect(fromDefinition(def as unknown as Record<string, unknown>)).toEqual(model);
    });
  }

  it('every trigger the builder offers yields a definition the API accepts', () => {
    for (const trigger of TRIGGERS) {
      const def = toDefinition({ trigger, maxRunsPerCustomer: '1', steps: [{ id: 's1', kind: 'add_tag', param: 'x', param2: '' }] }) as unknown as WorkflowDefinition;
      expect(() => validateWorkflow(def)).not.toThrow();
    }
  });

  it('invalid input is never silently corrected: the builder passes it through and the API rejects it', () => {
    const bad: { kind: StepKind; param: string; param2?: string }[] = [
      { kind: 'purchase_amount_at_least', param: '1.2345' }, { kind: 'days_since_last_purchase_at_least', param: '0' }, { kind: 'delay', param: 'abc' },
      { kind: 'grant_bonus_points', param: String(WORKFLOW_LIMITS.maxBonusPoints + 1) }, { kind: 'send_message', param: 'fax', param2: 'tpl' }, { kind: 'add_tag', param: '' },
    ];
    for (const b of bad) {
      const def = toDefinition({ trigger: 'qualifying_purchase', maxRunsPerCustomer: '1', steps: withAction({ id: 's1', kind: b.kind, param: b.param, param2: b.param2 ?? '' }) }) as unknown as WorkflowDefinition;
      expect(() => validateWorkflow(def), `${b.kind}=${b.param}`).toThrow();
    }
    expect(() => validateWorkflow(toDefinition({ trigger: 'qualifying_purchase', maxRunsPerCustomer: 'x', steps: [{ id: 's1', kind: 'add_tag', param: 'x', param2: '' }] }) as unknown as WorkflowDefinition)).toThrow();
  });
});
