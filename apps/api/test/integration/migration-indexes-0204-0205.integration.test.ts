import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';

/**
 * HFR-11-R05: migration integrity for the two additive index migrations that are NOT applied to any shared database (0204 kiosk window, 0205 phone prefix).
 * Disposable database only. Proves the indexes exist and are valid, that rolling them back (DROP INDEX) loses no data and changes no query result (only the
 * plan), and that re-applying the committed SQL restores them exactly. Neither migration touches rows, constraints or columns.
 */
const SQL = (name: string) => readFileSync(join(__dirname, '../../drizzle', name), 'utf8').trim().replace(/;$/, '');
const M0204 = SQL('0204_kiosk_checkins_recent_idx.sql');
const M0205 = SQL('0205_customers_phone_prefix_idx.sql');

describe.skipIf(!process.env.DATABASE_URL)('migrations 0204 and 0205 (integration, disposable database)', () => {
  const run = crypto.randomUUID().slice(0, 8);
  const base = `+8${String(Date.now()).slice(-7)}`;
  let db: Client; let business = '';
  const indexInfo = async (name: string) => (await db.query<{ valid: boolean; def: string }>(
    `SELECT i.indisvalid AS valid, pg_get_indexdef(i.indexrelid) AS def FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid WHERE c.relname = $1`, [name])).rows[0];
  const fingerprint = async () => (await db.query<{ n: string; h: string }>(
    `SELECT count(*)::text AS n, md5(string_agg(phone || ':' || id::text, ',' ORDER BY id)) AS h FROM customers WHERE phone LIKE $1`, [`${base}%`])).rows[0]!;
  const prefix = async () => (await db.query<{ phone: string }>(
    `SELECT phone FROM customers WHERE phone LIKE $1 ORDER BY phone, id LIMIT 5`, [`${base}00%`])).rows.map((r) => r.phone);

  beforeAll(async () => {
    db = new Client({ connectionString: process.env.DATABASE_URL }); await db.connect();
    business = (await db.query('INSERT INTO businesses (name, slug) VALUES ($1,$2) RETURNING id', [`Mig ${run}`, `mig-${run}`])).rows[0].id;
    for (let i = 0; i < 30; i += 1) await db.query('INSERT INTO customers (status, phone, full_name) VALUES ($1,$2,$3)', ['active', `${base}${String(i).padStart(3, '0')}`, `Mig${i}`]);
  });
  afterAll(async () => {
    await db.query('DROP INDEX IF EXISTS customers_phone_prefix_idx').catch(() => undefined);
    await db.query(M0205.replace('CREATE INDEX', 'CREATE INDEX IF NOT EXISTS')).catch(() => undefined); // leave the disposable database as migrated
    await db.query(M0204.replace('CREATE INDEX', 'CREATE INDEX IF NOT EXISTS')).catch(() => undefined);
    await db.end();
  });

  it('the migrations are additive: only CREATE INDEX statements, no destructive or data-changing SQL', () => {
    for (const sql of [M0204, M0205]) {
      expect(sql).toMatch(/^CREATE INDEX "[a-z_]+" ON "[a-z_]+" USING btree /);
      expect(sql).not.toMatch(/\b(DROP|ALTER|DELETE|UPDATE|INSERT|TRUNCATE|CONCURRENTLY)\b/i);
    }
  });

  it('both indexes are present and valid, and 0205 uses text_pattern_ops so a LIKE prefix can use it under any collation', async () => {
    const a = await indexInfo('kiosk_checkins_business_created_idx');
    const b = await indexInfo('customers_phone_prefix_idx');
    expect(a?.valid).toBe(true); expect(a?.def).toContain('(business_id, created_at)');
    expect(b?.valid).toBe(true); expect(b?.def).toContain('text_pattern_ops');
    await db.query('SET enable_seqscan = off');
    const plan = (await db.query<{ 'QUERY PLAN': string }>(`EXPLAIN SELECT phone FROM customers WHERE phone LIKE $1 ORDER BY phone LIMIT 5`.replace('$1', `'${base}00%'`))).rows.map((r) => r['QUERY PLAN']).join('\n');
    await db.query('RESET enable_seqscan');
    expect(plan).toContain('customers_phone_prefix_idx');
  });

  it('rollback (DROP INDEX) preserves every row and every query result; only the plan changes; re-applying the committed SQL restores the index', async () => {
    const before = { rows: await fingerprint(), prefix: await prefix() };
    expect(before.rows.n).toBe('30');
    await db.query('BEGIN');
    try {
      await db.query('DROP INDEX customers_phone_prefix_idx');
      await db.query('DROP INDEX kiosk_checkins_business_created_idx');
      expect(await indexInfo('customers_phone_prefix_idx')).toBeUndefined();
      expect(await fingerprint()).toEqual(before.rows);       // data preserved
      expect(await prefix()).toEqual(before.prefix);          // compatibility: same answer without the index
      await db.query(M0205); await db.query(M0204);           // re-apply exactly what the journal contains
      expect((await indexInfo('customers_phone_prefix_idx'))?.valid).toBe(true);
      expect((await indexInfo('kiosk_checkins_business_created_idx'))?.valid).toBe(true);
      expect(await fingerprint()).toEqual(before.rows);
    } finally {
      await db.query('ROLLBACK');                              // the disposable database is left exactly as it was
    }
    expect((await indexInfo('customers_phone_prefix_idx'))?.valid).toBe(true);
    expect(await fingerprint()).toEqual(before.rows);
  });

  it('re-applying a migration that already ran fails loudly instead of silently duplicating (the migrator records applied files)', async () => {
    await expect(db.query(M0205)).rejects.toThrow(/already exists/);
    await expect(db.query(M0204)).rejects.toThrow(/already exists/);
    void business;
  });
});
