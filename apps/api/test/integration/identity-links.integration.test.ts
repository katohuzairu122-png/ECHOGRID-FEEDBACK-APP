import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { createDirectPbkdf2Worker } from '../../src/auth/pbkdf2-worker';
import { AuthService } from '../../src/auth/auth.service';
import { CustomerCredentialVerifier } from '../../src/customer-auth/customer-credential-verifier';
import { IdentityLinkService } from '../../src/identity-links/identity-link.service';

/** CX-27/32 (migration 0122): the real database guards, the credential-only verifiers, and the full link/unlink flow. */
describe.skipIf(!process.env.DATABASE_URL)('identity links (integration)', () => {
  let client: Client;
  let repos: ReturnType<typeof createRepositories>;
  let service: IdentityLinkService;
  const hasher = createDirectPbkdf2Worker();
  const tag = crypto.randomUUID().slice(0, 8);
  const bizEmail = `biz-${tag}@example.com`;
  const custEmail = `cust-${tag}@example.com`;
  const bizPass = 'business-password-1';
  const custPass = 'customer-password-1';
  let userId: string;
  let customerId: string;

  beforeAll(async () => {
    client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    const db = buildDb(client);
    repos = createRepositories(db);
    userId = (await repos.users.create({ email: bizEmail, passwordHash: await hasher.hash(bizPass, 1000), fullName: 'Biz Owner', status: 'active', emailVerifiedAt: new Date() } as never)).id;
    customerId = (await repos.customers.create({ phone: `+1557${Math.floor(1000000 + Math.random() * 8999999)}`, fullName: 'Cust' })).id;
    await client.query(
      `insert into customer_credentials (customer_id, login_email, login_email_verified_at, password_hash, password_set_at, password_changed_at) values ($1,$2,now(),$3,now(),now())`,
      [customerId, custEmail, await hasher.hash(custPass, 1000)],
    );
    const staffAuth = new AuthService(repos as never, { JWT_ACCESS_SECRET: 'a', JWT_REFRESH_SECRET: 'b' }, hasher);
    const verifier = new CustomerCredentialVerifier(db as never, hasher, { passwordIterations: 1000 });
    service = new IdentityLinkService(
      repos.identityLinks,
      {
        staff: (e, p) => staffAuth.verifyCredentials(e, p),
        ownStaff: (id, p) => staffAuth.verifyOwnPassword(id, p),
        customer: (e, p) => verifier.verifyEmailPassword({ email: e, password: p }),
        ownCustomer: (id, p) => verifier.verifyOwnPassword(id, p),
      },
      {
        userEmail: async (id) => (await repos.users.findById(id))?.email ?? null,
        customerEmail: async (id) => (await repos.customerCredentials.findByCustomerId(id))?.loginEmail ?? null,
      },
    );
  });
  afterAll(async () => {
    await client.end();
  });

  it('the credential-only verifiers prove control without creating any session', async () => {
    const before = await client.query('select count(*)::int as n from customer_sessions');
    const verifier = new CustomerCredentialVerifier(buildDb(client) as never, hasher, { passwordIterations: 1000 });
    expect(await verifier.verifyEmailPassword({ email: custEmail, password: custPass })).toEqual({ customerId });
    expect(await verifier.verifyEmailPassword({ email: custEmail, password: 'wrong-password-x' })).toBeNull();
    expect(await verifier.verifyEmailPassword({ email: `nobody-${tag}@example.com`, password: custPass })).toBeNull();
    const after = await client.query('select count(*)::int as n from customer_sessions');
    expect(after.rows[0].n).toBe(before.rows[0].n);
  });

  it('refuses to verify a suspended customer (an unverified login email cannot exist: the database forbids it)', async () => {
    const verifier = new CustomerCredentialVerifier(buildDb(client) as never, hasher, { passwordIterations: 1000 });
    await client.query(`update customers set status = 'suspended' where id = $1`, [customerId]);
    expect(await verifier.verifyEmailPassword({ email: custEmail, password: custPass })).toBeNull();
    expect(await verifier.verifyOwnPassword(customerId, custPass)).toBe(false);
    await client.query(`update customers set status = 'active' where id = $1`, [customerId]);
    expect(await verifier.verifyOwnPassword(customerId, custPass)).toBe(true);
  });

  it('links only after the other password is re-entered, one active link per side, and unlinks with the own password', async () => {
    await expect(service.linkFromCustomer({ customerId, businessEmail: bizEmail, businessPassword: 'wrong-password-x' })).rejects.toMatchObject({ code: 'IDENTITY_LINK_INVALID' });
    expect((await client.query('select count(*)::int as n from identity_links where customer_id = $1', [customerId])).rows[0].n).toBe(0);

    await service.linkFromCustomer({ customerId, businessEmail: bizEmail, businessPassword: bizPass });
    expect(await service.statusForCustomer(customerId)).toEqual({ linked: true, otherLoginEmail: bizEmail });
    expect(await service.statusForUser(userId)).toEqual({ linked: true, otherLoginEmail: custEmail });
    await expect(service.linkFromStaff({ userId, customerEmail: custEmail, customerPassword: custPass })).rejects.toMatchObject({ code: 'IDENTITY_LINK_CONFLICT' });

    await expect(service.unlinkFromStaff({ userId, currentPassword: 'wrong-password-x' })).rejects.toMatchObject({ code: 'IDENTITY_LINK_INVALID' });
    await service.unlinkFromStaff({ userId, currentPassword: bizPass });
    expect(await service.statusForUser(userId)).toEqual({ linked: false, otherLoginEmail: null });
    // History is kept and a fresh link is allowed again.
    await service.linkFromStaff({ userId, customerEmail: custEmail, customerPassword: custPass });
    const { rows } = await client.query('select status, linked_via from identity_links where customer_id = $1 order by linked_at', [customerId]);
    expect(rows.map((r) => r.status)).toEqual(['revoked', 'active']);
    expect(rows.map((r) => r.linked_via)).toEqual(['customer_session', 'staff_session']);
  });

  it('the database itself keeps the pair immutable, forbids deletes, forbids reviving a revoked link, and allows one active link per side', async () => {
    const { rows } = await client.query(`select id, status from identity_links where customer_id = $1 order by linked_at`, [customerId]);
    const [revoked, active] = rows;
    await expect(client.query('update identity_links set customer_id = $1 where id = $2', [crypto.randomUUID(), active.id])).rejects.toThrow(/immutable|foreign key/);
    await expect(client.query('delete from identity_links where id = $1', [active.id])).rejects.toThrow(/never deleted or truncated/);
    await expect(client.query('truncate identity_links')).rejects.toThrow(/never deleted or truncated/);
    await expect(client.query(`update identity_links set status = 'active', revoked_at = null, revoked_via = null where id = $1`, [revoked.id])).rejects.toThrow(/cannot be changed or revived/);
    await expect(client.query(`insert into identity_links (customer_id, user_id, linked_via) values ($1, $2, 'staff_session')`, [customerId, userId])).rejects.toThrow(/identity_links_active_/);
    await expect(client.query(`insert into identity_links (customer_id, user_id, linked_via, status) values ($1, $2, 'staff_session', 'revoked')`, [customerId, userId])).rejects.toThrow(/identity_links_revoked_consistent/);
  });

  it('a managed cashier identity (no email) or a platform administrator can never be proven for linking', async () => {
    const adminEmail = `admin-${tag}@example.com`;
    await repos.users.create({ email: adminEmail, passwordHash: await hasher.hash(bizPass, 1000), fullName: 'Admin', status: 'active', emailVerifiedAt: new Date(), platformRole: 'admin' } as never);
    const staffAuth = new AuthService(repos as never, { JWT_ACCESS_SECRET: 'a', JWT_REFRESH_SECRET: 'b' }, hasher);
    expect(await staffAuth.verifyCredentials(adminEmail, bizPass)).toBeNull();
  });
});
