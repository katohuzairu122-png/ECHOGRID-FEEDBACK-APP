import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { randomBytes, randomUUID } from 'node:crypto';
import { buildDb } from '../../src/db/client';
import { OperationalInboxService } from '../../src/notifications/operational-inbox.service';

/** MASTER-08: administrators see reports and operational incidents awaiting review in the operational inbox, without the reporter or the text. Synthetic data only. */
const databaseUrl = process.env.DATABASE_URL;
if (databaseUrl && !['localhost', '127.0.0.1'].includes(new URL(databaseUrl).hostname)) throw new Error('Needs a loopback PostgreSQL database.');

describe.skipIf(!databaseUrl)('MASTER-08: operational inbox review kinds (real PostgreSQL)', () => {
  let client: Client; let cust: string; let admin: string; let svc: OperationalInboxService;
  const q = async (text: string, values: unknown[] = []) => (await client.query(text, values)).rows;
  const mk = async (category: string, status: string, tag: string) => (await q(
    `insert into quality_reports (reporter_customer_id, reporter_role, category, description, route, locale, device_category, dedupe_key, status, expires_at)
     values ($1,'customer',$2,$3,'/x','fr','desktop',$4,$5, now() + interval '30 days') returning id`, [cust, category, `inbox ${tag} ${randomUUID()}`, randomBytes(32).toString('hex'), status]))[0].id as string;

  beforeAll(async () => {
    client = new Client({ connectionString: databaseUrl }); await client.connect();
    svc = new OperationalInboxService(buildDb(client));
    cust = (await q(`insert into customers (phone, full_name) values ($1,'Inbox Reporter') returning id`, [`+2547${Math.floor(Math.random() * 1e8).toString().padStart(8, '0')}`]))[0].id as string;
    admin = (await q(`insert into users (email, full_name, password_hash, status, platform_role) values ($1,'Inbox Admin','x','active','admin') returning id`, [`q08-${randomUUID().slice(0, 8)}@example.test`]))[0].id as string;
  });
  afterAll(async () => {
    await client.query('delete from operational_inbox_reads where user_id = $1', [admin]);
    await client.query('delete from operational_inbox_preferences where user_id = $1', [admin]);
    await client.query('delete from quality_reports where reporter_customer_id = $1', [cust]);
    await client.query('delete from customers where id = $1', [cust]);
    await client.query('delete from users where id = $1', [admin]);
    await client.end();
  });

  it('lists new reports and incidents as review items, hides handled ones, never exposes the reporter or text, and supports read and mute', async () => {
    const rep = await mk('WRONG_TRANSLATION', 'SUBMITTED', 'rep');
    const inc = await mk('OPERATIONAL_INCIDENT', 'SUBMITTED', 'inc');
    const done = await mk('SPELLING_ERROR', 'RESOLVED', 'done');
    const scope = { userId: admin };
    const first = await svc.list(scope, { unreadOnly: false, limit: 50, offset: 0 });
    const byId = new Map(first.items.map((i) => [i.sourceId, i]));
    expect(byId.get(rep)?.kind).toBe('report_submitted');
    expect(byId.get(inc)?.kind).toBe('incident_reported');
    expect(byId.has(done)).toBe(false);
    expect(JSON.stringify(first.items.filter((i) => [rep, inc].includes(i.sourceId)))).not.toMatch(/Inbox Reporter|inbox rep|inbox inc|reporter/i);
    expect(first.preferences.map((p) => p.kind)).toEqual(expect.arrayContaining(['report_submitted', 'incident_reported', 'appeal_submitted']));
    await svc.mark(scope, 'report_submitted', rep, true);
    expect((await svc.list(scope, { unreadOnly: false, limit: 50, offset: 0 })).items.find((i) => i.sourceId === rep)?.read).toBe(true);
    await svc.preference(scope, 'incident_reported', false);
    expect((await svc.list(scope, { unreadOnly: false, limit: 50, offset: 0 })).items.some((i) => i.sourceId === inc)).toBe(false);
    await svc.preference(scope, 'incident_reported', true);
    // once handled it leaves the inbox
    await q(`update quality_reports set status = 'TRIAGED' where id = $1`, [rep]);
    expect((await svc.list(scope, { unreadOnly: false, limit: 50, offset: 0 })).items.some((i) => i.sourceId === rep)).toBe(false);
  });

  it('business scope never sees platform review kinds', async () => {
    const bizless = await svc.list({ userId: admin, businessId: randomUUID() }, { unreadOnly: false, limit: 50, offset: 0 });
    expect(bizless.items).toEqual([]);
    expect(bizless.preferences.map((p) => p.kind)).toEqual(['member_joined']);
  });
});
