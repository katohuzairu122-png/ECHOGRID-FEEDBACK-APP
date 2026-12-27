import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { UnfinishedTasksService } from '../../src/guided/unfinished-tasks.service';

/** GUIDED-UX-01D phase 1 (real PostgreSQL, synthetic business): counts come from the existing draft states and respect business isolation. */
describe.skipIf(!process.env.DATABASE_URL)('Unfinished tasks from existing drafts (integration)', () => {
  const run = crypto.randomUUID().slice(0, 8);
  let admin: Client; let svc: UnfinishedTasksService; let a: string; let b: string; let u1: string; let u2: string;
  const all = new Set(['survey:view', 'loyalty:view', 'loyalty:accounts:view']);

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    svc = new UnfinishedTasksService(buildDb(admin) as never);
    u1 = (await admin.query("INSERT INTO users (email, password_hash, full_name, status) VALUES ($1, 'x', 'Guided One', 'active') RETURNING id", [`g1-${run}@example.test`])).rows[0].id;
    u2 = (await admin.query("INSERT INTO users (email, password_hash, full_name, status) VALUES ($1, 'x', 'Guided Two', 'active') RETURNING id", [`g2-${run}@example.test`])).rows[0].id;
    a = (await admin.query("INSERT INTO businesses (name, slug) VALUES ($1, $2) RETURNING id", [`Guided A ${run}`, `guided-a-${run}`])).rows[0].id;
    b = (await admin.query("INSERT INTO businesses (name, slug) VALUES ($1, $2) RETURNING id", [`Guided B ${run}`, `guided-b-${run}`])).rows[0].id;
    await admin.query("INSERT INTO surveys (owner_type, business_id, name, status) VALUES ('business', $1, 'd1', 'draft'), ('business', $1, 'd2', 'draft'), ('business', $1, 'p1', 'published')", [a]);
    await admin.query("INSERT INTO surveys (owner_type, business_id, name, status) VALUES ('business', $1, 'other', 'draft')", [b]);
    await admin.query("INSERT INTO communication_campaigns (business_id, name, channel, body, audience, status) VALUES ($1, 'c1', 'email', 'x', '{}'::jsonb, 'draft'), ($1, 'c2', 'email', 'x', '{}'::jsonb, 'completed')", [a]);
  });
  afterAll(async () => { await admin.end(); });

  it('counts only draft rows of the caller business and ignores published or completed ones', async () => {
    const tasks = await svc.list(a, all);
    expect(Object.fromEntries(tasks.map((t) => [t.workflow, t.count]))).toEqual({ survey: 2, communication_campaign: 1 });
    expect(tasks.every((t) => t.lastEditedAt !== null)).toBe(true);
  });

  it('never leaks another business and honours the permission gate', async () => {
    expect((await svc.list(b, all)).map((t) => `${t.workflow}:${t.count}`)).toEqual(['survey:1']);
    expect(await svc.list(a, new Set())).toEqual([]);
    expect((await svc.list(a, new Set(['survey:view']))).map((t) => t.workflow)).toEqual(['survey']);
  });

  it('GUIDED-UX-01D phase 2: snooze hides only for that user until it expires; dismiss hides until a draft is edited again', async () => {
    const now = new Date();
    expect(await svc.setReminder(u1, a, all, 'survey', 'snooze', now)).toBe(true);
    expect((await svc.list(a, all, u1, now)).map((t) => t.workflow)).toEqual(expect.not.arrayContaining(['survey']));
    expect((await svc.list(a, all, u2, now)).map((t) => t.workflow)).toContain('survey');
    const later = new Date(now.getTime() + 73 * 3_600_000);
    expect((await svc.list(a, all, u1, later)).map((t) => t.workflow)).toContain('survey');

    const dismissedAt = new Date();
    expect(await svc.setReminder(u2, a, all, 'communication_campaign', 'dismiss', dismissedAt)).toBe(true);
    expect((await svc.list(a, all, u2, dismissedAt)).map((t) => t.workflow)).not.toContain('communication_campaign');
    await new Promise((r) => setTimeout(r, 50));
    await admin.query("INSERT INTO communication_campaigns (business_id, name, channel, body, audience, status) VALUES ($1, 'c-new', 'email', 'x', '{}'::jsonb, 'draft')", [a]);
    const afterEdit = new Date(Date.now() + 2000);
    expect((await svc.list(a, all, u2, afterEdit)).map((t) => t.workflow)).toContain('communication_campaign');
  });

  it('refuses a reminder for a workflow the caller may not use, writes nothing, and stores no content', async () => {
    expect(await svc.setReminder(u1, a, new Set(['survey:view']), 'loyalty_programme', 'dismiss')).toBe(false);
    const rows = (await admin.query("SELECT workflow FROM guided_task_reminder_states WHERE user_id = $1 AND business_id = $2", [u1, a])).rows;
    expect(rows.map((r) => r.workflow)).toEqual(['survey']);
    const cols = (await admin.query("SELECT column_name FROM information_schema.columns WHERE table_name = 'guided_task_reminder_states' ORDER BY 1")).rows.map((r) => r.column_name);
    expect(cols).toEqual(['business_id', 'dismissed_at', 'snoozed_until', 'updated_at', 'user_id', 'workflow']);
  });

  it('GUIDED-UX-01E: counts only the caller own feedback form draft, never a colleague draft, and only with feedback:manage', async () => {
    await admin.query("INSERT INTO feedback_form_drafts (business_id, user_id, name, questions) VALUES ($1, $2, 'mine', '[]'::jsonb), ($1, $3, 'theirs', '[]'::jsonb)", [a, u1, u2]);
    const withFeedback = new Set([...all, 'feedback:manage']);
    expect((await svc.list(a, withFeedback, u1)).find((t) => t.workflow === 'feedback_form')?.count).toBe(1);
    expect((await svc.list(a, withFeedback, u2)).find((t) => t.workflow === 'feedback_form')?.count).toBe(1);
    expect((await svc.list(b, withFeedback, u1)).find((t) => t.workflow === 'feedback_form')).toBeUndefined();
    expect((await svc.list(a, all, u1)).find((t) => t.workflow === 'feedback_form')).toBeUndefined();
    expect((await svc.list(a, withFeedback)).find((t) => t.workflow === 'feedback_form')).toBeUndefined(); // no caller identity: nothing is counted
    expect(await svc.setReminder(u1, a, withFeedback, 'feedback_form', 'snooze')).toBe(true);
    expect((await svc.list(a, withFeedback, u1)).find((t) => t.workflow === 'feedback_form')).toBeUndefined();
    expect((await svc.list(a, withFeedback, u2)).find((t) => t.workflow === 'feedback_form')?.count).toBe(1);
  });
});
