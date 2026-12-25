import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildDb } from '../../src/db/client';
import { CommunityPointLiabilityService } from '../../src/community/community-point-liability.service';

/** HFR-12G: the liability reconciliation is aggregate-only, read-only, and reports a drift break without correcting it. Disposable database only. */
describe.skipIf(!process.env.DATABASE_URL)('Community Point liability reconciliation (integration)', () => {
  let db: Client;
  const run = randomUUID().slice(0, 8);
  const customers: string[] = [];
  const snapshot = async () => (await db.query(`select (select count(*) from community_point_accounts)::int a, (select coalesce(sum(points_balance),0) from community_point_accounts)::bigint b,
    (select count(*) from community_point_transactions)::int t, (select coalesce(sum(points),0) from community_point_transactions)::bigint p, (select count(*) from community_point_award_decisions)::int d`)).rows[0];

  beforeAll(async () => {
    db = new Client({ connectionString: process.env.DATABASE_URL }); await db.connect();
    for (let i = 0; i < 3; i += 1) customers.push((await db.query("INSERT INTO customers (status, phone) VALUES ('active', $1) RETURNING id", [`+1588${run.replace(/\D/g, '1').slice(0, 4)}${i}${Math.floor(Math.random() * 900 + 100)}`])).rows[0].id);
  });
  afterAll(async () => { await db.end(); });

  it('reports balances, ledger and drift as aggregates, never identifiers, and changes nothing', async () => {
    const before = await new CommunityPointLiabilityService(buildDb(db)).report();
    const [a, b, c] = customers as [string, string, string];
    const acct = async (cid: string, balance: number) => (await db.query("INSERT INTO community_point_accounts (customer_id, status, points_balance) VALUES ($1,'active',$2) RETURNING id", [cid, balance])).rows[0].id as string;
    const [accA, accB] = [await acct(a, 40), await acct(b, 25)];
    await acct(c, 0);
    await db.query("INSERT INTO community_point_transactions (account_id, customer_id, type, points, source_type, source_ref, idempotency_key) VALUES ($1,$2,'earn',40,'survey_completion',$3,$4)", [accA, a, `s-${run}-a`, `k-${run}-a`]);
    // accB's ledger says 20 but its recorded balance says 25: a reconciliation break that must be REPORTED, not corrected.
    await db.query("INSERT INTO community_point_transactions (account_id, customer_id, type, points, source_type, source_ref, idempotency_key) VALUES ($1,$2,'earn',20,'survey_completion',$3,$4)", [accB, b, `s-${run}-b`, `k-${run}-b`]);

    const frozen = await snapshot();
    const after = await new CommunityPointLiabilityService(buildDb(db)).report();
    expect(await snapshot()).toEqual(frozen);

    expect(after.issuanceOpen).toBe(false);
    expect(after.accounts.total).toBe(before.accounts.total + 3);
    expect(after.accounts.withPositiveBalance).toBe(before.accounts.withPositiveBalance + 2);
    expect(after.balances.outstandingPositivePoints).toBe(before.balances.outstandingPositivePoints + 65);
    expect(after.ledger.byType.earn?.points).toBe((before.ledger.byType.earn?.points ?? 0) + 60);
    expect(after.drift.accounts).toBe(before.drift.accounts + 1);
    expect(after.drift.absolutePoints).toBe(before.drift.absolutePoints + 5);
    expect(after.classification).toBe('recorded_balances_outstanding');
    const text = JSON.stringify(after);
    for (const id of customers) expect(text).not.toContain(id);
    expect(text).not.toMatch(/\+1588|@/);
    // The balance of the drifting account is untouched.
    expect(Number((await db.query('select points_balance from community_point_accounts where id = $1', [accB])).rows[0].points_balance)).toBe(25);
  });
});
