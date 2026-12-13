import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { NetworkPublishingAccessService } from '../../src/network/network-publishing-access.service';
import { appDbOf } from '../helpers/runtime-db';

/** MEDIA-D11b: at most two non-revoked official-publishing delegations; revocation frees a slot; the cap holds under concurrency and in the database. */
describe.skipIf(!process.env.DATABASE_URL)('MEDIA-D11b delegation cap (integration)', () => {
  const RUN = Date.now().toString(36);
  let c1: Client; let c2: Client; let access: NetworkPublishingAccessService; let access2: NetworkPublishingAccessService;
  let owner: string; const staff: Array<{ id: string; email: string }> = [];
  const user = async (label: string, role: string) => {
    const email = `d11b-${label}-${RUN}@example.test`;
    const id = (await c1.query<{ id: string }>('INSERT INTO users(email,password_hash,full_name,status,platform_role) VALUES($1,$2,$3,$4,$5) RETURNING id', [email, 'unused', label, 'active', role])).rows[0]!.id;
    return { id, email };
  };

  beforeAll(async () => {
    c1 = new Client({ connectionString: process.env.DATABASE_URL }); await c1.connect();
    c2 = new Client({ connectionString: process.env.DATABASE_URL }); await c2.connect();
    access = new NetworkPublishingAccessService(appDbOf(buildDb(c1))); access2 = new NetworkPublishingAccessService(appDbOf(buildDb(c2)));
    owner = (await user('owner', 'admin')).id;
    for (const l of ['a', 'b', 'c', 'd']) staff.push(await user(l, 'support'));
    await c1.query("UPDATE platform_owner_designations SET ended_at = now(), ended_reference = 'test-reset' WHERE ended_at IS NULL");
    await c1.query("INSERT INTO platform_owner_designations(user_id, designation_reference) VALUES ($1, 'integration-test-designation')", [owner]);
    // free every pre-existing open slot so the count starts at zero in this disposable database
    await c1.query('ALTER TABLE network_publishing_delegations DISABLE TRIGGER network_publishing_delegation_guard_trg');
    await c1.query("UPDATE network_publishing_delegations SET status='revoked', revoked_at=now() WHERE status<>'revoked'");
    await c1.query('ALTER TABLE network_publishing_delegations ENABLE ALWAYS TRIGGER network_publishing_delegation_guard_trg');
  });
  afterAll(async () => { await c1.end(); await c2.end(); });

  it('two delegates are allowed, a third is refused clearly, and revoking one frees the slot', async () => {
    const d1 = await access.grant(owner, { email: staff[0]!.email, scopes: ['publish_direct'] });
    await access.grant(owner, { email: staff[1]!.email, scopes: ['publish_direct'] });
    await expect(access.grant(owner, { email: staff[2]!.email, scopes: ['publish_direct'] })).rejects.toMatchObject({ code: 'DELEGATION_LIMIT_REACHED', status: 409 });
    await access.revoke(d1.id, owner, null);
    await expect(access.grant(owner, { email: staff[2]!.email, scopes: ['publish_direct'] })).resolves.toBeTruthy();
    // the database refuses a raw third insert too (the trigger is enabled ALWAYS)
    await expect(c1.query("INSERT INTO network_publishing_delegations(grantee_user_id,can_author,granted_by_user_id,updated_by_user_id) VALUES($1,true,$2,$2)", [staff[3]!.id, owner])).rejects.toThrow(/at most two official publishing delegations/);
  });

  it('concurrent grants cannot exceed the cap', async () => {
    await c1.query('ALTER TABLE network_publishing_delegations DISABLE TRIGGER network_publishing_delegation_guard_trg');
    await c1.query("UPDATE network_publishing_delegations SET status='revoked', revoked_at=now() WHERE status<>'revoked'");
    await c1.query('ALTER TABLE network_publishing_delegations ENABLE ALWAYS TRIGGER network_publishing_delegation_guard_trg');
    const extra = [await user('e', 'support'), await user('f', 'support'), await user('g', 'support'), await user('h', 'support')];
    const results = await Promise.allSettled(extra.map((u, i) => (i % 2 ? access : access2).grant(owner, { email: u.email, scopes: ['publish_direct'] })));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(2);
    expect((await c1.query("select count(*)::int n from network_publishing_delegations where status<>'revoked'")).rows[0].n).toBe(2);
  });
});
