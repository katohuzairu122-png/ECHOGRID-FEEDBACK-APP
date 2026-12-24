import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CustomerMembershipService } from '../../src/customer-relationships/customer-membership.service';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';

/**
 * HFR-12D: loyalty identity is business-level and permanent. Branches only ATTRIBUTE (an onboarding event records where a join happened); there is no
 * branch-level loyalty identity, account or QR identity. Real PostgreSQL; disposable database only.
 */
describe.skipIf(!process.env.DATABASE_URL)('loyalty enrolment: one business-level identity, branch attribution only (integration)', () => {
  const run = randomUUID().slice(0, 8);
  let db: Client; let businessId = ''; let branchA = ''; let branchB = ''; let customerId = '';
  const join = (branchId: string, reference: string) => new CustomerMembershipService(buildDb(db)).join({
    customerId, businessId, onboardingSource: 'business_qr', onboardingReference: reference, consentVersion: 'v1', idempotencyKey: `idem-${reference}`,
    attribution: { source: 'business_qr', branchId, reference },
  });

  beforeAll(async () => {
    db = new Client({ connectionString: process.env.DATABASE_URL }); await db.connect();
    const repos = createRepositories(buildDb(db));
    businessId = (await repos.businesses.create({ name: `Identity ${run}`, slug: `identity-${run}` })).id;
    for (const name of ['A', 'B']) {
      const id = (await db.query('INSERT INTO branches (business_id, name, slug) VALUES ($1,$2,$3) RETURNING id', [businessId, `Branch ${name} ${run}`, `branch-${name.toLowerCase()}-${run}`])).rows[0].id as string;
      if (name === 'A') branchA = id; else branchB = id;
    }
    customerId = (await repos.customers.create({ phone: `+1599${Math.floor(Math.random() * 9_000_000 + 1_000_000)}`, phoneVerifiedAt: new Date() })).id;
  });
  afterAll(async () => { await db.end(); });
  const n = async (sql: string, v: unknown[]) => Number((await db.query(sql, v)).rows[0].n);

  it('joining through two different branch QR codes of one business yields ONE membership and ONE loyalty account, with the first branch kept as attribution', async () => {
    const first = await join(branchA, `qr-a-${run}`);
    const second = await join(branchB, `qr-b-${run}`);
    expect(second.membership.id).toBe(first.membership.id);
    expect(second.loyaltyAccount.id).toBe(first.loyaltyAccount.id);
    expect(await n('SELECT count(*)::int AS n FROM business_customer_memberships WHERE customer_id = $1 AND business_id = $2', [customerId, businessId])).toBe(1);
    expect(await n('SELECT count(*)::int AS n FROM loyalty_accounts WHERE customer_id = $1 AND business_id = $2', [customerId, businessId])).toBe(1);
    const events = (await db.query('SELECT branch_id FROM customer_onboarding_events WHERE membership_id = $1', [first.membership.id])).rows;
    expect(events.length).toBeGreaterThanOrEqual(1);
    expect(events.every((e: { branch_id: string }) => e.branch_id === branchA)).toBe(true); // the replay through branch B did not rewrite where the customer joined
  });

  it('the schema has no branch-level loyalty identity: membership and loyalty account carry no branch column and are unique per customer and business', async () => {
    const cols = (await db.query(`SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'branch_id'
      AND table_name IN ('business_customer_memberships','loyalty_accounts','consent_grants','customer_credentials')`)).rows;
    expect(cols).toEqual([]);
    const idx = (await db.query(`SELECT indexname FROM pg_indexes WHERE indexname IN ('business_customer_memberships_customer_business_key','loyalty_accounts_customer_business_key')`)).rows;
    expect(idx).toHaveLength(2);
    const branchLoyaltyTables = (await db.query(`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND (table_name ~ '^branch_.*(loyalty|membership|customer)' OR table_name ~ '(loyalty|membership).*_by_branch')`)).rows;
    expect(branchLoyaltyTables).toEqual([]);
  });

  it('the customer identity is the permanent customer row: a branch QR never mints a customer or a second account for the same customer', async () => {
    const before = await n('SELECT count(*)::int AS n FROM customers', []);
    await join(branchB, `qr-b2-${run}`);
    expect(await n('SELECT count(*)::int AS n FROM customers', [])).toBe(before);
    expect(await n('SELECT count(*)::int AS n FROM loyalty_accounts WHERE customer_id = $1', [customerId])).toBe(1);
  });
});
