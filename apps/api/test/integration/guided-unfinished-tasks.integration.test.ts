import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { UnfinishedTasksService } from '../../src/guided/unfinished-tasks.service';

/** GUIDED-UX-01D phase 1 (real PostgreSQL, synthetic business): counts come from the existing draft states and respect business isolation. */
describe.skipIf(!process.env.DATABASE_URL)('Unfinished tasks from existing drafts (integration)', () => {
  const run = crypto.randomUUID().slice(0, 8);
  let admin: Client; let svc: UnfinishedTasksService; let a: string; let b: string;
  const all = new Set(['survey:view', 'loyalty:view', 'loyalty:accounts:view']);

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    svc = new UnfinishedTasksService(buildDb(admin) as never);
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
});
