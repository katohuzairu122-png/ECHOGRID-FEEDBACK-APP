import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import type { Bindings } from '../../src/config/env';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { errorHandler } from '../../src/lib/error-handler';
import { auditTrail } from '../../src/middleware/audit';
import { platformCustomerRoutes } from '../../src/platform/customer-directory.routes';
import { signAccessToken } from '../../src/auth/jwt';

/** PCC-18 (migration 0175): the customer moderation history is append-only and hash-chained; tampering is provable. Real routes, real PostgreSQL. */
const databaseUrl = process.env.DATABASE_URL;
const SECRET = 'pcc-18-secret';
const app = new Hono<{ Bindings: Bindings }>();
app.use('*', auditTrail);
app.route('/api/v1/platform/customers', platformCustomerRoutes);
app.onError(errorHandler);

async function call(path: string, token: string | null, init: { method?: string; body?: unknown } = {}) {
  const pending: Promise<unknown>[] = [];
  const env = { HYPERDRIVE: { connectionString: databaseUrl }, JWT_ACCESS_SECRET: SECRET, API_RATE_LIMITER: { limit: async () => ({ success: true }) } } as unknown as Bindings;
  const headers: Record<string, string> = { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init.body ? { 'Content-Type': 'application/json' } : {}) };
  const res = await app.request(`/api/v1/platform/customers${path}`, { method: init.method ?? 'GET', headers, ...(init.body ? { body: JSON.stringify(init.body) } : {}) }, env, { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext);
  await Promise.all(pending);
  const text = await res.text();
  return { status: res.status, text, json: (text ? JSON.parse(text) : {}) as { data?: Record<string, unknown> } };
}

