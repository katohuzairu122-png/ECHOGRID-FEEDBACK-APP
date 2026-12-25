import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildDb } from '../../src/db/client';
import { DropOriginReservationCoordinator } from '../../src/drops/origin-reservation';
import { TcsaDropOriginPort } from '../../src/drops/tcsa-origin-port';

/**
 * HFR-12E: the Drop origin reservation protocol against the REAL originating service (a TCSA offer) on PostgreSQL. Capacity, the per-customer limit and
 * idempotency are the origin's own, enforced under the publication's row lock; Drops adds no second counter. Disposable database only.
 */
describe.skipIf(!process.env.DATABASE_URL)('Drops origin reservation protocol (integration, disposable database)', () => {
  const run = randomUUID().slice(0, 8);
  const clients: Client[] = [];
  let admin: Client; let businessId = ''; let branchId = ''; let userId = '';
  const connect = async () => { const c = new Client({ connectionString: process.env.DATABASE_URL }); await c.connect(); clients.push(c); return c; };
  const members: string[] = [];
  const day = 86_400_000;

  const offer = async (quantity: number, maxHeld: number, window: { starts: number; ends: number }) => {
    const id = randomUUID();
    const terms = { id, merchantId: businessId, funding: 'merchant', currency: 'KWD', rewardMinor: 1000, quantity, maxHeld, starts: window.starts, ends: window.ends, branches: [branchId], rules: [{ kind: 'purchase', count: 2 }], minRedeemMinor: 2000 };
    await admin.query(`INSERT INTO tcsa_publications (id,business_id,audience,template,campaign_version,terms,status,created_by) VALUES ($1,$2,'business','repeat_purchase',1,$3,'active',$4)`, [id, businessId, JSON.stringify(terms), userId]);
    return id;
  };
  const member = async () => {
    const id = (await admin.query("INSERT INTO customers (status, phone) VALUES ('active', $1) RETURNING id", [`+1544${Math.floor(Math.random() * 9e9 + 1e9)}`])).rows[0].id as string;
    await admin.query("INSERT INTO business_customer_memberships (customer_id,business_id,status,onboarding_source,onboarding_reference) VALUES ($1,$2,'active','integration_test','drops')", [id, businessId]);
    members.push(id); return id;
  };
  const coordinatorOnNewConnection = async (enabled = true, now?: () => Date) =>
    new DropOriginReservationCoordinator([new TcsaDropOriginPort(buildDb(await connect()), now)], { enabled });
  const tickets = async (pub: string) => Number((await admin.query('SELECT count(*)::int AS n FROM tcsa_tickets WHERE publication_id = $1', [pub])).rows[0].n);

  beforeAll(async () => {
    admin = await connect();
    businessId = (await admin.query("INSERT INTO businesses (name,slug,default_currency) VALUES ($1,$2,'KWD') RETURNING id", [`Drops origin ${run}`, `drops-origin-${run}`])).rows[0].id;
    branchId = (await admin.query("INSERT INTO branches (business_id,name,slug) VALUES ($1,'B1',$2) RETURNING id", [businessId, `drops-origin-b-${run}`])).rows[0].id;
    const plan = (await admin.query("INSERT INTO subscription_plans (key,name,price_monthly_cents) VALUES ('growth','Growth',0) ON CONFLICT (key) DO UPDATE SET name = excluded.name RETURNING id")).rows[0].id;
    await admin.query("INSERT INTO business_subscriptions (business_id,plan_id,status) VALUES ($1,$2,'active') ON CONFLICT (business_id) DO UPDATE SET status = 'active', plan_id = excluded.plan_id", [businessId, plan]);
    userId = (await admin.query("INSERT INTO users (email,full_name,password_hash,status) VALUES ($1,'Drops publisher','x','active') RETURNING id", [`drops-origin-${run}@example.test`])).rows[0].id;
  });
  afterAll(async () => { await Promise.all(clients.map((c) => c.end())); });

  it('capacity: 8 customers race for 3 units through the origin -> exactly 3 reservations, the rest sold_out, never oversubscribed', async () => {
    const pub = await offer(3, 1, { starts: Date.now() - day, ends: Date.now() + 30 * day });
    const racers = await Promise.all(Array.from({ length: 8 }, async () => ({ id: await member(), c: await coordinatorOnNewConnection() })));
    const results = await Promise.all(racers.map((r) => r.c.reserve({ kind: 'tcsa_offer', reference: pub }, r.id)));
    expect(results.filter((r) => r.mode === 'reserved')).toHaveLength(3);
    expect(results.filter((r) => r.mode === 'unavailable').every((r) => r.mode === 'unavailable' && r.reason === 'sold_out')).toBe(true);
    expect(await tickets(pub)).toBe(3);
  });

  it('idempotency: the same customer asking five times at once holds ONE reservation and every answer names it', async () => {
    const pub = await offer(5, 1, { starts: Date.now() - day, ends: Date.now() + 30 * day });
    const customer = await member();
    const coordinators = await Promise.all(Array.from({ length: 5 }, () => coordinatorOnNewConnection()));
    const results = await Promise.all(coordinators.map((c) => c.reserve({ kind: 'tcsa_offer', reference: pub }, customer)));
    const refs = new Set(results.map((r) => (r.mode === 'reserved' ? r.reservationRef : 'none')));
    expect(refs.size).toBe(1); expect(refs.has('none')).toBe(false);
    expect(results.filter((r) => r.mode === 'reserved' && !r.replay)).toHaveLength(1);
    expect(await tickets(pub)).toBe(1);
    const again = await (await coordinatorOnNewConnection()).reserve({ kind: 'tcsa_offer', reference: pub }, customer);
    expect(again).toMatchObject({ mode: 'reserved', replay: true });
    expect(await tickets(pub)).toBe(1);
  });

  it('expiry and eligibility: a window that has not opened or has closed, a non-member and an unknown offer reserve nothing', async () => {
    const future = await offer(5, 1, { starts: Date.now() + 5 * day, ends: Date.now() + 9 * day });
    const past = await offer(5, 1, { starts: Date.now() - 9 * day, ends: Date.now() - day });
    const open = await offer(5, 1, { starts: Date.now() - day, ends: Date.now() + 30 * day });
    const c = await coordinatorOnNewConnection(); const m = await member();
    expect(await c.reserve({ kind: 'tcsa_offer', reference: future }, m)).toEqual({ mode: 'unavailable', reserved: false, reason: 'not_open' });
    expect(await c.reserve({ kind: 'tcsa_offer', reference: past }, m)).toEqual({ mode: 'unavailable', reserved: false, reason: 'expired' });
    const outsider = (await admin.query("INSERT INTO customers (status, phone) VALUES ('active', $1) RETURNING id", [`+1543${Math.floor(Math.random() * 9e9 + 1e9)}`])).rows[0].id as string;
    expect(await c.reserve({ kind: 'tcsa_offer', reference: open }, outsider)).toEqual({ mode: 'unavailable', reserved: false, reason: 'not_eligible' });
    expect(await c.reserve({ kind: 'tcsa_offer', reference: randomUUID() }, m)).toEqual({ mode: 'unavailable', reserved: false, reason: 'not_found' });
    expect(await c.reserve({ kind: 'tcsa_offer', reference: 'not-a-uuid' }, m)).toEqual({ mode: 'unavailable', reserved: false, reason: 'not_found' });
    for (const pub of [future, past, open]) expect(await tickets(pub)).toBe(0);
  });

  it('a reservation ends with the offer: after the window closes the same customer is told expired, not handed another unit', async () => {
    const pub = await offer(5, 1, { starts: Date.now() - day, ends: Date.now() + 2 * day });
    const m = await member();
    const reserved = await (await coordinatorOnNewConnection()).reserve({ kind: 'tcsa_offer', reference: pub }, m);
    expect(reserved).toMatchObject({ mode: 'reserved', reserved: true });
    if (reserved.mode === 'reserved') expect(reserved.expiresAt?.getTime()).toBeGreaterThan(Date.now());
    const later = await (await coordinatorOnNewConnection(true, () => new Date(Date.now() + 3 * day))).reserve({ kind: 'tcsa_offer', reference: pub }, m);
    expect(later).toEqual({ mode: 'unavailable', reserved: false, reason: 'expired' });
    expect(await tickets(pub)).toBe(1);
  });

  it('control off => nothing is reserved; unsupported origin => redirect that promises nothing', async () => {
    const pub = await offer(5, 1, { starts: Date.now() - day, ends: Date.now() + 30 * day });
    const m = await member();
    expect(await (await coordinatorOnNewConnection(false)).reserve({ kind: 'tcsa_offer', reference: pub }, m)).toEqual({ mode: 'disabled', reserved: false });
    expect(await (await coordinatorOnNewConnection()).reserve({ kind: 'external_site', reference: 'https://example.test' }, m)).toMatchObject({ mode: 'redirect', reserved: false, promise: 'none' });
    expect(await tickets(pub)).toBe(0);
  });

  /** HFR-12-R01D: availability and the atomic claim use ONE capacity rule (`countIssuedTickets`): a unit is consumed when a ticket is issued, in ANY state. */
  describe('capacity states agree between the availability check and the atomic claim', () => {
    const setState = (pub: string, state: string) => admin.query("UPDATE tcsa_tickets SET state = $2, activated_at = CASE WHEN $2 = 'active' THEN now() ELSE activated_at END WHERE publication_id = $1", [pub, state]);

    it.each(['claimed', 'active', 'expired', 'revoked'])('a ticket that is %s still consumes its unit: the next customer is told sold_out and nothing is issued', async (state) => {
      const pub = await offer(1, 1, { starts: Date.now() - day, ends: Date.now() + 30 * day });
      const first = await member(); const second = await member();
      expect(await (await coordinatorOnNewConnection()).reserve({ kind: 'tcsa_offer', reference: pub }, first)).toMatchObject({ mode: 'reserved' });
      await setState(pub, state);
      const port = new TcsaDropOriginPort(buildDb(await connect()));
      expect(await port.availability(pub, second)).toEqual({ open: false, reason: 'sold_out' });
      expect(await (await coordinatorOnNewConnection()).reserve({ kind: 'tcsa_offer', reference: pub }, second)).toEqual({ mode: 'unavailable', reserved: false, reason: 'sold_out' });
      expect(await tickets(pub)).toBe(1);
    });

    it('cancelling (deleting nothing) does not recover capacity, and the customer whose ticket ended is not handed a second unit of an exhausted offer', async () => {
      const pub = await offer(1, 1, { starts: Date.now() - day, ends: Date.now() + 30 * day });
      const holder = await member();
      await (await coordinatorOnNewConnection()).reserve({ kind: 'tcsa_offer', reference: pub }, holder);
      await setState(pub, 'revoked');
      expect(await (await coordinatorOnNewConnection()).reserve({ kind: 'tcsa_offer', reference: pub }, holder)).toEqual({ mode: 'unavailable', reserved: false, reason: 'sold_out' });
      expect(await tickets(pub)).toBe(1);
    });

    it('with units left, a customer whose earlier ticket expired may reserve again (the per-customer limit counts held tickets only), and availability said so first', async () => {
      const pub = await offer(3, 1, { starts: Date.now() - day, ends: Date.now() + 30 * day });
      const m = await member();
      await (await coordinatorOnNewConnection()).reserve({ kind: 'tcsa_offer', reference: pub }, m);
      await setState(pub, 'expired');
      const port = new TcsaDropOriginPort(buildDb(await connect()));
      expect(await port.availability(pub, m)).toMatchObject({ open: true, remaining: 2 });
      expect(await (await coordinatorOnNewConnection()).reserve({ kind: 'tcsa_offer', reference: pub }, m)).toMatchObject({ mode: 'reserved', replay: false });
      expect(await tickets(pub)).toBe(2);
    });

    it('the last unit: 10 customers race for 1 remaining unit, duplicated requests included -> exactly one new ticket, availability never over-reports', async () => {
      const pub = await offer(2, 1, { starts: Date.now() - day, ends: Date.now() + 30 * day });
      const early = await member();
      await (await coordinatorOnNewConnection()).reserve({ kind: 'tcsa_offer', reference: pub }, early);
      const ids = await Promise.all(Array.from({ length: 10 }, () => member()));
      // every request (duplicates included) has its OWN connection: one pg client cannot interleave two transactions
      const calls = await Promise.all([...ids, ...ids].map(async (id) => ({ id, c: await coordinatorOnNewConnection() })));
      const results = await Promise.all(calls.map((r) => r.c.reserve({ kind: 'tcsa_offer', reference: pub }, r.id)));
      expect(results.filter((r) => r.mode === 'reserved' && !r.replay)).toHaveLength(1);
      expect(results.every((r) => r.mode === 'reserved' || (r.mode === 'unavailable' && r.reason === 'sold_out'))).toBe(true);
      expect(await tickets(pub)).toBe(2);
    });
  });
});
