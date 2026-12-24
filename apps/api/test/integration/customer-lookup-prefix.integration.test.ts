import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';

/** HFR-11-R02: the progressive-recognition prefix query on a real database (tenant isolation, member status, ordering, limit, index use). */
describe.skipIf(!process.env.DATABASE_URL)('HFR-11-R02 progressive phone recognition (integration, disposable database)', () => {
  const run = crypto.randomUUID().slice(0, 8);
  let admin: Client;
  let repos: ReturnType<typeof createRepositories>;
  let bizA = ''; let bizB = '';
  const base = `+9${String(Date.now()).slice(-6)}`; // a prefix no other fixture uses
  const c: Record<string, string> = {};

  const business = async (n: string) => (await admin.query('INSERT INTO businesses (name, slug) VALUES ($1,$2) RETURNING id', [`Lookup ${n} ${run}`, `lookup-${n}-${run}`])).rows[0].id as string;
  const customer = async (key: string, phone: string, status = 'active', name = `Name${key}`) => {
    c[key] = (await admin.query('INSERT INTO customers (status, phone, full_name) VALUES ($1,$2,$3) RETURNING id', [status, phone, name])).rows[0].id;
  };
  const member = (cid: string, bid: string, status = 'active') => admin.query('INSERT INTO business_customer_memberships (customer_id, business_id, status) VALUES ($1,$2,$3)', [cid, bid, status]);

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL });
    await admin.connect();
    repos = createRepositories(buildDb(admin));
    bizA = await business('a'); bizB = await business('b');
    for (let i = 0; i < 7; i++) { await customer(`m${i}`, `${base}00${i}`); await member(c[`m${i}`] as string, bizA); }
    await customer('other', `${base}010`); await member(c.other as string, bizB);          // member of another business only
    await customer('nonmember', `${base}011`);                                              // registered, member of nobody
    await customer('left', `${base}012`); await member(c.left as string, bizA, 'left'); // membership not active
    await customer('suspended', `${base}013`, 'suspended'); await member(c.suspended as string, bizA);
    await customer('far', `+8${String(Date.now()).slice(-6)}999`); await member(c.far as string, bizA); // different prefix
  });
  afterAll(async () => { await admin.end(); });

  it('returns only this business\'s active members for the prefix, ordered, capped by the limit', async () => {
    const rows = await repos.customerMemberships.listActiveByPhonePrefix(bizA, base, 5);
    expect(rows).toHaveLength(5);
    expect(rows.map((r) => r.phone)).toEqual([...rows.map((r) => r.phone)].sort());
    const all = await repos.customerMemberships.listActiveByPhonePrefix(bizA, base, 20);
    expect(all.map((r) => r.id).sort()).toEqual([0, 1, 2, 3, 4, 5, 6].map((i) => c[`m${i}`]).sort());
  });

  it('never crosses a business, and never returns non-members, inactive memberships or suspended customers', async () => {
    const a = (await repos.customerMemberships.listActiveByPhonePrefix(bizA, base, 20)).map((r) => r.id);
    for (const key of ['other', 'nonmember', 'left', 'suspended', 'far']) expect(a).not.toContain(c[key]);
    expect((await repos.customerMemberships.listActiveByPhonePrefix(bizB, base, 20)).map((r) => r.id)).toEqual([c.other]);
  });

  it('treats the prefix literally (no wildcard), and a longer prefix narrows', async () => {
    expect(await repos.customerMemberships.listActiveByPhonePrefix(bizA, `+9%`, 5)).toEqual([]);
    expect(await repos.customerMemberships.listActiveByPhonePrefix(bizA, `${base}00_`, 5)).toEqual([]);
    expect(await repos.customerMemberships.listActiveByPhonePrefix(bizA, `${base}003`, 5)).toHaveLength(1);
  });

  it('can use the text_pattern_ops prefix index (planner check with sequential scans discouraged)', async () => {
    await admin.query('SET enable_seqscan = off');
    const plan = (await admin.query(`EXPLAIN SELECT id FROM customers WHERE phone LIKE '${base}%'`)).rows.map((r) => Object.values(r)[0]).join('\n');
    await admin.query('RESET enable_seqscan');
    expect(plan).toMatch(/customers_phone_prefix_idx/);
  });
});