describe.skipIf(!databaseUrl)('PCC-18 tamper-evident customer history (real HTTP, real PostgreSQL)', () => {
  let client: Client; const run = randomUUID().slice(0, 8);
  let admin = ''; let support = ''; let billing = '';
  const newCustomer = async () => { const id = randomUUID(); await client.query(`insert into customers(id,status) values ($1,'active')`, [id]); return id; };
  const sanction = (id: string, body: Record<string, unknown>) => call(`/${id}/sanctions`, admin, { method: 'POST', body });
  const integrity = (id: string, token = admin) => call(`/${id}/history-integrity`, token);
  const tamper = async (fn: () => Promise<void>) => {
    await client.query('alter table customer_sanctions disable trigger customer_sanctions_immutability_guard_trg');
    try { await fn(); } finally { await client.query('alter table customer_sanctions enable always trigger customer_sanctions_immutability_guard_trg'); }
  };
  const future = () => new Date(Date.now() + 5 * 86_400_000).toISOString();

  beforeAll(async () => {
    client = new Client({ connectionString: databaseUrl }); await client.connect();
    const repos = createRepositories(buildDb(client));
    const mk = async (role: string) => { const u = await repos.users.create({ email: `pcc18-${role}-${run}@example.test`, fullName: role, passwordHash: 'x', status: 'active' }); await client.query('update users set platform_role = $1 where id = $2', [role, u.id]); return signAccessToken(u.id, SECRET); };
    admin = await mk('admin'); support = await mk('support'); billing = await mk('billing');
  });
  afterAll(async () => { await client?.end(); });

  it('role scoping: support and admin may verify; billing, anonymous, malformed and unknown ids are refused', async () => {
    const id = await newCustomer();
    expect((await integrity(id, admin)).status).toBe(200);
    expect((await integrity(id, support)).status).toBe(200);
    expect((await integrity(id, billing)).status).toBe(403);
    expect((await call(`/${id}/history-integrity`, null)).status).toBe(401);
    expect((await integrity('not-a-uuid')).status).toBe(404);
    expect((await integrity(randomUUID())).status).toBe(404);
  });

  it('applied sanctions form a valid chain, are audited with their hash, and the verifier never returns entry content', async () => {
    const id = await newCustomer();
    expect((await sanction(id, { action: 'warning', reason: 'SECRET-REASON-ONE' })).status).toBe(200);
    expect((await sanction(id, { action: 'limit', reason: 'SECRET-REASON-TWO', suspendedUntil: future() })).status).toBe(200);
    expect((await sanction(id, { action: 'lift', reason: 'SECRET-REASON-THREE' })).status).toBe(200);
    const r = await integrity(id);
    expect(r.json.data).toEqual({ valid: true, entries: 3, firstBrokenSequence: null, auditedEntries: 3, tailTruncationSuspected: false });
    expect(r.text).not.toMatch(/SECRET-REASON|[0-9a-f]{64}/);
    const rows = (await client.query('select chain_seq, prev_hash, entry_hash from customer_sanctions where customer_id=$1 order by chain_seq', [id])).rows;
    expect(rows.map((x) => Number(x.chain_seq))).toEqual([1, 2, 3]);
    expect(rows[0].prev_hash).toBeNull(); expect(rows[1].prev_hash).toBe(rows[0].entry_hash); expect(rows[2].prev_hash).toBe(rows[1].entry_hash);
    const audit = (await client.query(`select metadata from audit_log where action='customer.sanction_applied_by_platform' and entity_id=$1 order by created_at`, [id])).rows;
    expect(audit.map((a) => a.metadata.entryHash)).toEqual(rows.map((x) => x.entry_hash));
    expect((await client.query(`select count(*)::int n from audit_log where action='platform.customer_history_verified' and entity_id=$1`, [id])).rows[0].n).toBe(1);
  });

  it('the database refuses UPDATE, DELETE, TRUNCATE and direct actor nulling; a deleted staff user only nulls the actor and the chain stays valid', async () => {
    const id = await newCustomer();
    expect((await sanction(id, { action: 'warning', reason: 'guarded entry' })).status).toBe(200);
    await expect(client.query(`update customer_sanctions set reason='x' where customer_id=$1`, [id])).rejects.toThrow(/CUSTOMER_SANCTIONS_IMMUTABLE/);
    await expect(client.query(`delete from customer_sanctions where customer_id=$1`, [id])).rejects.toThrow(/CUSTOMER_SANCTIONS_IMMUTABLE/);
    await expect(client.query(`update customer_sanctions set actor_user_id=null where customer_id=$1`, [id])).rejects.toThrow(/CUSTOMER_SANCTIONS_IMMUTABLE/);
    await expect(client.query('truncate customer_sanctions')).rejects.toThrow(/CUSTOMER_SANCTIONS_TRUNCATE_DENIED|cannot truncate a table referenced in a foreign key constraint/);
    const actor = randomUUID();
    await client.query(`insert into users(id,email,full_name,password_hash,status) values ($1,$2,'Temp','x','active')`, [actor, `pcc18-temp-${run}@example.test`]);
    await client.query(`insert into customer_sanctions(customer_id,action,reason,actor_user_id) values ($1,'warning','by temp user',$2)`, [id, actor]);
    await client.query('delete from users where id=$1', [actor]);
    expect((await client.query(`select actor_user_id from customer_sanctions where customer_id=$1 and reason='by temp user'`, [id])).rows[0].actor_user_id).toBeNull();
    expect((await integrity(id)).json.data).toMatchObject({ valid: true, entries: 2 });
  });

  it('proves tampering: an edited entry, a removed middle entry and a removed newest entry are each reported', async () => {
    const edited = await newCustomer();
    for (const r of ['first warning', 'second warning', 'third warning']) expect((await sanction(edited, { action: 'warning', reason: r })).status).toBe(200);
    await tamper(async () => { await client.query(`update customer_sanctions set reason='rewritten' where customer_id=$1 and chain_seq=2`, [edited]); });
    expect((await integrity(edited)).json.data).toMatchObject({ valid: false, firstBrokenSequence: 2 });

    const gap = await newCustomer();
    for (const r of ['first warning', 'second warning', 'third warning']) expect((await sanction(gap, { action: 'warning', reason: r })).status).toBe(200);
    await tamper(async () => { await client.query(`delete from customer_sanctions where customer_id=$1 and chain_seq=2`, [gap]); });
    expect((await integrity(gap)).json.data).toMatchObject({ valid: false, firstBrokenSequence: 3 });

    const tail = await newCustomer();
    for (const r of ['first warning', 'second warning']) expect((await sanction(tail, { action: 'warning', reason: r })).status).toBe(200);
    await tamper(async () => { await client.query(`delete from customer_sanctions where customer_id=$1 and chain_seq=2`, [tail]); });
    expect((await integrity(tail)).json.data).toEqual({ valid: true, entries: 1, firstBrokenSequence: null, auditedEntries: 2, tailTruncationSuspected: true });
  });

  it('concurrent appends for one customer serialise into a gap-free valid chain', async () => {
    const id = await newCustomer();
    const clients = await Promise.all([0, 1, 2, 3].map(async () => { const c = new Client({ connectionString: databaseUrl }); await c.connect(); return c; }));
    try {
      await Promise.all(clients.map(async (c, i) => { await c.query('begin'); await c.query(`insert into customer_sanctions(customer_id,action,reason) values ($1,'warning',$2)`, [id, `parallel ${i}`]); await c.query('commit'); }));
    } finally { await Promise.all(clients.map((c) => c.end())); }
    const rows = (await client.query('select chain_seq from customer_sanctions where customer_id=$1 order by chain_seq', [id])).rows;
    expect(rows.map((x) => Number(x.chain_seq))).toEqual([1, 2, 3, 4]);
    expect((await client.query('select * from customer_sanctions_chain_status($1)', [id])).rows[0]).toMatchObject({ valid: true });
  });
});
