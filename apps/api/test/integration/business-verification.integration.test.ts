import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { BusinessVerificationService } from '../../src/business-verification/business-verification.service';
import { requireAuthoritativeB2bVerification } from '../../src/b2b/b2b-verification';
import type { DocumentType } from '../../src/business-verification/verification-lifecycle';

/** OD-33 (migration 0135): the verification lifecycle, loss rules, separation of duties and DB guards on the real tables. Needs DATABASE_URL; skipped otherwise. SYNTHETIC data only. */
describe.skipIf(!process.env.DATABASE_URL)('business verification (integration)', () => {
  let client: Client;
  let db: ReturnType<typeof buildDb>;
  let service: BusinessVerificationService;
  let biz: string;
  let other: string;
  let owner: string;
  let unverifiedOwner: string;
  let admin1: string;
  let admin2: string;
  let memberAdmin: string;
  const tag = crypto.randomUUID().slice(0, 8);
  const hash = (n: number) => n.toString(16).padStart(64, '0');
  let n = 100;
  const q = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) => (await client.query(text, params)).rows as T[];
  const mkUser = async (role: string | null, verified = true) =>
    (await q<{ id: string }>('insert into users(email,email_verified_at,password_hash,full_name,status,platform_role) values($1,$2,$3,$4,$5,$6) returning id',
      [`od33-${crypto.randomUUID()}@example.test`, verified ? new Date() : null, 'x', 'OD33', 'active', role]))[0]!.id;
  const mkBiz = async (name: string) => (await q<{ id: string }>(`insert into businesses (name, slug) values ($1, $2) returning id`, [name, `${name.toLowerCase().replace(/\W/g, '-')}-${tag}`]))[0]!.id;
  const docs = async (businessId: string, by: string, types: readonly DocumentType[] = ['registration_certificate', 'operating_location_proof', 'representative_authorisation'], ready = true) => {
    const ids: string[] = [];
    for (const t of types) ids.push((await service.registerEvidence({ businessId, createdBy: by, documentType: t, countryCode: 'GB', storageKey: `verification/${businessId}/${crypto.randomUUID()}`, contentType: 'application/pdf', byteSize: 5000, sha256: hash(n++), ready })).id);
    return ids;
  };
  const submit = async (businessId: string, by: string, evidenceIds: string[]) => service.submit(businessId, { userId: by }, { entityType: 'registered_company', countryCode: 'GB', evidenceIds });

  beforeAll(async () => {
    client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    db = buildDb(client);
    service = new BusinessVerificationService(db);
    biz = await mkBiz('Verify A');
    other = await mkBiz('Verify B');
    owner = await mkUser(null);
    unverifiedOwner = await mkUser(null, false);
    admin1 = await mkUser('admin');
    admin2 = await mkUser('admin');
    memberAdmin = await mkUser('admin');
    const [role] = await q<{ id: string }>('select id from roles limit 1');
    await q('insert into user_business_roles(user_id,business_id,role_id) values($1,$2,$3)', [memberAdmin, biz, role!.id]);
  });
  afterAll(async () => { await client.end(); });

  it('starts unverified and is never eligible without a record', async () => {
    expect((await service.getForBusiness(biz)).status.state).toBe('unverified');
    await expect(requireAuthoritativeB2bVerification(db, biz)).rejects.toMatchObject({ code: 'B2B_VERIFICATION_REQUIRED' });
  });

  it('refuses a submission without a verified account email, with missing or foreign or pending documents', async () => {
    const ids = await docs(biz, owner);
    await expect(submit(biz, unverifiedOwner, ids)).rejects.toMatchObject({ code: 'VERIFICATION_CONTACT_UNVERIFIED' });
    await expect(submit(biz, owner, ids.slice(0, 2))).rejects.toMatchObject({ code: 'VERIFICATION_EVIDENCE_MISSING', details: { missing: ['representative_authorisation'] } });
    await expect(submit(biz, owner, [...ids.slice(0, 2), (await docs(other, owner, ['representative_authorisation']))[0]!])).rejects.toMatchObject({ code: 'VERIFICATION_EVIDENCE_INVALID' });
    await expect(submit(biz, owner, [...ids.slice(0, 2), (await docs(biz, owner, ['representative_authorisation'], false))[0]!])).rejects.toMatchObject({ code: 'VERIFICATION_EVIDENCE_INVALID' });
    expect((await service.getForBusiness(biz)).status.state).toBe('unverified'); // nothing changed
  });

  it('runs submit -> review -> verify, recording every decision with its evidence and reviewer', async () => {
    const ids = await docs(biz, owner);
    expect(await submit(biz, owner, ids)).toMatchObject({ state: 'pending', previousState: 'unverified' });
    await expect(submit(biz, owner, ids)).rejects.toMatchObject({ code: 'VERIFICATION_TRANSITION_NOT_ALLOWED' });
    await service.decide(biz, { userId: admin1 }, 'start_review', {});
    await expect(service.decide(biz, { userId: admin1 }, 'verify', {})).rejects.toMatchObject({ code: 'VERIFICATION_REASON_REQUIRED' });
    const done = await service.decide(biz, { userId: admin1 }, 'verify', { reasonCode: 'evidence_accepted' });
    expect(done).toMatchObject({ state: 'verified', previousState: 'under_review' });
    expect(done.expiresAt!.getTime()).toBeGreaterThan(Date.now() + 300 * 86400000);
    await expect(requireAuthoritativeB2bVerification(db, biz)).resolves.toBeUndefined();
    const events = await q<{ decision: string; previous_state: string; new_state: string; actor_user_id: string | null; evidence_refs: string[]; actor_kind: string }>('select * from business_verification_events where business_id=$1 order by created_at', [biz]);
    expect(events.map((e) => `${e.decision}:${e.previous_state}>${e.new_state}`)).toEqual(['submit:unverified>pending', 'start_review:pending>under_review', 'verify:under_review>verified']);
    expect(events[0]).toMatchObject({ actor_kind: 'business', actor_user_id: owner });
    expect(events[2]).toMatchObject({ actor_kind: 'platform_admin', actor_user_id: admin1 });
    expect(events[2]!.evidence_refs.sort()).toEqual([...ids].sort());
    const audit = await q('select 1 from audit_log where business_id=$1 and action like $2', [biz, 'business_verification.%']);
    expect(audit).toHaveLength(3);
  });

  it('counts the outstanding verification workload without returning identities', async () => {
    const expected = async () => Number((await q<{ count: number }>("select count(*)::int as count from business_verifications v inner join businesses b on b.id = v.business_id where v.state in ('pending','under_review')"))[0]!.count);
    const b = await mkBiz('Queue Count');
    expect(await service.reviewQueueCount()).toBe(await expected());
    await submit(b, owner, await docs(b, owner));
    expect(await service.reviewQueueCount()).toBe(await expected());
    await service.decide(b, { userId: admin1 }, 'start_review', {});
    expect(await service.reviewQueueCount()).toBe(await expected());
    await service.decide(b, { userId: admin1 }, 'verify', { reasonCode: 'evidence_accepted' });
    expect(await service.reviewQueueCount()).toBe(await expected());
  });

  it('prevents self-verification: members of the business and the requester cannot review it', async () => {
    const b = await mkBiz('Self Review');
    await submit(b, owner, await docs(b, owner));
    await q('insert into user_business_roles(user_id,business_id,role_id) values($1,$2,(select id from roles limit 1))', [memberAdmin, b]);
    await expect(service.decide(b, { userId: memberAdmin }, 'start_review', {})).rejects.toMatchObject({ code: 'VERIFICATION_SELF_REVIEW_DENIED' });
    const requesterAdmin = await mkUser('admin');
    await q("update business_verification_events set actor_user_id=actor_user_id where false"); // no-op, documents that events are never edited
    await submit(await mkBiz('Requester Admin'), requesterAdmin, await docs((await q<{ id: string }>('select id from businesses order by created_at desc limit 1'))[0]!.id, requesterAdmin)).then(async () => {
      const bid = (await q<{ id: string }>('select id from businesses order by created_at desc limit 1'))[0]!.id;
      await expect(service.decide(bid, { userId: requesterAdmin }, 'start_review', {})).rejects.toMatchObject({ code: 'VERIFICATION_SELF_REVIEW_DENIED' });
    });
    await expect(service.decide(b, { userId: admin2 }, 'submit' as never, {})).rejects.toMatchObject({ code: 'VERIFICATION_DECISION_INVALID' });
  });

  it('loses eligibility immediately on restrict, and restoring needs a fresh administrative review', async () => {
    await expect(service.decide(biz, { userId: admin1 }, 'restrict', {})).rejects.toMatchObject({ code: 'VERIFICATION_REASON_REQUIRED' });
    await service.decide(biz, { userId: admin2 }, 'restrict', { reasonCode: 'policy_violation', reasonNote: 'synthetic' });
    await expect(requireAuthoritativeB2bVerification(db, biz)).rejects.toMatchObject({ code: 'B2B_VERIFICATION_REQUIRED', details: { state: 'restricted' } });
    await expect(service.decide(biz, { userId: admin1 }, 'verify', { reasonCode: 'evidence_accepted' })).rejects.toMatchObject({ code: 'VERIFICATION_TRANSITION_NOT_ALLOWED' });
    await service.decide(biz, { userId: admin1 }, 'reopen', { reasonCode: 'periodic_review' });
    await service.decide(biz, { userId: admin2 }, 'verify', { reasonCode: 'evidence_accepted' });
    await expect(requireAuthoritativeB2bVerification(db, biz)).resolves.toBeUndefined();
  });

  it('revocation blocks eligibility, keeps the business and its history, and needs a new submission', async () => {
    await service.decide(biz, { userId: admin1 }, 'revoke', { reasonCode: 'fraud_or_misrepresentation' });
    await expect(requireAuthoritativeB2bVerification(db, biz)).rejects.toMatchObject({ code: 'B2B_VERIFICATION_REQUIRED' });
    const [b] = await q<{ status: string }>('select status from businesses where id=$1', [biz]);
    expect(b!.status).toBe('active'); // the account axis is untouched
    expect((await service.getForBusiness(biz)).history.length).toBeGreaterThanOrEqual(7);
    await expect(service.decide(biz, { userId: admin2 }, 'verify', { reasonCode: 'evidence_accepted' })).rejects.toMatchObject({ code: 'VERIFICATION_TRANSITION_NOT_ALLOWED' });
    expect(await submit(biz, owner, await docs(biz, owner))).toMatchObject({ state: 'pending', previousState: 'revoked' });
  });

  it('rejects a review that has lost its documents, and supports reject and request-more-information', async () => {
    const b = await mkBiz('Reject Case');
    const ids = await docs(b, owner);
    await submit(b, owner, ids);
    await service.decide(b, { userId: admin1 }, 'start_review', {});
    await service.decide(b, { userId: admin1 }, 'request_more_information', { reasonCode: 'evidence_incomplete' });
    await service.decide(b, { userId: admin1 }, 'start_review', {});
    await q("update business_verification_evidence set status='removed', removed_at=now() where id=$1", [ids[0]]);
    await expect(service.decide(b, { userId: admin1 }, 'verify', { reasonCode: 'evidence_accepted' })).rejects.toMatchObject({ code: 'VERIFICATION_EVIDENCE_MISSING' });
    await service.decide(b, { userId: admin1 }, 'reject', { reasonCode: 'registration_not_established' });
    expect((await service.getForBusiness(b)).status.state).toBe('rejected');
    expect(await submit(b, owner, await docs(b, owner))).toMatchObject({ state: 'pending' });
  });

  it('refuses a stale expectedVersion', async () => {
    const b = await mkBiz('Version Case');
    await submit(b, owner, await docs(b, owner));
    await expect(service.decide(b, { userId: admin1 }, 'start_review', { expectedVersion: 0 })).rejects.toMatchObject({ code: 'VERIFICATION_VERSION_CONFLICT' });
    await service.decide(b, { userId: admin1 }, 'start_review', { expectedVersion: 1 });
  });

  it('expires a verification past its expiry via the sweep, recording a system decision, and is idempotent', async () => {
    const b = await mkBiz('Expiry Case');
    await submit(b, owner, await docs(b, owner));
    await service.decide(b, { userId: admin1 }, 'start_review', {});
    await service.decide(b, { userId: admin1 }, 'verify', { reasonCode: 'evidence_accepted' });
    await q("update business_verifications set expires_at = now() - interval '1 day' where business_id=$1", [b]);
    await expect(requireAuthoritativeB2bVerification(db, b)).rejects.toMatchObject({ code: 'B2B_VERIFICATION_REQUIRED' }); // already not verified before the sweep runs
    expect(await service.sweepExpired()).toBeGreaterThanOrEqual(1);
    const [e] = await q<{ actor_kind: string; actor_user_id: string | null; new_state: string }>("select * from business_verification_events where business_id=$1 and decision='expire'", [b]);
    expect(e).toMatchObject({ actor_kind: 'system', actor_user_id: null, new_state: 'under_review' });
    expect(await service.sweepExpired()).toBe(0);
  });

  it('is tenant-isolated: a business only ever sees its own documents and history', async () => {
    const mine = await service.getForBusiness(biz);
    const theirs = await service.getForBusiness(other);
    expect(theirs.status.state).toBe('unverified');
    expect(theirs.evidence.every((e) => !mine.evidence.some((m) => m.id === e.id))).toBe(true);
    expect(JSON.stringify(mine)).not.toContain('storage');
  });

  it('database guards: events are append-only, evidence is immutable, transitions are enforced even around the service', async () => {
    const [ev] = await q<{ id: string }>('select id from business_verification_events where business_id=$1 limit 1', [biz]);
    await expect(client.query('update business_verification_events set reason_note=$1 where id=$2', ['x', ev!.id])).rejects.toThrow(/append-only/);
    await expect(client.query('delete from business_verification_events where id=$1', [ev!.id])).rejects.toThrow(/append-only/);
    await expect(client.query('truncate business_verification_events')).rejects.toThrow(/append-only|cannot truncate a table referenced/);
    await expect(client.query('delete from business_verifications where business_id=$1', [biz])).rejects.toThrow(/never deleted/);
    await expect(client.query("update business_verifications set state='verified', version=version+1, verified_at=now() where business_id=$1", [biz])).rejects.toThrow(/not allowed/);
    await expect(client.query("update business_verifications set state='pending', version=version+5 where business_id=$1 and state='pending'", [biz])).rejects.toThrow(/only advances together with a state change/);
    const [doc] = await q<{ id: string }>('select id from business_verification_evidence where business_id=$1 limit 1', [biz]);
    await expect(client.query("update business_verification_evidence set sha256=$1 where id=$2", [hash(1), doc!.id])).rejects.toThrow(/immutable/);
    await expect(client.query('delete from business_verification_evidence where id=$1', [doc!.id])).rejects.toThrow(/never deleted/);
    await expect(client.query("insert into business_verification_evidence(business_id,document_type,storage_key,content_type,byte_size,sha256) values($1,'other','k-big','application/pdf',10485761,$2)", [biz, hash(2)])).rejects.toThrow(/size_check/);
    await expect(client.query("insert into business_verification_evidence(business_id,document_type,storage_key,content_type,byte_size,sha256) values($1,'other','k-exe','application/x-msdownload',10,$2)", [biz, hash(3)])).rejects.toThrow(/content_check/);
  });
});
