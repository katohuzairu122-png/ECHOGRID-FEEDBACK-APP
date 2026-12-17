import { Client } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { CommunityMembershipService } from '../../src/community/community-membership.service';
import { CommunityPlatformStateService } from '../../src/community/community-platform-state.service';
import { publishSyntheticCommunityTerms, SYNTHETIC_MEMBERSHIP_CONTROLS } from '../helpers/community-consent-fixtures';
import { hashCommunityTermsManifest } from '../../src/community/community-terms-authority';
import { assertCommunityTermsCurrent, communityActivityPaused } from '../../src/community/community-terms-pause';

const url = process.env.DATABASE_URL;
if (url && !['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('Loopback disposable database required');

/** D5 (Owner decision): a member is asked again on a new terms version. Re-acceptance activates nothing, keeps membership and points, and never needs an activation control. */
describe.skipIf(!url)('D5 terms re-acceptance (PostgreSQL)', () => {
  const client = new Client({ connectionString: url });
  const db = buildDb(client);
  const open = new CommunityMembershipService(db, SYNTHETIC_MEMBERSHIP_CONTROLS);
  const controlsOff = new CommunityMembershipService(db, {});
  const extra: Client[] = [];
  const q = async (text: string, values: unknown[] = []) => (await client.query(text, values)).rows;
  const customer = async () => (await createRepositories(db).customers.create({ phone: `+1557${Math.floor(Math.random() * 9e8)}`, phoneVerifiedAt: new Date() })).id;
  const publish = () => publishSyntheticCommunityTerms(`synthetic-d5-${crypto.randomUUID()}`);
  async function request(service: CommunityMembershipService, id: string) {
    const offer = await service.getOffer(id, 'en');
    if (!offer) throw new Error('offer missing');
    return { offer, body: { operation: offer.operation, consentAccepted: true, expectedPublicationId: offer.terms.publicationId, expectedTermsVersion: offer.terms.version,
      expectedTermsHash: offer.terms.manifestHash, expectedArtifactHash: offer.terms.contentHash, displayedLocale: 'en', expectedTransitionId: offer.transitionId, idempotencyKey: crypto.randomUUID() } };
  }
  async function member() {
    const id = await customer(); await publish();
    await open.join(id, (await request(open, id)).body);
    return id;
  }
  beforeAll(async () => { await client.connect(); });
  beforeEach(async () => { await q('update community_terms_current set publication_id=null'); });
  afterAll(async () => { for (const c of extra) await c.end().catch(() => undefined); await client.end(); });

  it('offers re-acceptance only when the active member has not accepted the current version', async () => {
    const id = await member();
    expect((await open.getOffer(id, 'en'))?.operation).toBe('rejoin');
    await publish();
    const offer = await controlsOff.getOffer(id, 'en');
    expect(offer).toMatchObject({ operation: 'reaccept', activationAvailable: true });
  });

  it('records a new acceptance, keeps membership, join date and points, and needs no activation control', async () => {
    const id = await member();
    await q('update community_point_accounts set points_balance=42 where customer_id=$1', [id]);
    const before = (await q('select id, joined_at from community_memberships where customer_id=$1', [id]))[0];
    const second = await publish();
    const { body } = await request(controlsOff, id);
    const result = await controlsOff.join(id, body);
    expect(result).toMatchObject({ created: false, reactivated: false, consent: { version: second.version } });
    const m = (await q('select * from community_memberships where customer_id=$1', [id]))[0];
    expect(m.id).toBe(before.id); expect(m.joined_at).toEqual(before.joined_at); expect(m.status).toBe('active'); expect(m.policy_version).toBe(second.version);
    expect((await q('select points_balance, status from community_point_accounts where customer_id=$1', [id]))[0]).toMatchObject({ points_balance: 42, status: 'active' });
    const grants = await q("select status, consent_version from consent_grants where customer_id=$1 and purpose='community_membership' order by granted_at", [id]);
    expect(grants.map((g) => g.status)).toEqual(['revoked', 'active']); expect(grants[1].consent_version).toBe(second.version);
    const audit = await q("select metadata from audit_log where entity_id=$1 and action='community_membership.consent_transition' order by (metadata->>'sequence')::int", [before.id]);
    expect(audit.map((a) => a.metadata.operation)).toEqual(['join', 'reaccept']);
    expect(audit[1]!.metadata).toMatchObject({ consentAccepted: true, sequence: 2, previousTransitionId: audit[0]!.metadata.transitionId });
    expect((await controlsOff.getOffer(id, 'en'))?.operation).toBe('rejoin');
  });

  it('is idempotent on replay and commits one transition for six concurrent requests', async () => {
    const id = await member(); await publish();
    const { body } = await request(open, id);
    const clients = await Promise.all(Array.from({ length: 6 }, async () => { const c = new Client({ connectionString: url }); await c.connect(); extra.push(c); return c; }));
    const results = await Promise.all(clients.map((c) => new CommunityMembershipService(buildDb(c), {}).join(id, body)));
    expect(new Set(results.map((r) => r.consent.transitionId)).size).toBe(1);
    expect(Number((await q("select count(*) n from audit_log where metadata->>'customerId'=$1 and metadata->>'operation'='reaccept'", [id]))[0].n)).toBe(1);
    expect(Number((await q("select count(*) n from consent_grants where customer_id=$1 and status='active'", [id]))[0].n)).toBe(1);
    await expect(open.join(id, body)).resolves.toMatchObject({ created: false, reactivated: false });
  });

  it('rejects a forged or outdated acceptance and writes nothing', async () => {
    const id = await member(); await publish();
    const { body } = await request(open, id);
    for (const forged of [{ expectedTermsHash: '0'.repeat(64) }, { expectedTransitionId: crypto.randomUUID() }, { operation: 'join' }, { operation: 'rejoin' }]) {
      await expect(open.join(id, { ...body, ...forged })).rejects.toMatchObject({ code: 'COMMUNITY_ACCEPTANCE_STALE' });
    }
    await expect(open.join(id, { ...body, consentAccepted: false })).rejects.toMatchObject({ code: 'COMMUNITY_CONSENT_REQUIRED' });
    expect(Number((await q("select count(*) n from audit_log where metadata->>'customerId'=$1 and metadata->>'operation'='reaccept'", [id]))[0].n)).toBe(0);
    await publish(); // a still newer version makes the earlier form stale
    await expect(open.join(id, body)).rejects.toMatchObject({ code: 'COMMUNITY_ACCEPTANCE_STALE' });
  });

  it('is not available to a member who has left, who is suspended, or who has no membership', async () => {
    const left = await member(); await open.leave(left); await publish();
    expect((await open.getOffer(left, 'en'))?.operation).toBe('rejoin');
    const { body } = await request(open, left);
    await expect(controlsOff.join(left, body)).rejects.toMatchObject({ code: 'COMMUNITY_MEMBERSHIP_OPERATION_DISABLED' });
    const actor = (await q("insert into users(email,password_hash,full_name,status,platform_role) values($1,'x','Synthetic','active','admin') returning id", [`d5-${crypto.randomUUID()}@example.test`]))[0].id;
    const suspended = await member();
    await new CommunityPlatformStateService(db, SYNTHETIC_MEMBERSHIP_CONTROLS).suspend(suspended, { reason: 'synthetic' } as never, { actorUserId: actor, ipAddress: null, userAgent: null });
    await publish();
    await expect(open.join(suspended, { ...body, operation: 'reaccept' })).rejects.toMatchObject({ code: 'COMMUNITY_MEMBERSHIP_SUSPENDED' });
    expect((await open.getOffer(await customer(), 'en'))?.operation).toBe('join');
  });

  it('is refused while the account is scheduled for deletion', async () => {
    const id = await member(); await publish();
    const { body } = await request(open, id);
    await q("insert into customer_deletion_requests(customer_id,status,scheduled_for) values($1,'pending',now() + interval '30 days')", [id]);
    expect((await open.getOffer(id, 'en'))?.activationAvailable).toBe(false);
    await expect(open.join(id, body)).rejects.toMatchObject({ code: 'COMMUNITY_ACCOUNT_DELETION_PENDING' });
  });
});

describe.skipIf(!url)('D5 pause of new activity (PostgreSQL)', () => {
  const client = new Client({ connectionString: url });
  const db = buildDb(client);
  const svc = new CommunityMembershipService(db, SYNTHETIC_MEMBERSHIP_CONTROLS);
  const q = async (text: string, values: unknown[] = []) => (await client.query(text, values)).rows;
  let tick = 0;
  /** Publishes and makes current a synthetic version; `material` is the only thing that can pause anyone. */
  async function version(material: boolean | undefined) {
    const base = await publishSyntheticCommunityTerms(`synthetic-d5p-${crypto.randomUUID()}`);
    // Strictly increasing across runs against the same database, so older runs' material versions never outrank this run's.
    const publishedAt = new Date(Date.now() - 3_600_000 + tick++).toISOString();
    const publication = { ...base, id: crypto.randomUUID(), version: `synthetic-d5p-${crypto.randomUUID()}`, publishedAt, effectiveAt: publishedAt, ...(material === undefined ? {} : { materialChange: material }), manifestHash: '' };
    publication.manifestHash = await hashCommunityTermsManifest(publication);
    await q('insert into community_terms_publications(id,version,publication) values($1,$2,$3)', [publication.id, publication.version, publication]);
    await q("update community_terms_current set publication_id=$1 where purpose='community_membership'", [publication.id]);
    return publication;
  }
  const accept = async (id: string) => {
    const offer = await svc.getOffer(id, 'en'); if (!offer) throw new Error('offer');
    return svc.join(id, { operation: offer.operation, consentAccepted: true, expectedPublicationId: offer.terms.publicationId, expectedTermsVersion: offer.terms.version,
      expectedTermsHash: offer.terms.manifestHash, expectedArtifactHash: offer.terms.contentHash, displayedLocale: 'en', expectedTransitionId: offer.transitionId, idempotencyKey: crypto.randomUUID() });
  };
  const newCustomer = async () => (await createRepositories(db).customers.create({ phone: `+1558${Math.floor(Math.random() * 9e8)}`, phoneVerifiedAt: new Date() })).id;
  beforeAll(async () => { await client.connect(); });
  beforeEach(async () => { await q("update community_terms_current set publication_id=null where purpose='community_membership'"); });
  afterAll(async () => { await client.end(); });

  it('pauses only on a material version, clears on acceptance, and never on an unmarked or non-material one', async () => {
    await version(undefined); const id = await newCustomer(); await accept(id);
    const baseline = await communityActivityPaused(db, id); // a fresh acceptance of the newest version is never paused
    await version(undefined); await version(false);
    expect(await communityActivityPaused(db, id)).toBe(baseline);
    expect(baseline).toBe(false);
    await version(true);
    expect(await communityActivityPaused(db, id)).toBe(true);
    await expect(assertCommunityTermsCurrent(db, id)).rejects.toMatchObject({ code: 'COMMUNITY_TERMS_ACCEPTANCE_REQUIRED', status: 403 });
    await accept(id);
    expect(await communityActivityPaused(db, id)).toBe(false);
    await version(false);
    expect(await communityActivityPaused(db, id)).toBe(false);
    await version(true);
    expect(await communityActivityPaused(db, id)).toBe(true);
  });

  it('keeps membership, points and leaving available while paused, and never pauses a non-member or a member who left', async () => {
    await version(undefined);
    const member = await newCustomer(); await accept(member);
    const left = await newCustomer(); await accept(left); await svc.leave(left);
    await q('update community_point_accounts set points_balance=7 where customer_id=$1', [member]);
    await version(true);
    expect(await communityActivityPaused(db, member)).toBe(true);
    expect(await communityActivityPaused(db, left)).toBe(false);
    expect(await communityActivityPaused(db, await newCustomer())).toBe(false);
    expect((await q('select status from community_memberships where customer_id=$1', [member]))[0].status).toBe('active');
    expect((await q('select points_balance from community_point_accounts where customer_id=$1', [member]))[0].points_balance).toBe(7);
    expect((await svc.leave(member)).membership?.status).toBe('left');
    expect(await communityActivityPaused(db, member)).toBe(false);
  });

  it('does not pause a member who joined on the material version itself', async () => {
    await version(true); const id = await newCustomer(); await accept(id);
    expect(await communityActivityPaused(db, id)).toBe(false);
  });
});
