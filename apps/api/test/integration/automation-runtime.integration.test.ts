import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { BusinessService } from '../../src/businesses/business.service';
import { AutomationService } from '../../src/automation/automation.service';
import { syntheticExecutor, type ActionExecutor } from '../../src/automation/automation-runner';
import type { WorkflowDefinition } from '../../src/automation/workflow-definition';
import { appDbOf } from '../helpers/runtime-db';

const T0 = new Date('2026-12-01T00:00:00Z');
const min = (n: number) => new Date(T0.getTime() + n * 60_000);
const wf = (over: Partial<WorkflowDefinition> & Pick<WorkflowDefinition, 'steps'>): WorkflowDefinition => ({ version: 1, trigger: 'qualifying_purchase', maxRunsPerCustomer: 2, ...over });
const bonus = (id: string, points = 5) => ({ id, type: 'action', action: 'grant_bonus_points', points }) as const;

describe.skipIf(!process.env.DATABASE_URL)('automation runtime (integration)', () => {
  const run = crypto.randomUUID().slice(0, 8);
  let admin: Client;
  let other: Client;
  let svc: AutomationService;
  let svcB: AutomationService;
  let repos: ReturnType<typeof createRepositories>;
  let bizA: string;
  let bizB: string;
  let ownerId: string;
  const cust: Record<string, string> = {};
  let n = 0;
  const ev = () => `evt-${run}-${(n += 1)}`;

  async function member(label: string, business: string, status = 'active') {
    const c = await repos.customers.create({ phone: `+1558${Math.floor(Math.random() * 1e9)}${Date.now() % 1000}`, fullName: label } as never);
    await repos.customerMemberships.create({ customerId: c.id, businessId: business, status: status as never, onboardingSource: 'integration_test', onboardingReference: 'auto' });
    cust[label] = c.id;
  }
  const newEnabled = async (definition: WorkflowDefinition, business = bizA, name = 'wf') => svc.enable(business, (await svc.createWorkflow(business, ownerId, name, definition)).id);
  const states = async (workflowId: string) => (await svc.listRuns(bizA, workflowId)).map((r) => r.status);

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL });
    other = new Client({ connectionString: process.env.DATABASE_URL });
    await Promise.all([admin.connect(), other.connect()]);
    const db = buildDb(admin);
    repos = createRepositories(db);
    svc = new AutomationService(appDbOf(db));
    svcB = new AutomationService(appDbOf(buildDb(other)));
    ownerId = (await repos.users.create({ email: `auto-owner-${run}@example.test`, fullName: 'owner', passwordHash: 'x', status: 'active' })).id;
    bizA = (await new BusinessService(appDbOf(db)).createBusiness({ name: `AUTO A ${run}` } as never, ownerId)).businessId;
    bizB = (await new BusinessService(appDbOf(db)).createBusiness({ name: `AUTO B ${run}` } as never, ownerId)).businessId;
    for (const l of ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8']) await member(l, bizA);
    await member('left', bizA, 'left');
    await member('b1', bizB);
  });
  afterAll(async () => { await Promise.all([admin.end(), other.end()]); });

  it('rejects an invalid definition and stores nothing', async () => {
    await expect(svc.createWorkflow(bizA, ownerId, 'bad', { ...wf({ steps: [] }) })).rejects.toMatchObject({ code: 'WORKFLOW_INVALID', status: 422 });
    await expect(svc.createWorkflow(bizA, ownerId, 'bad', 'nope')).rejects.toMatchObject({ code: 'WORKFLOW_INVALID' });
    await expect(svc.createWorkflow(bizA, ownerId, '', wf({ steps: [bonus('a1')] }))).rejects.toMatchObject({ code: 'WORKFLOW_INVALID' });
    expect((await svc.list(bizA)).length).toBe(0);
  });

  it('runs a simple workflow to completion with synthetic actions and records each step once', async () => {
    const w = await newEnabled(wf({ steps: [bonus('a1'), bonus('a2', 7)] }), bizA, 'simple');
    expect(await svc.recordEvent(bizA, { trigger: 'qualifying_purchase', customerId: cust.c1!, sourceEventId: ev() }, T0)).toMatchObject({ started: 1 });
    expect(await svc.runDue(T0, syntheticExecutor)).toBe(1);
    expect(await states(w.id)).toEqual(['completed']);
    const steps = await svc.stepsOf(bizA, (await svc.listRuns(bizA, w.id))[0]!.id);
    expect(steps.map((s) => [s.stepId, s.outcome])).toEqual([['a1', 'done'], ['a2', 'done']]);
    expect(steps[0]!.detail).toMatchObject({ synthetic: true });
    await svc.pause(bizA, w.id);
  });

  it('deduplicates the same source event and enforces maxRunsPerCustomer', async () => {
    const w = await newEnabled(wf({ trigger: 'first_purchase', maxRunsPerCustomer: 2, steps: [bonus('a1')] }), bizA, 'dedupe');
    const e1 = ev();
    expect(await svc.recordEvent(bizA, { trigger: 'first_purchase', customerId: cust.c2!, sourceEventId: e1 }, T0)).toMatchObject({ started: 1, duplicates: 0 });
    expect(await svc.recordEvent(bizA, { trigger: 'first_purchase', customerId: cust.c2!, sourceEventId: e1 }, T0)).toMatchObject({ started: 0, duplicates: 1 });
    expect(await svc.recordEvent(bizA, { trigger: 'first_purchase', customerId: cust.c2!, sourceEventId: ev() }, T0)).toMatchObject({ started: 1 });
    expect(await svc.recordEvent(bizA, { trigger: 'first_purchase', customerId: cust.c2!, sourceEventId: ev() }, T0)).toMatchObject({ started: 0, limited: 1 });
    expect((await svc.listRuns(bizA, w.id)).length).toBe(2);
    await svc.runDue(T0, syntheticExecutor);
    await svc.pause(bizA, w.id);
  });

  it('only an active member of THIS business can start a run; other businesses see nothing', async () => {
    const w = await newEnabled(wf({ trigger: 'reward_earned', steps: [bonus('a1')] }), bizA, 'members');
    expect(await svc.recordEvent(bizA, { trigger: 'reward_earned', customerId: cust.left!, sourceEventId: ev() }, T0)).toMatchObject({ started: 0, skippedNotMember: 1 });
    expect(await svc.recordEvent(bizA, { trigger: 'reward_earned', customerId: cust.b1!, sourceEventId: ev() }, T0)).toMatchObject({ started: 0, skippedNotMember: 1 });
    expect(await svc.recordEvent(bizB, { trigger: 'reward_earned', customerId: cust.b1!, sourceEventId: ev() }, T0)).toMatchObject({ started: 0 });
    await expect(svc.getWorkflow(bizB, w.id)).rejects.toMatchObject({ status: 404 });
    await expect(svc.cancelRun(bizB, w.id, T0)).rejects.toMatchObject({ status: 404 });
    await svc.pause(bizA, w.id);
  });

  it('a delay parks the run, resumes it later, and does not repeat earlier steps', async () => {
    const w = await newEnabled(wf({ trigger: 'customer_enrolled', steps: [bonus('a1'), { id: 'd1', type: 'delay', minutes: 60 }, bonus('a2')] }), bizA, 'delay');
    await svc.recordEvent(bizA, { trigger: 'customer_enrolled', customerId: cust.c3!, sourceEventId: ev() }, T0);
    const calls: string[] = [];
    const exec: ActionExecutor = async (s) => { calls.push(s.id); return { ok: true }; };
    await svc.runDue(T0, exec);
    expect(await states(w.id)).toEqual(['waiting']);
    expect(await svc.runDue(min(30), exec)).toBe(0);
    expect(await svc.runDue(min(61), exec)).toBe(1);
    expect(await states(w.id)).toEqual(['completed']);
    expect(calls).toEqual(['a1', 'a2']);
    await svc.pause(bizA, w.id);
  });

  it('a false condition stops the run; a message without consent is blocked, with consent it is sent through the executor', async () => {
    const stop = await newEnabled(wf({ trigger: 'customer_enrolled', steps: [{ id: 'c1', type: 'condition', check: 'tier_is', tierId: 'gold' }, bonus('a1')] }), bizA, 'cond');
    await svc.recordEvent(bizA, { trigger: 'customer_enrolled', customerId: cust.c4!, sourceEventId: ev(), facts: { tierId: 'silver' } }, T0);
    const calls: string[] = [];
    const exec: ActionExecutor = async (s) => { calls.push(s.id); return { ok: true }; };
    await svc.runDue(T0, exec);
    expect(await states(stop.id)).toEqual(['stopped']);
    expect(calls).toEqual([]);
    await svc.pause(bizA, stop.id);

    const msg = await newEnabled(wf({ trigger: 'birthday_approaching', steps: [{ id: 'm1', type: 'action', action: 'send_message', channel: 'email', templateId: 'bday' }] }), bizA, 'msg');
    await svc.recordEvent(bizA, { trigger: 'birthday_approaching', customerId: cust.c5!, sourceEventId: ev() }, T0);
    await svc.recordEvent(bizA, { trigger: 'birthday_approaching', customerId: cust.c6!, sourceEventId: ev(), facts: { consent: { email: true } } }, T0);
    await svc.runDue(T0, exec);
    expect(calls).toEqual(['m1']); // only the consenting customer
    const runs = await svc.listRuns(bizA, msg.id);
    const outcomes = await Promise.all(runs.map(async (r) => (await svc.stepsOf(bizA, r.id)).map((s) => s.outcome)[0]));
    expect(outcomes.sort()).toEqual(['blocked_no_consent', 'done']);
    await svc.pause(bizA, msg.id);
  });

  it('retries with backoff then fails; a retry never repeats a completed step', async () => {
    const w = await newEnabled(wf({ trigger: 'referral_qualified', steps: [bonus('a1'), bonus('a2')] }), bizA, 'retry');
    await svc.recordEvent(bizA, { trigger: 'referral_qualified', customerId: cust.c7!, sourceEventId: ev() }, T0);
    const calls: string[] = [];
    const exec: ActionExecutor = async (s) => { calls.push(s.id); return s.id === 'a2' ? { ok: false, retryable: true, error: 'provider down' } : { ok: true }; };
    await svc.runDue(T0, exec);
    let r = (await svc.listRuns(bizA, w.id))[0]!;
    expect(r).toMatchObject({ status: 'waiting', stepIndex: 1, attempts: 1 });
    expect(r.nextRunAt!.getTime()).toBe(min(5).getTime());
    expect(await svc.runDue(min(4), exec)).toBe(0);
    await svc.runDue(min(5), exec);
    await svc.runDue(min(5 + 10), exec);
    r = (await svc.listRuns(bizA, w.id))[0]!;
    expect(r).toMatchObject({ status: 'failed', attempts: 3, lastError: 'provider down' });
    expect(calls).toEqual(['a1', 'a2', 'a2', 'a2']);
    await svc.pause(bizA, w.id);
  });

  it('cancellation wins: a cancelled waiting run never executes, a finished run cannot be cancelled', async () => {
    const w = await newEnabled(wf({ trigger: 'feedback_submitted', steps: [{ id: 'd1', type: 'delay', minutes: 10 }, bonus('a1')] }), bizA, 'cancel');
    await svc.recordEvent(bizA, { trigger: 'feedback_submitted', customerId: cust.c8!, sourceEventId: ev() }, T0);
    await svc.runDue(T0, syntheticExecutor);
    const r = (await svc.listRuns(bizA, w.id))[0]!;
    await svc.cancelRun(bizA, r.id, min(1));
    const calls: string[] = [];
    expect(await svc.runDue(min(20), async (s) => { calls.push(s.id); return { ok: true }; })).toBe(0);
    expect(calls).toEqual([]);
    await expect(svc.cancelRun(bizA, r.id, min(2))).rejects.toMatchObject({ code: 'RUN_NOT_WAITING' });
    await svc.pause(bizA, w.id);
  });

  it('refuses to enable a workflow that would create an automation loop', async () => {
    const a = await newEnabled(wf({ trigger: 'segment_changed', steps: [bonus('a1')] }), bizA, 'loop-a'); // emits tier_changed
    const b = await svc.createWorkflow(bizA, ownerId, 'loop-b', wf({ trigger: 'tier_changed', steps: [{ id: 'g1', type: 'action', action: 'grant_bonus_stamps', stamps: 1 }] }));
    // a -> (tier_changed) -> b -> (reward_earned); no cycle yet
    await svc.enable(bizA, b.id);
    const c = await svc.createWorkflow(bizA, ownerId, 'loop-c', wf({ trigger: 'reward_earned', steps: [bonus('p1')] })); // emits tier_changed -> b: cycle b->c->b
    await expect(svc.enable(bizA, c.id)).rejects.toMatchObject({ code: 'AUTOMATION_LOOP', status: 409 });
    expect((await svc.getWorkflow(bizA, c.id)).status).toBe('draft');
    await svc.pause(bizA, a.id); await svc.pause(bizA, b.id);
  });

  it('two workers running at once never execute the same step twice', async () => {
    const w = await newEnabled(wf({ trigger: 'customer_inactive', maxRunsPerCustomer: 5, steps: [bonus('a1')] }), bizA, 'race');
    for (let i = 0; i < 6; i += 1) await svc.recordEvent(bizA, { trigger: 'customer_inactive', customerId: cust.c1!, sourceEventId: `race-${run}-${i}` }, T0).catch(() => undefined);
    const calls: string[] = [];
    const exec: ActionExecutor = async (s, call) => { calls.push(call.idempotencyKey); await new Promise((r) => setTimeout(r, 15)); return { ok: true }; };
    await Promise.all([svc.runDue(T0, exec), svcB.runDue(T0, exec)]);
    expect(new Set(calls).size).toBe(calls.length);
    expect((await states(w.id)).every((s) => s === 'completed')).toBe(true);
    await svc.pause(bizA, w.id);
  });

  it('an archived workflow cancels its waiting runs and a paused one holds them', async () => {
    const w = await newEnabled(wf({ trigger: 'scheduled_event', steps: [{ id: 'd1', type: 'delay', minutes: 5 }, bonus('a1')] }), bizA, 'archive');
    await svc.recordEvent(bizA, { trigger: 'scheduled_event', customerId: cust.c4!, sourceEventId: ev() }, T0);
    await svc.runDue(T0, syntheticExecutor);
    await svc.pause(bizA, w.id);
    const calls: string[] = [];
    await svc.runDue(min(10), async (s) => { calls.push(s.id); return { ok: true }; });
    expect(calls).toEqual([]);
    expect(await states(w.id)).toEqual(['waiting']);
    await svc.archive(bizA, w.id);
    await svc.runDue(min(60), syntheticExecutor);
    expect(await states(w.id)).toEqual(['cancelled']);
  });

  it('database guards: definition immutable after draft, run identity and finished runs immutable, steps append-only, nothing deleted', async () => {
    const w = await newEnabled(wf({ trigger: 'referral_qualified', steps: [bonus('a1')] }), bizA, 'guards');
    await expect(admin.query(`update automation_workflows set definition='{}'::jsonb where id=$1`, [w.id])).rejects.toThrow(/cannot change once/);
    await expect(admin.query(`update automation_workflows set status='draft' where id=$1`, [w.id])).rejects.toThrow(/return to draft/);
    await expect(admin.query(`delete from automation_workflows where id=$1`, [w.id])).rejects.toThrow(/never deleted/);
    const done = (await svc.listRuns(bizA)).find((r) => r.status === 'completed')!;
    await expect(admin.query(`update automation_runs set status='waiting', finished_at=null where id=$1`, [done.id])).rejects.toThrow(/finished automation run/);
    await expect(admin.query(`update automation_runs set customer_id=$1 where id=$2`, [cust.c1, done.id])).rejects.toThrow(/finished automation run|identity/);
    await expect(admin.query(`delete from automation_runs where id=$1`, [done.id])).rejects.toThrow(/never deleted/);
    await expect(admin.query(`update automation_run_steps set outcome='x' where run_id=$1`, [done.id])).rejects.toThrow(/append-only/);
    await expect(admin.query(`delete from automation_run_steps where run_id=$1`, [done.id])).rejects.toThrow(/append-only/);
    await expect(admin.query(`truncate automation_run_steps`)).rejects.toThrow(/append-only/);
    await svc.pause(bizA, w.id);
  });

  it('database tenant check: a run cannot be inserted for another business\'s workflow', async () => {
    const w = await newEnabled(wf({ trigger: 'referral_qualified', steps: [bonus('a1')] }), bizA, 'tenant-check');
    await expect(admin.query(`insert into automation_runs (business_id, workflow_id, customer_id, source_event_id, idempotency_key) values ($1,$2,$3,$4,$5)`, [bizB, w.id, cust.c1, `x-${run}`, `k-${run}`])).rejects.toThrow(/same business as its workflow/);
    await svc.pause(bizA, w.id);
  });
});
