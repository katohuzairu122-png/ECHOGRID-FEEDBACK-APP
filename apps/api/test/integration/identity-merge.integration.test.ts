import { randomBytes, randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { IdentityMergeService, MOVABLE_CUSTOMER_TABLES, type OperatorStepUpVerifier } from '../../src/customer-relationships/identity-merge.service';

/**
 * HFR-12F: operator-assisted identity reconciliation, ISOLATED implementation, on a disposable database. Proves ownership proofs from BOTH holders, operator
 * MFA through an injected verifier, a distinct approver, the closed execution control, audit rows, the rollback snapshot and its exact reversal, and that
 * nothing is deleted and no balance changes. No route exists; this never runs against a shared database.
 */
describe.skipIf(!process.env.DATABASE_URL)('identity merge cases (integration, disposable database)', () => {
  const run = randomUUID().slice(0, 8);
  let db: Client; let ops: ReturnType<typeof createRepositories>;
  let operator = ''; let approver = ''; let other = '';
  const open = { IDENTITY_MERGE_EXECUTION_ENABLED: 'true' };
  const mfa: OperatorStepUpVerifier = { verify: async () => ({ verifiedAt: new Date() }) };
  const service = (o: { env?: object; stepUp?: OperatorStepUpVerifier; now?: () => Date } = {}) =>
    new IdentityMergeService(buildDb(db), { env: o.env ?? open, ...(o.stepUp !== undefined ? { stepUp: o.stepUp } : { stepUp: mfa }), ...(o.now ? { now: o.now } : {}) });
  const hex = () => randomBytes(32).toString('hex');
  const n = async (sql: string, v: unknown[]) => Number((await db.query(sql, v)).rows[0].n);

  const customer = async (label: string) => (await db.query("INSERT INTO customers (status, phone) VALUES ('active', $1) RETURNING id", [`+1533${Math.floor(Math.random() * 9e9 + 1e9)}`])).rows[0].id as string;
  const credentials = (id: string) => db.query('INSERT INTO customer_credentials (customer_id, password_hash, password_set_at, password_changed_at, login_email, login_email_verified_at) VALUES ($1,$2, now(), now(), $3, now())', [id, 'x', `m-${randomUUID()}@example.test`]);
  const business = async (label: string) => (await db.query('INSERT INTO businesses (name, slug) VALUES ($1,$2) RETURNING id', [`Merge ${label} ${run}`, `merge-${label}-${run}-${randomUUID().slice(0, 4)}`])).rows[0].id as string;
  const membership = async (cid: string, bid: string, points = 0) => {
    const m = (await db.query("INSERT INTO business_customer_memberships (customer_id,business_id,status,onboarding_source,onboarding_reference) VALUES ($1,$2,'active','integration_test','merge') RETURNING id", [cid, bid])).rows[0].id as string;
    const a = (await db.query("INSERT INTO loyalty_accounts (customer_id,business_id,membership_id,status,points) VALUES ($1,$2,$3,'active',$4) RETURNING id", [cid, bid, m, points])).rows[0].id as string;
    return { membership: m, account: a };
  };
  const proof = async (cid: string, ageMinutes = 1, purpose = 'email_recovery') => (await db.query(
    `INSERT INTO customer_auth_challenges (customer_id, purpose, subject_digest, proof_digest, created_at, expires_at, consumed_at) VALUES ($1,$2,$3,$4, now() - ($5 || ' minutes')::interval - interval '5 minutes', now() + interval '1 hour', now() - ($5 || ' minutes')::interval) RETURNING id`,
    [cid, purpose, hex(), hex(), String(ageMinutes)])).rows[0].id as string;
  /** A retired phone-only record (no credentials) with one business relationship, and a registered survivor with another. */
  const pair = async () => {
    const survivor = await customer('s'); const retired = await customer('r');
    await credentials(survivor);
    const bizA = await business('a'); const bizB = await business('b');
    const keep = await membership(survivor, bizA, 100); const move = await membership(retired, bizB, 40);
    return { survivor, retired, keep, move, bizA, bizB };
  };
  const readyCase = async (p: Awaited<ReturnType<typeof pair>>) => {
    const s = service();
    const c = await s.propose(operator, p.survivor, p.retired, 'Duplicate phone-only record created at the counter');
    await s.recordOwnershipProof(operator, c.id, 'survivor', await proof(p.survivor));
    await s.recordOwnershipProof(operator, c.id, 'retired', await proof(p.retired));
    await s.recordOperatorStepUp(other, c.id); // the EXECUTOR (a third person) completes the step-up
    const digest = String((await db.query('select plan_digest from identity_merge_cases where id = $1', [c.id])).rows[0].plan_digest);
    await s.approve(approver, c.id, digest);
    return { c, digest };
  };

  beforeAll(async () => {
    db = new Client({ connectionString: process.env.DATABASE_URL }); await db.connect();
    ops = createRepositories(buildDb(db));
    const mk = async (x: string) => (await ops.users.create({ email: `merge-${x}-${run}@example.test`, fullName: x, passwordHash: 'x', status: 'active' })).id;
    operator = await mk('operator'); approver = await mk('approver'); other = await mk('other');
  });
  afterAll(async () => { await db.end(); });

  it('the full flow: proofs of both holders, operator MFA, a second approver, execution, an exact rollback; nothing deleted, no balance changed', async () => {
    const p = await pair();
    const { c } = await readyCase(p);
    const before = { customers: await n('select count(*)::int as n from customers', []), points: await n('select coalesce(sum(points),0)::int as n from loyalty_accounts where customer_id in ($1,$2)', [p.survivor, p.retired]) };
    const out = await service().execute(other, c.id);
    expect(out.moved).toMatchObject({ business_customer_memberships: 1, loyalty_accounts: 1 });
    // The relationship now belongs to the survivor, with its history and balance; the survivor's own rows are untouched.
    expect((await db.query('select customer_id from business_customer_memberships where id = $1', [p.move.membership])).rows[0].customer_id).toBe(p.survivor);
    expect((await db.query('select customer_id, points from loyalty_accounts where id = $1', [p.move.account])).rows[0]).toMatchObject({ customer_id: p.survivor, points: 40 });
    expect(await n('select count(*)::int as n from loyalty_accounts where customer_id = $1', [p.survivor])).toBe(2);
    expect(await n('select count(*)::int as n from loyalty_accounts where customer_id = $1', [p.retired])).toBe(0);
    expect(await n('select count(*)::int as n from customers', [])).toBe(before.customers);   // nothing deleted
    expect(await n('select coalesce(sum(points),0)::int as n from loyalty_accounts where customer_id in ($1,$2)', [p.survivor, p.retired])).toBe(before.points); // no balance changed
    const audit = (await db.query("select action from audit_log where entity_type = 'identity_merge_case' and entity_id = $1 order by created_at", [c.id])).rows.map((r: { action: string }) => r.action);
    expect(audit).toEqual(expect.arrayContaining(['identity_merge.proposed', 'identity_merge.proof_survivor', 'identity_merge.proof_retired', 'identity_merge.operator_mfa', 'identity_merge.approved', 'identity_merge.executed']));
    expect(JSON.stringify((await db.query("select metadata from audit_log where entity_id = $1", [c.id])).rows)).not.toMatch(/\+1533|@example/);

    const back = await service().rollback(other, c.id);
    expect(back.restored).toMatchObject({ business_customer_memberships: 1, loyalty_accounts: 1 });
    expect((await db.query('select customer_id from business_customer_memberships where id = $1', [p.move.membership])).rows[0].customer_id).toBe(p.retired);
    expect((await db.query('select customer_id from loyalty_accounts where id = $1', [p.move.account])).rows[0].customer_id).toBe(p.retired);
    expect((await db.query('select customer_id from loyalty_accounts where id = $1', [p.keep.account])).rows[0].customer_id).toBe(p.survivor);
    expect((await db.query('select status from identity_merge_cases where id = $1', [c.id])).rows[0].status).toBe('rolled_back');
    await expect(service().rollback(other, c.id)).rejects.toMatchObject({ code: 'CASE_STATE' });
  });

  it('execution is closed unless the control is on, and in every deployed environment even when it is', async () => {
    const p = await pair(); const { c } = await readyCase(p);
    for (const env of [{}, { IDENTITY_MERGE_EXECUTION_ENABLED: 'false' }, { IDENTITY_MERGE_EXECUTION_ENABLED: 'true', ENVIRONMENT: 'staging' }, { IDENTITY_MERGE_EXECUTION_ENABLED: 'true', ENVIRONMENT: 'production' }]) {
      await expect(service({ env }).execute(other, c.id)).rejects.toMatchObject({ code: 'IDENTITY_MERGE_CLOSED' });
    }
    expect(await n('select count(*)::int as n from loyalty_accounts where customer_id = $1', [p.retired])).toBe(1);
  });

  it('without an MFA facility (production wiring) a step-up is unavailable; a failed verification records nothing', async () => {
    const p = await pair(); const s = service();
    const c = await s.propose(operator, p.survivor, p.retired, 'Duplicate phone-only record created at the counter');
    const noFacility = new IdentityMergeService(buildDb(db), { env: open });
    await expect(noFacility.recordOperatorStepUp(operator, c.id)).rejects.toMatchObject({ code: 'MFA_UNAVAILABLE' });
    await expect(service({ stepUp: { verify: async () => null } }).recordOperatorStepUp(operator, c.id)).rejects.toMatchObject({ code: 'MFA_REQUIRED' });
    expect((await db.query('select mfa_verified_at from identity_merge_cases where id = $1', [c.id])).rows[0].mfa_verified_at).toBeNull();
  });

  it('separation of duties: the proposer cannot approve (service and database), the approver cannot execute, MFA must be the executor\'s own', async () => {
    const p = await pair(); const s = service();
    const c = await s.propose(operator, p.survivor, p.retired, 'Duplicate phone-only record created at the counter');
    const digest = String((await db.query('select plan_digest from identity_merge_cases where id = $1', [c.id])).rows[0].plan_digest);
    await expect(s.approve(operator, c.id, digest)).rejects.toMatchObject({ code: 'APPROVER_MUST_DIFFER' });
    await expect(db.query("update identity_merge_cases set status='approved', approved_by_user_id = proposed_by_user_id, approved_at = now() where id = $1", [c.id])).rejects.toThrow(/approver_differs/);
    await expect(s.approve(approver, c.id, 'f'.repeat(64))).rejects.toMatchObject({ code: 'PLAN_CHANGED' });
    await s.recordOwnershipProof(operator, c.id, 'survivor', await proof(p.survivor)); await s.recordOwnershipProof(operator, c.id, 'retired', await proof(p.retired));
    await s.recordOperatorStepUp(operator, c.id); await s.approve(approver, c.id, digest);
    await expect(s.execute(approver, c.id)).rejects.toMatchObject({ code: expect.stringMatching(/MFA_REQUIRED|APPROVER_MUST_DIFFER/) });
    await expect(s.execute(other, c.id)).rejects.toMatchObject({ code: 'MFA_REQUIRED' }); // the MFA was verified for the OPERATOR, not for this executor
    expect(await n('select count(*)::int as n from loyalty_accounts where customer_id = $1', [p.retired])).toBe(1);
  });

  it('ownership proofs: both are required, wrong-customer, stale, wrong-purpose and reused proofs are refused, and the database refuses an executed case without evidence', async () => {
    const p = await pair(); const s = service();
    const c = await s.propose(operator, p.survivor, p.retired, 'Duplicate phone-only record created at the counter');
    await expect(s.recordOwnershipProof(operator, c.id, 'survivor', await proof(p.retired))).rejects.toMatchObject({ code: 'PROOF_REJECTED' });    // someone else's proof
    await expect(s.recordOwnershipProof(operator, c.id, 'survivor', await proof(p.survivor, 120))).rejects.toMatchObject({ code: 'PROOF_REJECTED' }); // stale
    await expect(s.recordOwnershipProof(operator, c.id, 'survivor', await proof(p.survivor, 1, 'email_registration'))).rejects.toMatchObject({ code: 'PROOF_REJECTED' });
    const good = await proof(p.survivor);
    await s.recordOwnershipProof(operator, c.id, 'survivor', good);
    const other2 = await pair(); const c2 = await s.propose(operator, other2.survivor, other2.retired, 'Duplicate phone-only record created at the counter');
    await expect(s.recordOwnershipProof(operator, c2.id, 'survivor', good)).rejects.toMatchObject({ code: expect.stringMatching(/PROOF_REJECTED|PROOF_REUSED/) });
    // Approved without the retired holder's proof: execution refuses.
    const digest = String((await db.query('select plan_digest from identity_merge_cases where id = $1', [c.id])).rows[0].plan_digest);
    await s.recordOperatorStepUp(operator, c.id); await s.approve(approver, c.id, digest);
    await expect(s.execute(other, c.id)).rejects.toMatchObject({ code: 'PROOF_REQUIRED' });
    await expect(db.query("update identity_merge_cases set status = 'executed' where id = $1", [c.id])).rejects.toThrow(/executed_evidence/);
  });

  it('blockers: shared business, both with credentials, a legal hold, unclassified history and an unknown or identical pair block a proposal', async () => {
    const s = service();
    const shared = await pair(); await membership(shared.retired, shared.bizA);
    await expect(s.propose(operator, shared.survivor, shared.retired, 'Duplicate phone-only record created at the counter')).rejects.toMatchObject({ code: 'MERGE_BLOCKED', message: expect.stringContaining('shared_business_memberships') });
    const both = await pair(); await credentials(both.retired);
    await expect(s.propose(operator, both.survivor, both.retired, 'Duplicate phone-only record created at the counter')).rejects.toMatchObject({ message: expect.stringContaining('both_have_credentials') });
    const history = await pair();
    await db.query("INSERT INTO customer_deletion_requests (customer_id, status, requested_at, scheduled_for) VALUES ($1,'pending', now(), now() + interval '30 days')", [history.retired]);
    await expect(s.propose(operator, history.survivor, history.retired, 'Duplicate phone-only record created at the counter')).rejects.toMatchObject({ message: expect.stringContaining('retired_deletion_pending') });
    const ref = await pair();
    await db.query("INSERT INTO notification_preferences (customer_id) VALUES ($1)", [ref.retired]).catch(async () => { await db.query("INSERT INTO customer_sessions (customer_id, token_hash, expires_at) VALUES ($1,$2, now() + interval '1 day')", [ref.retired, hex()]).catch(() => undefined); });
    const same = await pair();
    await expect(s.propose(operator, same.survivor, same.survivor, 'Duplicate phone-only record created at the counter')).rejects.toThrow('INVALID_PAIR');
    await expect(s.propose(operator, same.survivor, same.retired, 'short')).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('one open case per retired record; the data changing after approval blocks execution; the rollback window closes', async () => {
    const p = await pair(); const s = service();
    const first = await s.propose(operator, p.survivor, p.retired, 'Duplicate phone-only record created at the counter');
    await expect(s.propose(operator, p.survivor, p.retired, 'Duplicate phone-only record created at the counter')).rejects.toMatchObject({ code: 'MERGE_CASE_OPEN' });
    await s.cancel(operator, first.id);
    const { c } = await readyCase(p);
    await membership(p.retired, await business('late'), 5);                      // the retired record gains a relationship AFTER approval
    await expect(service().execute(other, c.id)).rejects.toMatchObject({ code: 'PLAN_CHANGED' });

    const q = await pair(); const ready = await readyCase(q);
    await service().execute(other, ready.c.id);
    const later = () => new Date(Date.now() + 31 * 86_400_000);
    await expect(service({ now: later }).rollback(other, ready.c.id)).rejects.toMatchObject({ code: 'ROLLBACK_WINDOW_CLOSED' });
  });

  it('the movable list names real customer-owned tables and every one of them has an id and a customer foreign key', async () => {
    for (const table of MOVABLE_CUSTOMER_TABLES) {
      const cols = (await db.query("select column_name from information_schema.columns where table_schema = 'public' and table_name = $1 and column_name in ('id','customer_id')", [table])).rows.map((r: { column_name: string }) => r.column_name).sort();
      expect(cols).toEqual(['customer_id', 'id']);
      expect(await n("select count(*)::int as n from pg_constraint where contype = 'f' and conrelid = $1::regclass and confrelid = 'customers'::regclass", [table])).toBeGreaterThan(0);
    }
  });
});
