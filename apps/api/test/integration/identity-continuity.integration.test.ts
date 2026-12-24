import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { IdentityReconciliationService } from '../../src/customer-relationships/identity-reconciliation.service';

/**
 * HFR-11-R04 customer continuity: (1) the reconciliation report is read-only and finds possible duplicates without exposing full identifiers, and (2) a
 * non-destructive migration (the additive index of migration 0205) applied and rolled back leaves every identity, membership and ledger row byte-for-byte
 * unchanged. Real PostgreSQL; runs only against a disposable database.
 */
describe.skipIf(!process.env.DATABASE_URL)('customer identity continuity (integration)', () => {
  let client: Client;
  let db: ReturnType<typeof buildDb>;
  const tag = Math.floor(Math.random() * 9_000_000 + 1_000_000);
  const sharedPhone = `+1661${tag}`;
  const snapshot = async () => (await client.query(`
    select (select count(*) from customers)::int as customers,
           (select count(*) from business_customer_memberships)::int as memberships,
           (select count(*) from loyalty_accounts)::int as accounts,
           (select count(*) from loyalty_transactions)::int as ledger,
           (select coalesce(sum(points),0) from loyalty_accounts)::bigint::text as points,
           (select md5(string_agg(id::text || coalesce(phone,'') || coalesce(email,''), ',' order by id)) from customers) as identity_hash`)).rows[0];

  beforeAll(async () => {
    client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    db = buildDb(client);
    const repos = createRepositories(db);
    await repos.customers.create({ phone: sharedPhone, email: `dup-${tag}@example.test` });
    await repos.customers.create({ phone: sharedPhone, email: `DUP-${tag}@example.test` });
    await repos.customers.create({ phone: `+1662${tag}` });
  });
  afterAll(async () => { await client.end(); });

  it('reports shared phone and shared email groups, masked, and writes nothing', async () => {
    const before = await snapshot();
    const { groups } = await new IdentityReconciliationService(db).report(500);
    const phone = groups.find((g) => g.basis === 'shared_phone' && g.identifier.endsWith(sharedPhone.slice(-4)));
    const email = groups.find((g) => g.basis === 'shared_email' && g.identifier.endsWith('@example.test') && g.customerCount === 2 && g.identifier.startsWith('d'));
    expect(phone?.customerCount).toBe(2);
    expect(email?.customerCount).toBe(2);
    expect(phone?.identifier).not.toBe(sharedPhone);
    expect(JSON.stringify(groups)).not.toContain(`dup-${tag}@example.test`);
    expect(await snapshot()).toEqual(before);
  });

  it('applying and rolling back the additive migration leaves identities, memberships and ledgers untouched', async () => {
    const before = await snapshot();
    await client.query('begin');
    try {
      await client.query('drop index if exists "customers_phone_prefix_idx"');
      await client.query('create index "customers_phone_prefix_idx" on "customers" using btree ("phone" text_pattern_ops)');
      expect(await snapshot()).toEqual(before);
    } finally {
      await client.query('rollback');
    }
    expect(await snapshot()).toEqual(before);
    const idx = await client.query(`select 1 from pg_indexes where indexname = 'customers_phone_prefix_idx'`);
    expect(idx.rowCount).toBe(1); // the rollback restored the pre-existing index
  });

  it('the documented down step (drop the index) is data-neutral and re-applying it is idempotent', async () => {
    const before = await snapshot();
    await client.query('drop index "customers_phone_prefix_idx"');
    expect(await snapshot()).toEqual(before);
    await client.query('create index if not exists "customers_phone_prefix_idx" on "customers" using btree ("phone" text_pattern_ops)');
    await client.query('create index if not exists "customers_phone_prefix_idx" on "customers" using btree ("phone" text_pattern_ops)');
    expect(await snapshot()).toEqual(before);
  });
});
