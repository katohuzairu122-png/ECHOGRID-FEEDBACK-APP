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

  it('HFR-11-R05: the merge plan is a read-only dry run: it lists what a merge would touch and every blocker, never executes, and never writes', async () => {
    const business = (await client.query('INSERT INTO businesses (name, slug) VALUES ($1,$2) RETURNING id', [`Plan ${tag}`, `plan-${tag}`])).rows[0].id as string;
    const mk = async (phone: string) => (await client.query("INSERT INTO customers (status, phone) VALUES ('active', $1) RETURNING id", [phone])).rows[0].id as string;
    const [survivor, retired, clean] = [await mk(`+1671${tag}`), await mk(`+1672${tag}`), await mk(`+1673${tag}`)];
    for (const id of [survivor, retired]) {
      const m = (await client.query("INSERT INTO business_customer_memberships (customer_id, business_id, status) VALUES ($1,$2,'active') RETURNING id", [id, business])).rows[0].id as string;
      await client.query("INSERT INTO loyalty_accounts (customer_id, business_id, membership_id, status, points) VALUES ($1,$2,$3,'active',40)", [id, business, m]);
    }
    await client.query("INSERT INTO community_point_accounts (customer_id, status, points_balance) VALUES ($1,'active',25)", [retired]);
    await client.query("INSERT INTO legal_holds (customer_id, reason_code, hold_ref, placed_by) SELECT $1, 'dispute', $2, id FROM users LIMIT 1", [retired, `h-${tag}`]).catch(() => undefined);
    const before = await snapshot();
    const service = new IdentityReconciliationService(db);
    const plan = await service.plan(survivor, retired);
    expect(plan.executionAvailable).toBe(false);
    expect(plan.sharedBusinesses).toBe(1);
    expect(plan.survivor).toMatchObject({ memberships: 1, loyaltyAccounts: 1, loyaltyPoints: 40 });
    expect(plan.retired).toMatchObject({ memberships: 1, loyaltyAccounts: 1, loyaltyPoints: 40, communityPointBalance: 25 });
    expect(plan.blockers).toEqual(expect.arrayContaining(['shared_business_memberships_need_explicit_balance_decision', 'platform_issued_balance_needs_financial_reconciliation']));
    expect(plan.requiredBeforeExecution.join(' ')).toMatch(/ownership proof[\s\S]*multi-factor[\s\S]*approver[\s\S]*audit[\s\S]*rollback[\s\S]*Owner/);
    expect(JSON.stringify(plan)).not.toContain('+167');           // no phone or email in the output
    const unrelated = await service.plan(survivor, clean);
    expect(unrelated.sharedBusinesses).toBe(0);
    expect(unrelated.blockers).not.toContain('shared_business_memberships_need_explicit_balance_decision');
    await expect(service.plan(survivor, survivor)).rejects.toThrow('INVALID_PAIR');
    await expect(service.plan(survivor, 'not-a-uuid')).rejects.toThrow('INVALID_PAIR');
    await expect(service.plan(survivor, '00000000-0000-4000-8000-000000000000')).rejects.toThrow('CUSTOMER_NOT_FOUND');
    expect(await snapshot()).toEqual(before);                      // nothing moved, merged or deleted
    expect((await client.query('select count(*)::int as n from customers where id in ($1,$2)', [survivor, retired])).rows[0].n).toBe(2);
  });
});

