import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * GCLAP-01E block E1: the 0208 table, exercised inside ONE rolled-back transaction in a scratch schema. Disposable database only; nothing persists.
 * Covers: additive SQL, default OFF (no rows), the category check, one row per (customer, category), cascade with the customer, required categories not storable.
 */
const sqlText = readFileSync(join(__dirname, '../../drizzle/0208_customer_notification_categories.sql'), 'utf8');
const statements = sqlText.split('--> statement-breakpoint').map((x) => x.trim()).filter(Boolean);

describe('0208 customer_notification_categories (static)', () => {
  it('is additive: only CREATE TABLE and ADD CONSTRAINT', () => {
    expect(sqlText).not.toMatch(/\b(DROP\s+(TABLE|COLUMN|CONSTRAINT|INDEX)|DELETE\s+FROM|TRUNCATE\s+(TABLE|ONLY|")|UPDATE\s+")/i);
    for (const s of statements) expect(s).toMatch(/^(CREATE TABLE "customer_notification_categories"|ALTER TABLE "customer_notification_categories" ADD CONSTRAINT)/);
  });
});

describe.skipIf(!process.env.DATABASE_URL)('0208 customer_notification_categories (integration, rolled back)', () => {
  let db: Client;
  beforeAll(async () => { db = new Client({ connectionString: process.env.DATABASE_URL }); await db.connect(); });
  afterAll(async () => { await db.end(); });

  it('defaults to no rows, enforces the key set and uniqueness, and cascades with the customer', async () => {
    const schema = `mig0208_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;
    await db.query('BEGIN');
    try {
      await db.query(`CREATE SCHEMA ${schema}`);
      await db.query(`SET LOCAL search_path = ${schema}, public`);
      await db.query('CREATE TABLE customers (id uuid PRIMARY KEY DEFAULT gen_random_uuid())');
      const sqls = statements.map((s) => s.replace(/"public"\."customers"/g, '"customers"'));
      for (const s of sqls) await db.query(s);
      const { rows } = await db.query<{ id: string }>('INSERT INTO customers DEFAULT VALUES RETURNING id');
      const customerId = rows[0]!.id;
      const none = await db.query('SELECT 1 FROM customer_notification_categories WHERE customer_id = $1', [customerId]);
      expect(none.rowCount).toBe(0);
      await db.query("INSERT INTO customer_notification_categories (customer_id, category, enabled) VALUES ($1, 'surveys', true)", [customerId]);
      await db.query('SAVEPOINT a');
      await expect(db.query("INSERT INTO customer_notification_categories (customer_id, category, enabled) VALUES ($1, 'surveys', false)", [customerId])).rejects.toThrow(/duplicate key|pk/i);
      await db.query('ROLLBACK TO SAVEPOINT a');
      for (const bad of ['security_alerts', 'transaction_confirmations', 'nonsense']) {
        await db.query('SAVEPOINT b');
        await expect(db.query('INSERT INTO customer_notification_categories (customer_id, category, enabled) VALUES ($1, $2, true)', [customerId, bad])).rejects.toThrow(/check/i);
        await db.query('ROLLBACK TO SAVEPOINT b');
      }
      await db.query('DELETE FROM customers WHERE id = $1', [customerId]);
      const gone = await db.query('SELECT 1 FROM customer_notification_categories');
      expect(gone.rowCount).toBe(0);
    } finally {
      await db.query('ROLLBACK');
    }
  });
});
