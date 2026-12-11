import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { buildDb } from '../../src/db/client';
import { PrivacyCenterService } from '../../src/privacy/privacy-center.service';

/**
 * LEGAL-CENTER-01H against REAL Postgres (a disposable database; never shared): the customer's Privacy and Consent Preferences on the EXISTING
 * consent ledger. Everything is synthetic.
 */
describe.skipIf(!process.env.DATABASE_URL)('LEGAL-CENTER-01H privacy center (real Postgres)', () => {
  const run = randomUUID().slice(0, 8);
  let client: Client;
  let service: PrivacyCenterService;
  let a = '', b = '', businessId = '';
  const opts = { communicationsEnabled: true };

  const customer = async (label: string) => (await client.query<{ id: string }>(
    'INSERT INTO customers(email,full_name,status) VALUES($1,$2,$3) RETURNING id', [`lc01h-${label}-${run}@example.test`, label, 'active'])).rows[0]!.id;
  const grant = (customerId: string, purpose: string, extra: Record<string, unknown> = {}) => client.query(
    'INSERT INTO consent_grants(customer_id,business_id,purpose,scope,status,consent_version,resource_type,resource_id,metadata,idempotency_key) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id',
    [customerId, extra.businessId ?? null, purpose, extra.scope ?? null, extra.status ?? 'active', extra.version ?? 'v1', extra.resourceType ?? null, extra.resourceId ?? null,
      JSON.stringify({ secret: 'internal-audit' }), `lc01h:${randomUUID()}`]);
  const rowsOf = async (customerId: string, purpose: string) => (await client.query('select status from consent_grants where customer_id=$1 and purpose=$2 order by granted_at', [customerId, purpose])).rows;

  beforeAll(async () => {
    if (!['localhost', '127.0.0.1'].includes(new URL(process.env.DATABASE_URL!).hostname)) throw new Error('LC-01H test requires a disposable loopback PostgreSQL database.');
    client = new Client({ connectionString: process.env.DATABASE_URL }); await client.connect();
    service = new PrivacyCenterService(buildDb(client));
    [a, b] = [await customer('a'), await customer('b')];
    const owner = (await client.query<{ id: string }>("INSERT INTO users(email,password_hash,full_name,status) VALUES($1,'unused','o','active') RETURNING id", [`lc01h-o-${run}@example.test`])).rows[0]!.id;
    businessId = (await client.query<{ id: string }>('INSERT INTO businesses(name,slug,created_by) VALUES($1,$2,$3) RETURNING id', [`LC01H Biz ${run}`, `lc01h-${run}`, owner])).rows[0]!.id;
  });
  afterAll(async () => { await client.end(); });

  it('loads only the authenticated customer\'s own records', async () => {
    await grant(a, 'platform_marketing', { scope: 'platform' });
    await grant(b, 'join_loyalty', { businessId });
    const oa = await service.overview(a, opts);
    expect(oa.optional.platformMarketing.state).toBe('granted');
    expect(oa.loyalty).toHaveLength(0);
    const ob = await service.overview(b, opts);
    expect(ob.optional.platformMarketing.state).toBe('none');
    expect(ob.loyalty).toHaveLength(1);
    expect(JSON.stringify(oa)).not.toContain(b);
  });

  it('never exposes internal audit metadata, keys or resource ids in the history', async () => {
    const o = await service.overview(a, opts);
    const text = JSON.stringify(o);
    expect(text).not.toMatch(/internal-audit|idempotency|metadata|resourceId|customerId/i);
    expect(o.history[0]).toHaveProperty('decidedAt');
  });

  it('withdraws, keeps the decision across fresh reads, and a repeat or retry never reactivates it', async () => {
    const w = await service.setPlatformMarketing(a, 'withdrawn', 'granted');
    expect(w.state).toBe('withdrawn');
    expect((await service.overview(a, opts)).optional.platformMarketing.state).toBe('withdrawn');
    // The same withdrawal retried with a fresh view is idempotent and does not touch anything.
    expect((await service.setPlatformMarketing(a, 'withdrawn', 'withdrawn')).state).toBe('withdrawn');
    expect(await rowsOf(a, 'platform_marketing')).toEqual([{ status: 'revoked' }]);
  });

  it('refuses a stale view (409) and does not change the decision', async () => {
    await expect(service.setPlatformMarketing(a, 'granted', 'granted')).rejects.toMatchObject({ code: 'PREFERENCE_STALE', status: 409 });
    expect((await service.overview(a, opts)).optional.platformMarketing.state).toBe('withdrawn');
  });

  it('re-granting is a new explicit row; the earlier withdrawal stays as history', async () => {
    expect((await service.setPlatformMarketing(a, 'granted', 'withdrawn')).state).toBe('granted');
    const rows = await rowsOf(a, 'platform_marketing');
    expect(rows.map((r) => r.status).sort()).toEqual(['active', 'revoked']);
    const o = await service.overview(a, opts);
    expect(o.history.filter((h) => h.purpose === 'platform_marketing').map((h) => h.status).sort()).toEqual(['active', 'withdrawn']);
  });

  it('serialises concurrent grants: exactly one wins, no duplicate active record', async () => {
    const c = await customer('c');
    // Two separate connections: a single pg Client would interleave both transactions on one session and prove nothing.
    let results: PromiseSettledResult<unknown>[];
    const other = new Client({ connectionString: process.env.DATABASE_URL }); await other.connect();
    try {
      const second = new PrivacyCenterService(buildDb(other));
      results = await Promise.allSettled([service.setPlatformMarketing(c, 'granted', 'none'), second.setPlatformMarketing(c, 'granted', 'none')]);
    } finally { await other.end(); }
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect((await rowsOf(c, 'platform_marketing')).filter((r) => r.status === 'active')).toHaveLength(1);
  });

  it('marketing refusal does not touch unrelated consents or memberships', async () => {
    const d = await customer('d');
    await grant(d, 'join_loyalty', { businessId }); await grant(d, 'community_membership'); await grant(d, 'platform_marketing', { scope: 'platform' });
    await service.setPlatformMarketing(d, 'withdrawn', 'granted');
    const o = await service.overview(d, opts);
    expect(o.history.filter((h) => h.status === 'active').map((h) => h.purpose).sort()).toEqual(['community_membership', 'join_loyalty']);
  });

  it('required acknowledgments are evidence only: shown, with no available action', async () => {
    const e = await customer('e');
    await grant(e, 'terms_acceptance', { version: 'v3', scope: 'terms-of-service:en:GLOBAL' });
    const o = await service.overview(e, opts);
    expect(o.required.terms).toMatchObject({ purpose: 'terms_acceptance', status: 'active', action: 'none', versionLabel: 'v3' });
    expect(o.required.privacy).toBeNull();
  });

  it('business marketing shows the latest decision per business and channel', async () => {
    const f = await customer('f');
    await grant(f, 'marketing', { businessId, scope: 'email', status: 'revoked' });
    await client.query("update consent_grants set revoked_at=now() where customer_id=$1", [f]);
    await grant(f, 'marketing', { businessId, scope: 'sms' });
    const o = await service.overview(f, opts);
    const by = Object.fromEntries(o.communication.businessMarketing.map((m) => [m.channel, m.state]));
    expect(by).toEqual({ email: 'withdrawn', sms: 'granted' });
    expect((await service.overview(f, { communicationsEnabled: false })).communication.businessMarketingAvailable).toBe(false);
  });

  describe('Community discoverability (withdraw only)', () => {
    it('refuses without a profile and creates nothing', async () => {
      const g = await customer('g');
      await expect(service.withdrawDiscoverability(g, true)).rejects.toMatchObject({ code: 'NO_COMMUNITY_PROFILE', status: 404 });
      expect((await client.query('select 1 from community_customer_profiles where customer_id=$1', [g])).rowCount).toBe(0);
    });
    it('withdraws once, persists, and refuses a stale view', async () => {
      const g = await customer('h');
      await client.query("insert into community_customer_profiles(customer_id,display_name,discoverable) values($1,'Synthetic',true)", [g]);
      expect((await service.overview(g, opts)).community.discoverable).toBe(true);
      await expect(service.withdrawDiscoverability(g, false)).rejects.toMatchObject({ code: 'PREFERENCE_STALE' });
      expect(await service.withdrawDiscoverability(g, true)).toEqual({ discoverable: false });
      expect((await service.overview(g, opts)).community.discoverable).toBe(false);
      await expect(service.withdrawDiscoverability(g, true)).rejects.toMatchObject({ code: 'PREFERENCE_STALE' });
    });
  });

  describe('privacy-rights requests (manual handling, intake only)', () => {
    it('files a request that stays "received" and is never reported complete by intake', async () => {
      const r = await service.fileRequest(b, 'access', 'Please send me what you hold.', 'en');
      expect(r).toMatchObject({ kind: 'access', state: 'received' });
      expect(r.ref).toMatch(/^PRV-[A-Z0-9]{12}$/);
      expect((await service.overview(b, opts)).requests[0]).toMatchObject({ ref: r.ref, state: 'received', closedAt: null });
    });
    it('refuses a duplicate open request of the same type but allows a different type', async () => {
      await expect(service.fileRequest(b, 'access', undefined, 'en')).rejects.toMatchObject({ code: 'PRIVACY_REQUEST_OPEN', status: 409 });
      await expect(service.fileRequest(b, 'correction', 'Wrong name', 'fr')).resolves.toMatchObject({ kind: 'correction' });
    });
    it('lets only the owner cancel, only before pickup, and allows a new request afterwards', async () => {
      const ref = (await service.overview(b, opts)).requests.find((r) => r.kind === 'correction')!.ref;
      await expect(service.cancelRequest(a, ref)).rejects.toMatchObject({ code: 'PRIVACY_REQUEST_NOT_CANCELLABLE' });
      await service.cancelRequest(b, ref);
      expect((await service.overview(b, opts)).requests.find((r) => r.ref === ref)).toMatchObject({ state: 'cancelled' });
      await expect(service.cancelRequest(b, ref)).rejects.toMatchObject({ code: 'PRIVACY_REQUEST_NOT_CANCELLABLE' });
      await expect(service.fileRequest(b, 'correction', undefined, 'en')).resolves.toMatchObject({ state: 'received' });
      await client.query("update privacy_rights_requests set state='in_progress' where customer_id=$1 and kind='correction' and state='received'", [b]);
      const picked = (await service.overview(b, opts)).requests.find((r) => r.state === 'in_progress')!.ref;
      await expect(service.cancelRequest(b, picked)).rejects.toMatchObject({ code: 'PRIVACY_REQUEST_NOT_CANCELLABLE' });
    });
    it('the database refuses an invalid type or a completed row without a close time', async () => {
      await expect(client.query("insert into privacy_rights_requests(request_ref,customer_id,kind) values('PRV-AAAAAAAAAAAA',$1,'erasure')", [b])).rejects.toThrow();
      await expect(client.query("insert into privacy_rights_requests(request_ref,customer_id,kind,state) values('PRV-BBBBBBBBBBBB',$1,'objection','completed')", [b])).rejects.toThrow();
    });
  });
});
