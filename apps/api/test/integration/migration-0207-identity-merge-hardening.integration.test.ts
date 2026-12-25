import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';

/**
 * HFR-12-R01F: migration compatibility for 0206 -> 0207. 0206 (merged, not yet applied to any shared database) stays byte-for-byte unchanged; 0207 is purely
 * additive (new nullable columns, new constraints, one guard function and trigger). The upgrade is exercised inside a scratch schema in ONE transaction that is
 * rolled back, so nothing persists. Disposable database only.
 */
const DIR = join(__dirname, '../../drizzle');
const read = (name: string) => readFileSync(join(DIR, name), 'utf8');
const M0206 = '4283f3b02ad16d9b2c2f324cffff7c78c2ff35c60eb85647cf05d2d9fa85e354';
const statements = (sql: string) => sql.split('--> statement-breakpoint').map((x) => x.trim()).filter(Boolean);

describe('migrations 0206 -> 0207 (static)', () => {
  it('0206 is unchanged from what was merged', () => {
    expect(createHash('sha256').update(read('0206_identity_merge_cases.sql')).digest('hex')).toBe(M0206);
  });
  it('0207 is additive: no DROP TABLE/COLUMN, DELETE, UPDATE of data, TRUNCATE or type change', () => {
    const sql = read('0207_identity_merge_hardening.sql').replace(/--[^\n]*/g, '');
    expect(sql).not.toMatch(/\b(DROP\s+(TABLE|COLUMN|CONSTRAINT|INDEX)|DELETE\s+FROM|ALTER\s+COLUMN)\b/i);
    expect(sql).not.toMatch(/(?<!BEFORE )\bTRUNCATE\s+(TABLE|ONLY|")/i);
    expect(sql).not.toMatch(/\bUPDATE\s+"/i);
    for (const stmt of statements(sql)) expect(stmt).toMatch(/^(ALTER TABLE "identity_merge_cases" ADD (COLUMN|CONSTRAINT)|CREATE OR REPLACE FUNCTION identity_merge_cases_guard|CREATE OR REPLACE FUNCTION identity_merge_truncate_denied|CREATE TRIGGER identity_merge_cases_(guard_trg|no_truncate)|ALTER TABLE identity_merge_cases ENABLE ALWAYS TRIGGER identity_merge_cases_(guard_trg|no_truncate))/);
  });
});

describe.skipIf(!process.env.DATABASE_URL)('migrations 0206 -> 0207 (integration, rolled back)', () => {
  let db: Client;
  beforeAll(async () => { db = new Client({ connectionString: process.env.DATABASE_URL }); await db.connect(); });
  afterAll(async () => { await db.end(); });

  it('a case row written under 0206 survives the 0207 upgrade untouched, and the new guarantees apply from then on', async () => {
    const schema = `mig0207_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;
    await db.query('BEGIN');
    try {
      await db.query(`CREATE SCHEMA ${schema}`);
      await db.query(`SET LOCAL search_path = ${schema}, public`);
      for (const stmt of statements(read('0206_identity_merge_cases.sql'))) await db.query(stmt);
      const user = (await db.query("INSERT INTO public.users (email, full_name, password_hash, status) VALUES ($1,'Mig user','x','active') RETURNING id", [`mig0207-${schema}@example.test`])).rows[0].id as string;
      const a = (await db.query("INSERT INTO public.customers (status, phone) VALUES ('active', $1) RETURNING id", [`+1577${Math.floor(Math.random() * 9e9 + 1e9)}`])).rows[0].id as string;
      const b = (await db.query("INSERT INTO public.customers (status, phone) VALUES ('active', $1) RETURNING id", [`+1578${Math.floor(Math.random() * 9e9 + 1e9)}`])).rows[0].id as string;
      const id = (await db.query(`INSERT INTO ${schema}.identity_merge_cases (survivor_customer_id, retired_customer_id, reason, plan_digest, plan, proposed_by_user_id) VALUES ($1,$2,'Created under migration 0206 only',$3,'{}'::jsonb,$4) RETURNING id`, [a, b, 'a'.repeat(64), user])).rows[0].id as string;
      const before = (await db.query(`SELECT * FROM ${schema}.identity_merge_cases WHERE id = $1`, [id])).rows[0];
      for (const stmt of statements(read('0207_identity_merge_hardening.sql'))) await db.query(stmt);
      const after = (await db.query(`SELECT * FROM ${schema}.identity_merge_cases WHERE id = $1`, [id])).rows[0];
      for (const k of Object.keys(before)) expect(after[k], k).toEqual(before[k]);               // existing data identical
      expect(after).toMatchObject({ rollback_dependents: null, rollback_justification: null, rollback_mfa_verified_at: null, rollback_mfa_verified_by_user_id: null }); // new columns are empty
      await db.query('SAVEPOINT s1');
      await expect(db.query(`DELETE FROM ${schema}.identity_merge_cases WHERE id = $1`, [id])).rejects.toThrow(/never deleted/);
      await db.query('ROLLBACK TO SAVEPOINT s1');
      await expect(db.query(`TRUNCATE ${schema}.identity_merge_cases`)).rejects.toThrow(/cannot be truncated/);
      await db.query('ROLLBACK TO SAVEPOINT s1');
      await expect(db.query(`UPDATE ${schema}.identity_merge_cases SET executed_by_user_id = proposed_by_user_id WHERE id = $1`, [id])).rejects.toThrow(/executor_distinct/);
    } finally {
      await db.query('ROLLBACK');
    }
    expect((await db.query('SELECT 1 FROM pg_namespace WHERE nspname LIKE $1', ['mig0207_%'])).rows).toHaveLength(0); // nothing persisted
  });
});
