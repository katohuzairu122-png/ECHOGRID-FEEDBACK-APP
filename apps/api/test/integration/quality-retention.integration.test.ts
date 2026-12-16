import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { randomBytes } from 'node:crypto';
import { QUALITY_OPEN_STATUSES } from '@echo-grid-feedback/shared-types';
// @ts-expect-error plain ESM script (no type declarations); the test exercises its exported functions
import { MAX_BATCH, OPEN_STATUSES, countExpired, purgeExpired } from '../../scripts/quality-retention-purge.mjs';

/** QUALITY-01 batch 4 against real PostgreSQL: only expired, non-open reports are purged; history goes with them; dry run changes nothing. Synthetic data. */
const databaseUrl = process.env.DATABASE_URL;
if (databaseUrl && !['localhost', '127.0.0.1'].includes(new URL(databaseUrl).hostname)) throw new Error('Needs a loopback PostgreSQL database.');

describe('retention script contract', () => {
  it('keeps the open-status list in step with shared-types', () => {
    expect([...OPEN_STATUSES].sort()).toEqual([...QUALITY_OPEN_STATUSES].sort());
  });
  it('rejects a bad timestamp or batch size', async () => {
    const stub = {} as never;
    await expect(purgeExpired(stub, new Date('x'), 10)).rejects.toThrow(/timestamp/);
    await expect(purgeExpired(stub, new Date(), 0)).rejects.toThrow(/batch/);
    await expect(purgeExpired(stub, new Date(), MAX_BATCH + 1)).rejects.toThrow(/batch/);
  });
});

describe.skipIf(!databaseUrl)('QUALITY-01 batch 4: retention purge (real PostgreSQL)', () => {
  let client: Client; let cust: string;
  const q = async (text: string, values: unknown[] = []) => (await client.query(text, values)).rows;
  const mk = async (status: string, expired: boolean, tag: string) => {
    const r = await q(
      `insert into quality_reports (reporter_customer_id, reporter_role, category, description, route, locale, device_category, dedupe_key, status, created_at, expires_at)
       values ($1,'customer','WRONG_TRANSLATION',$2,'/x','fr','desktop',$3,$4, now() - interval '800 days', now() + ($5 || ' days')::interval) returning id`,
      [cust, `retention ${tag}`, randomBytes(32).toString('hex'), status, expired ? '-1' : '30']);
    const id = r[0].id as string;
    await q(`insert into quality_report_events (report_id, to_status, actor_kind) values ($1,$2,'system')`, [id, 'SUBMITTED']);
    return id;
  };
  const exists = async (id: string) => (await q('select 1 from quality_reports where id=$1', [id])).length === 1;
  const events = async (id: string) => (await q('select 1 from quality_report_events where report_id=$1', [id])).length;

  beforeAll(async () => {
    client = new Client({ connectionString: databaseUrl }); await client.connect();
    cust = (await q(`insert into customers (phone, full_name) values ($1,'Retention') returning id`, [`+2547${Math.floor(Math.random() * 1e8).toString().padStart(8, '0')}`]))[0].id as string;
  });
  afterAll(async () => {
    await client.query('delete from quality_reports where reporter_customer_id = $1', [cust]);
    await client.query('delete from customers where id = $1', [cust]);
    await client.end();
  });

  it('dry run counts but deletes nothing; purge removes only expired non-open reports and their history', async () => {
    const expiredClosed = await mk('RESOLVED', true, 'a');
    const expiredOpen = await mk('IN_PROGRESS', true, 'b');
    const expiredReopened = await mk('REOPENED', true, 'c');
    const freshClosed = await mk('RESOLVED', false, 'd');
    const now = new Date();
    expect(await countExpired(client, now)).toBeGreaterThanOrEqual(1);
    expect(await exists(expiredClosed)).toBe(true);
    const removed = await purgeExpired(client, now, 100);
    expect(removed).toBeGreaterThanOrEqual(1);
    expect(await exists(expiredClosed)).toBe(false);
    expect(await events(expiredClosed)).toBe(0);
    expect(await exists(expiredOpen)).toBe(true);
    expect(await exists(expiredReopened)).toBe(true);
    expect(await exists(freshClosed)).toBe(true);
    expect(await events(freshClosed)).toBe(1);
  });

  it('respects the batch size', async () => {
    const ids = [await mk('CLOSED', true, 'e1'), await mk('CLOSED', true, 'e2'), await mk('CLOSED', true, 'e3')];
    const first = await purgeExpired(client, new Date(), 1);
    expect(first).toBe(1);
    await purgeExpired(client, new Date(), 500);
    for (const id of ids) expect(await exists(id)).toBe(false);
  });

  it('history alone can still not be deleted while its report exists', async () => {
    const id = await mk('RESOLVED', false, 'f');
    await expect(client.query('delete from quality_report_events where report_id=$1', [id])).rejects.toThrow(/QUALITY_REPORT_EVENTS_IMMUTABLE/);
  });
});
