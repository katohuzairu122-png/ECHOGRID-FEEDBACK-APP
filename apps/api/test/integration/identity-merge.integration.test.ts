import { randomBytes, randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { IdentityMergeService, MFA_MAX_AGE_MINUTES, MOVABLE_CUSTOMER_TABLES, PROOF_MAX_AGE_MINUTES, type OperatorAuthorizer, type OperatorStepUpVerifier } from '../../src/customer-relationships/identity-merge.service';

/**
 * HFR-12F: operator-assisted identity reconciliation, ISOLATED implementation, on a disposable database. Proves ownership proofs from BOTH holders, operator
 * MFA through an injected verifier, a distinct approver, the closed execution control, audit rows, the rollback snapshot and its exact reversal, and that
 * nothing is deleted and no balance changes. No route exists; this never runs against a shared database.
 */
describe.skipIf(!process.env.DATABASE_URL)('identity merge cases (integration, disposable database)', () => {
  const run = randomUUID().slice(0, 8);
  let db: Client; let ops: ReturnType<typeof createRepositories>;
  const extra: Client[] = [];
  let operator = ''; let approver = ''; let other = '';
  const open = { IDENTITY_MERGE_EXECUTION_ENABLED: 'true' };
  const mfaAt = (d: Date): OperatorStepUpVerifier => ({ verify: async () => ({ verifiedAt: d }) });
  const allow: OperatorAuthorizer = { can: async () => true };
  const newClient = async () => { const c = new Client({ connectionString: process.env.DATABASE_URL }); await c.connect(); extra.push(c); return c; };
  const service = (o: { env?: object; stepUp?: OperatorStepUpVerifier | null; authorizer?: OperatorAuthorizer | null; now?: () => Date; client?: Client } = {}) => {
    const now = o.now ?? (() => new Date());
    return new IdentityMergeService(buildDb(o.client ?? db), {
      env: o.env ?? open, now,
      ...(o.stepUp === null ? {} : { stepUp: o.stepUp ?? { verify: async () => ({ verifiedAt: now() }) } }),
      ...(o.authorizer === null ? {} : { authorizer: o.authorizer ?? allow }),
    });
  };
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
  const proofAt = async (cid: string, consumedAt: Date, purpose = 'email_recovery') => (await db.query(
    `INSERT INTO customer_auth_challenges (customer_id, purpose, subject_digest, proof_digest, created_at, expires_at, consumed_at) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [cid, purpose, hex(), hex(), new Date(consumedAt.getTime() - 5 * 60_000), new Date(consumedAt.getTime() + 3_600_000), consumedAt])).rows[0].id as string;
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
  afterAll(async () => { await Promise.all(extra.map((c) => c.end())); await db.end(); });

  const owner = (id: string) => String(id);
  const snapshotOf = async (id: string) => (await db.query('select * from identity_merge_cases where id = $1', [id])).rows[0];
  const customerOf = async (table: string, id: string) => (await db.query(`select customer_id from ${table} where id = $1`, [id])).rows[0].customer_id as string;

  it('the full flow: proofs of both holders, operator MFA, a second approver, a third executor, execution, then an exact governed rollback; nothing deleted, no balance changed', async () => {
    const p = await pair();
    const { c } = await readyCase(p);
    const before = { customers: await n('select count(*)::int as n from customers', []), points: await n('select coalesce(sum(points),0)::int as n from loyalty_accounts where customer_id in ($1,$2)', [p.survivor, p.retired]) };
    const out = await service().execute(other, c.id);
    expect(out.moved).toMatchObject({ business_customer_memberships: 1, loyalty_accounts: 1 });
    expect(await customerOf('business_customer_memberships', p.move.membership)).toBe(p.survivor);
    expect((await db.query('select customer_id, points from loyalty_accounts where id = $1', [p.move.account])).rows[0]).toMatchObject({ customer_id: p.survivor, points: 40 });
    expect(await n('select count(*)::int as n from loyalty_accounts where customer_id = $1', [p.survivor])).toBe(2);
    expect(await n('select count(*)::int as n from customers', [])).toBe(before.customers);
    expect(await n('select coalesce(sum(points),0)::int as n from loyalty_accounts where customer_id in ($1,$2)', [p.survivor, p.retired])).toBe(before.points);
    const row = await snapshotOf(c.id);
    expect([row.proposed_by_user_id, row.approved_by_user_id, row.executed_by_user_id].map(owner)).toEqual([operator, approver, other]);
    const audit = (await db.query("select action from audit_log where entity_type = 'identity_merge_case' and entity_id = $1 order by created_at", [c.id])).rows.map((r: { action: string }) => r.action);
    expect(audit).toEqual(expect.arrayContaining(['identity_merge.proposed', 'identity_merge.proof_survivor', 'identity_merge.proof_retired', 'identity_merge.operator_mfa', 'identity_merge.approved', 'identity_merge.executed']));

    const back = await service().rollback(operator, c.id, 'Wrong customer matched at the counter; restoring the original records');
    expect(back.restored).toMatchObject({ business_customer_memberships: 1, loyalty_accounts: 1 });
    expect(await customerOf('business_customer_memberships', p.move.membership)).toBe(p.retired);
    expect(await customerOf('loyalty_accounts', p.move.account)).toBe(p.retired);
    expect(await customerOf('loyalty_accounts', p.keep.account)).toBe(p.survivor);
    expect((await db.query('select points from loyalty_accounts where id = $1', [p.move.account])).rows[0].points).toBe(40);
    expect(await n('select count(*)::int as n from customers', [])).toBe(before.customers);
    const done = await snapshotOf(c.id);
    expect(done).toMatchObject({ status: 'rolled_back', rolled_back_by_user_id: operator, rollback_mfa_verified_by_user_id: operator });
    const all = JSON.stringify((await db.query('select metadata from audit_log where entity_id = $1', [c.id])).rows);
    expect(all).not.toMatch(/\+1533|@example|Wrong customer/); // no phone, email or justification text in the audit trail
    expect(all).toMatch(/justificationDigest/);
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
    await expect(service({ stepUp: null }).recordOperatorStepUp(other, c.id)).rejects.toMatchObject({ code: 'MFA_UNAVAILABLE' });
    await expect(service({ stepUp: { verify: async () => null } }).recordOperatorStepUp(other, c.id)).rejects.toMatchObject({ code: 'MFA_REQUIRED' });
    expect((await snapshotOf(c.id)).mfa_verified_at).toBeNull();
  });

  describe('R01A separation of duties: every prohibited combination', () => {
    it('proposer cannot approve, cannot be the executing operator, and the approver cannot be the executing operator (service level)', async () => {
      const p = await pair(); const s = service();
      const c = await s.propose(operator, p.survivor, p.retired, 'Duplicate phone-only record created at the counter');
      const digest = String((await snapshotOf(c.id)).plan_digest);
      await expect(s.approve(operator, c.id, digest)).rejects.toMatchObject({ code: 'APPROVER_MUST_DIFFER' });                  // proposer = approver
      await expect(s.recordOperatorStepUp(operator, c.id)).rejects.toMatchObject({ code: 'SEPARATION_OF_DUTIES' });               // proposer = executor
      await s.recordOperatorStepUp(approver, c.id);                                                                                // the approver completes the step-up first ...
      await expect(s.approve(approver, c.id, digest)).rejects.toMatchObject({ code: 'SEPARATION_OF_DUTIES' });                    // ... so they can no longer approve (approver = executor)
      await s.recordOperatorStepUp(other, c.id); await s.approve(approver, c.id, digest);                                         // a third person takes over as executor
      await expect(s.recordOperatorStepUp(approver, c.id)).rejects.toMatchObject({ code: 'SEPARATION_OF_DUTIES' });               // approved: approver cannot step up either
      expect((await snapshotOf(c.id)).mfa_verified_by_user_id).toBe(other);
    });

    it('execution itself refuses the proposer and the approver even when their MFA was recorded by tampering outside the service', async () => {
      for (const [who, label] of [[operator, 'proposer'], [approver, 'approver']] as const) {
        const p = await pair(); const { c } = await readyCase(p);
        await db.query('update identity_merge_cases set mfa_verified_by_user_id = $2, mfa_verified_at = now() where id = $1', [c.id, who]);
        await expect(service().execute(who, c.id), label).rejects.toMatchObject({ code: 'EXECUTOR_MUST_DIFFER' });
        expect(await n('select count(*)::int as n from loyalty_accounts where customer_id = $1', [p.retired])).toBe(1);
      }
    });

    it('the database refuses what the service already refuses: approver = proposer, executor = proposer, executor = approver, an executor without their own MFA', async () => {
      const p = await pair(); const { c } = await readyCase(p);
      await expect(db.query('update identity_merge_cases set approved_by_user_id = proposed_by_user_id where id = $1', [c.id])).rejects.toThrow(/approver_differs/);
      await expect(db.query('update identity_merge_cases set executed_by_user_id = proposed_by_user_id where id = $1', [c.id])).rejects.toThrow(/executor_distinct/);
      await expect(db.query('update identity_merge_cases set executed_by_user_id = approved_by_user_id where id = $1', [c.id])).rejects.toThrow(/executor_distinct/);
      // An 'executed' row whose executor is not the MFA-verified operator is impossible, even with every other piece of evidence present.
      await expect(db.query(`update identity_merge_cases set status = 'executed', executed_by_user_id = $2, executed_at = now(), rollback_snapshot = '{}'::jsonb, rollback_expires_at = now() + interval '1 day'
        where id = $1`, [c.id, approver === (await snapshotOf(c.id)).approved_by_user_id ? operator : approver])).rejects.toThrow(/identity_merge_cases_/);
      expect((await snapshotOf(c.id)).status).toBe('approved');
    });
  });

  describe('R01B proof and MFA freshness inside the execution transaction', () => {
    const T = new Date('2031-03-01T12:00:00.000Z');
    const min = (m: number, ms = 0) => new Date(T.getTime() + m * 60_000 + ms);
    /** A case approved with proofs consumed at `proofAt` and operator MFA verified at `mfaAtTime`; executed (or refused) at T. */
    const prepared = async (proofAtTime: Date, mfaTime: Date) => {
      const p = await pair(); const s = service({ now: () => new Date(Math.max(proofAtTime.getTime(), mfaTime.getTime()) + 1) });
      const c = await s.propose(operator, p.survivor, p.retired, 'Duplicate phone-only record created at the counter');
      const rec = service({ now: () => new Date(proofAtTime.getTime() + 1_000) });
      await rec.recordOwnershipProof(operator, c.id, 'survivor', await proofAt(p.survivor, proofAtTime));
      await rec.recordOwnershipProof(operator, c.id, 'retired', await proofAt(p.retired, proofAtTime));
      await service({ now: () => mfaTime, stepUp: mfaAt(mfaTime) }).recordOperatorStepUp(other, c.id);
      await s.approve(approver, c.id, String((await snapshotOf(c.id)).plan_digest));
      return { p, c };
    };
    const exec = (id: string, at: Date, client?: Client) => service({ now: () => at, ...(client ? { client } : {}) }).execute(other, id);

    it(`MFA exactly ${MFA_MAX_AGE_MINUTES} minutes old is accepted; one millisecond older is expired; a verification from the future is refused`, async () => {
      const ok = await prepared(min(-1), min(-MFA_MAX_AGE_MINUTES));
      await expect(exec(ok.c.id, T)).resolves.toMatchObject({ moved: expect.anything() });
      const stale = await prepared(min(-1), min(-MFA_MAX_AGE_MINUTES, -1));
      await expect(exec(stale.c.id, T)).rejects.toMatchObject({ code: 'MFA_EXPIRED' });
      const future = await prepared(min(-1), min(0, 1));
      await expect(exec(future.c.id, T)).rejects.toMatchObject({ code: 'MFA_EXPIRED' });
      expect(await n('select count(*)::int as n from loyalty_accounts where customer_id = $1', [stale.p.retired])).toBe(1);
      expect((await snapshotOf(stale.c.id)).status).toBe('approved');
    });

    it(`an ownership proof exactly ${PROOF_MAX_AGE_MINUTES} minutes old is accepted; one millisecond older is expired, for either holder`, async () => {
      const ok = await prepared(min(-PROOF_MAX_AGE_MINUTES), min(-1));
      await expect(exec(ok.c.id, T)).resolves.toMatchObject({ moved: expect.anything() });
      const stale = await prepared(min(-PROOF_MAX_AGE_MINUTES, -1), min(-1));
      await expect(exec(stale.c.id, T)).rejects.toMatchObject({ code: 'PROOF_EXPIRED' });
      // One fresh and one stale proof is still expired: re-prove only the survivor.
      const mixed = await prepared(min(-PROOF_MAX_AGE_MINUTES, -1), min(-1));
      await service({ now: () => min(-1) }).recordOwnershipProof(operator, mixed.c.id, 'survivor', await proofAt(mixed.p.survivor, min(-2)));
      await expect(exec(mixed.c.id, T)).rejects.toMatchObject({ code: 'PROOF_EXPIRED' });
      expect(await n('select count(*)::int as n from loyalty_accounts where customer_id = $1', [stale.p.retired])).toBe(1);
    });

    it('a proof that was swapped for another customer\'s or another purpose after recording is refused at execution', async () => {
      const { p, c } = await prepared(min(-2), min(-1));
      const foreign = await proofAt(p.survivor, min(-2));                       // belongs to the SURVIVOR, not the retired holder
      await db.query('update identity_merge_cases set retired_proof_challenge_id = $2 where id = $1', [c.id, foreign]);
      await expect(exec(c.id, T)).rejects.toMatchObject({ code: 'PROOF_EXPIRED' });
      const wrongPurpose = await proofAt(p.retired, min(-2), 'email_registration');
      await db.query('update identity_merge_cases set retired_proof_challenge_id = $2 where id = $1', [c.id, wrongPurpose]);
      await expect(exec(c.id, T)).rejects.toMatchObject({ code: 'PROOF_EXPIRED' });
    });

    it('expired evidence must be renewed (new proofs and a new step-up), after which the same approved case executes', async () => {
      const { p, c } = await prepared(min(-40), min(-40));
      await expect(exec(c.id, T)).rejects.toMatchObject({ code: 'MFA_EXPIRED' });
      const renew = service({ now: () => min(-1) });
      await renew.recordOwnershipProof(operator, c.id, 'survivor', await proofAt(p.survivor, min(-2)));
      await renew.recordOwnershipProof(operator, c.id, 'retired', await proofAt(p.retired, min(-2)));
      await expect(exec(c.id, T)).rejects.toMatchObject({ code: 'MFA_EXPIRED' });          // proofs renewed, MFA still old
      await service({ now: () => min(-1), stepUp: mfaAt(min(-1)) }).recordOperatorStepUp(other, c.id);
      await expect(exec(c.id, T)).resolves.toMatchObject({ moved: expect.anything() });
    });

    it('two executions of one approved case at the same instant: exactly one runs, the other is refused, rows move once', async () => {
      const { p, c } = await prepared(min(-1), min(-1));
      const [c1, c2] = [await newClient(), await newClient()];
      const results = await Promise.allSettled([exec(c.id, T, c1), exec(c.id, T, c2)]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const lost = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
      expect(lost.reason).toMatchObject({ code: 'CASE_STATE' });
      expect(await n('select count(*)::int as n from loyalty_accounts where customer_id = $1', [p.survivor])).toBe(2);
      expect(await n("select count(*)::int as n from audit_log where entity_id = $1 and action = 'identity_merge.executed'", [c.id])).toBe(1);
    });
  });

  describe('R01C governed emergency rollback (available while new execution is closed)', () => {
    const executed = async () => { const p = await pair(); const { c } = await readyCase(p); await service().execute(other, c.id); return { p, c }; };
    const JUSTIFICATION = 'Operator matched the wrong customer; restoring the original records';
    const closed = { ENVIRONMENT: 'production', IDENTITY_MERGE_EXECUTION_ENABLED: 'true' };

    it('rolls back while execution is refused in production, with permission, fresh MFA and a recorded justification', async () => {
      const { p, c } = await executed();
      await expect(service({ env: closed }).execute(other, c.id)).rejects.toMatchObject({ code: 'IDENTITY_MERGE_CLOSED' });   // new execution is closed ...
      await expect(service({ env: closed }).rollback(operator, c.id, JUSTIFICATION)).resolves.toMatchObject({ restored: { loyalty_accounts: 1 } }); // ... rollback is not
      const row = await snapshotOf(c.id);
      expect(row).toMatchObject({ status: 'rolled_back', rollback_justification: JUSTIFICATION });
      expect(await customerOf('loyalty_accounts', p.move.account)).toBe(p.retired);
      expect(await n('select count(*)::int as n from customers where id in ($1,$2)', [p.survivor, p.retired])).toBe(2);
    });

    it('is refused without permission, without a facility, with failed or stale MFA, or without a justification; nothing changes', async () => {
      const { p, c } = await executed();
      const stale = new Date(Date.now() - (MFA_MAX_AGE_MINUTES * 60_000 + 1_000));
      const cases: Array<[string, Promise<unknown>, string]> = [
        ['no authorizer', service({ authorizer: null }).rollback(operator, c.id, JUSTIFICATION), 'PERMISSION_DENIED'],
        ['not permitted', service({ authorizer: { can: async () => false } }).rollback(operator, c.id, JUSTIFICATION), 'PERMISSION_DENIED'],
        ['no MFA facility', service({ stepUp: null }).rollback(operator, c.id, JUSTIFICATION), 'MFA_UNAVAILABLE'],
        ['MFA failed', service({ stepUp: { verify: async () => null } }).rollback(operator, c.id, JUSTIFICATION), 'MFA_REQUIRED'],
        ['MFA stale', service({ stepUp: mfaAt(stale) }).rollback(operator, c.id, JUSTIFICATION), 'MFA_EXPIRED'],
        ['no justification', service().rollback(operator, c.id, ''), 'VALIDATION_ERROR'],
        ['short justification', service().rollback(operator, c.id, 'oops'), 'VALIDATION_ERROR'],
        ['unknown case', service().rollback(operator, randomUUID(), JUSTIFICATION), 'NOT_FOUND'],
      ];
      for (const [label, attempt, code] of cases) await expect(attempt, label).rejects.toMatchObject({ code });
      expect(await customerOf('loyalty_accounts', p.move.account)).toBe(p.survivor);
      expect((await snapshotOf(c.id)).status).toBe('executed');
    });

    it('a duplicate rollback (sequential or concurrent) is refused; only an executed case inside its window can be rolled back', async () => {
      const { c } = await executed();
      const [c1, c2] = [await newClient(), await newClient()];
      const results = await Promise.allSettled([service({ client: c1 }).rollback(operator, c.id, JUSTIFICATION), service({ client: c2 }).rollback(other, c.id, JUSTIFICATION)]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect((results.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason).toMatchObject({ code: 'CASE_STATE' });
      await expect(service().rollback(operator, c.id, JUSTIFICATION)).rejects.toMatchObject({ code: 'CASE_STATE' });
      const unexecuted = await readyCase(await pair());
      await expect(service().rollback(operator, unexecuted.c.id, JUSTIFICATION)).rejects.toMatchObject({ code: 'CASE_STATE' });
      const late = await executed();
      const later = () => new Date(Date.now() + 31 * 86_400_000);
      await expect(service({ now: later, stepUp: mfaAt(later()) }).rollback(operator, late.c.id, JUSTIFICATION)).rejects.toMatchObject({ code: 'ROLLBACK_WINDOW_CLOSED' });
    });

    it('is never destructive: a moved record that changed, or activity under the merged account, refuses the rollback and nothing is altered', async () => {
      const changed = await executed();
      const third = await customer('t');
      await db.query('update loyalty_accounts set customer_id = $2 where id = $1', [changed.p.move.account, third]);               // simulate drift after the merge
      await expect(service().rollback(operator, changed.c.id, JUSTIFICATION)).rejects.toMatchObject({ code: 'ROLLBACK_CONFLICT' });
      expect(await customerOf('business_customer_memberships', changed.p.move.membership)).toBe(changed.p.survivor);

      const active = await executed();
      await db.query(`insert into loyalty_purchase_events (business_id, customer_id, membership_id, loyalty_account_id, idempotency_key, qualifying_amount)
        select business_id, customer_id, membership_id, id, $2, 5 from loyalty_accounts where id = $1`, [active.p.move.account, `post-merge-${randomUUID()}`]);
      await expect(service().rollback(operator, active.c.id, JUSTIFICATION)).rejects.toMatchObject({ code: 'ROLLBACK_CONFLICT' });
      expect(await customerOf('loyalty_accounts', active.p.move.account)).toBe(active.p.survivor);
      expect((await db.query('select points from loyalty_accounts where id = $1', [active.p.move.account])).rows[0].points).toBe(40);
      expect((await snapshotOf(active.c.id)).status).toBe('executed');
    });

    it('the case is final evidence: it cannot be deleted, edited after rollback, or have its executed evidence changed', async () => {
      const { c } = await executed();
      await expect(db.query("update identity_merge_cases set reason = 'a different reason entirely' where id = $1", [c.id])).rejects.toThrow(/only be rolled back/);
      // Even the one permitted transition cannot rewrite the executed evidence on the way.
      await expect(db.query("update identity_merge_cases set status = 'rolled_back', reason = 'a different reason entirely', rolled_back_by_user_id = $2, rolled_back_at = now(), rollback_justification = 'long enough justification', rollback_mfa_verified_at = now(), rollback_mfa_verified_by_user_id = $2 where id = $1", [c.id, operator])).rejects.toThrow(/executed evidence is immutable/);
      await expect(db.query("update identity_merge_cases set status = 'approved' where id = $1", [c.id])).rejects.toThrow(/only be rolled back/);
      await expect(db.query('delete from identity_merge_cases where id = $1', [c.id])).rejects.toThrow(/never deleted/);
      await service().rollback(operator, c.id, JUSTIFICATION);
      await expect(db.query("update identity_merge_cases set rollback_justification = 'rewritten history' where id = $1", [c.id])).rejects.toThrow(/final/);
      await expect(db.query('delete from identity_merge_cases where id = $1', [c.id])).rejects.toThrow(/never deleted/);
      await expect(db.query("update audit_log set action = 'x' where entity_id = $1", [c.id])).rejects.toThrow();
      // The database also refuses a rolled-back row without its rollback evidence.
      const bare = await executed();
      await expect(db.query("update identity_merge_cases set status = 'rolled_back', rolled_back_by_user_id = $2, rolled_back_at = now() where id = $1", [bare.c.id, operator])).rejects.toThrow(/rollback_evidence/);
    });
  });

  it('ownership proofs: both are required, wrong-customer, stale, wrong-purpose and reused proofs are refused, and the database refuses an executed case without evidence', async () => {
    const p = await pair(); const s = service();
    const c = await s.propose(operator, p.survivor, p.retired, 'Duplicate phone-only record created at the counter');
    await expect(s.recordOwnershipProof(operator, c.id, 'survivor', await proof(p.retired))).rejects.toMatchObject({ code: 'PROOF_REJECTED' });
    await expect(s.recordOwnershipProof(operator, c.id, 'survivor', await proof(p.survivor, 120))).rejects.toMatchObject({ code: 'PROOF_REJECTED' });
    await expect(s.recordOwnershipProof(operator, c.id, 'survivor', await proof(p.survivor, 1, 'email_registration'))).rejects.toMatchObject({ code: 'PROOF_REJECTED' });
    const good = await proof(p.survivor);
    await s.recordOwnershipProof(operator, c.id, 'survivor', good);
    const other2 = await pair(); const c2 = await s.propose(operator, other2.survivor, other2.retired, 'Duplicate phone-only record created at the counter');
    await expect(s.recordOwnershipProof(operator, c2.id, 'survivor', good)).rejects.toMatchObject({ code: expect.stringMatching(/PROOF_REJECTED|PROOF_REUSED/) });
    const digest = String((await snapshotOf(c.id)).plan_digest);
    await s.recordOperatorStepUp(other, c.id); await s.approve(approver, c.id, digest);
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
    await membership(p.retired, await business('late'), 5);
    await expect(service().execute(other, c.id)).rejects.toMatchObject({ code: 'PLAN_CHANGED' });

    const q = await pair(); const ready = await readyCase(q);
    await service().execute(other, ready.c.id);
    const later = () => new Date(Date.now() + 31 * 86_400_000);
    await expect(service({ now: later, stepUp: mfaAt(later()) }).rollback(other, ready.c.id, 'Rolling back after the window to prove it is closed')).rejects.toMatchObject({ code: 'ROLLBACK_WINDOW_CLOSED' });
  });

  it('the movable list names real customer-owned tables and every one of them has an id and a customer foreign key', async () => {
    for (const table of MOVABLE_CUSTOMER_TABLES) {
      const cols = (await db.query("select column_name from information_schema.columns where table_schema = 'public' and table_name = $1 and column_name in ('id','customer_id')", [table])).rows.map((r: { column_name: string }) => r.column_name).sort();
      expect(cols).toEqual(['customer_id', 'id']);
      expect(await n("select count(*)::int as n from pg_constraint where contype = 'f' and conrelid = $1::regclass and confrelid = 'customers'::regclass", [table])).toBeGreaterThan(0);
    }
  });
});
