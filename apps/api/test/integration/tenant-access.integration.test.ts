import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { RoleProvisioningService } from '../../src/rbac/role-provisioning.service';
import { Hono } from 'hono';
import type { Bindings } from '../../src/config/env';
import { errorHandler } from '../../src/lib/error-handler';
import { requestDbScope } from '../../src/middleware/request-db';
import { businessRoutes } from '../../src/businesses/business.routes';
import { signAccessToken } from '../../src/auth/jwt';

/**
 * TPAS-B: the single-round-trip TenantAccessRepository.resolve must decide EXACTLY what the four reference reads decide, in every shape of
 * access that matters to tenant isolation. Real PostgreSQL via DATABASE_URL (a disposable local database), not mocked: the predicates are
 * the thing under test.
 */
describe.skipIf(!process.env.DATABASE_URL)('TenantAccessRepository equals the four reference reads (integration)', () => {
  let client: Client;
  let repos: ReturnType<typeof createRepositories>;
  const tag = randomUUID().slice(0, 8);
  let bizA: string, bizB: string, suspended: string, branchA1: string, branchA2: string, branchB1: string;
  let owner: string, branchStaff: string, outsider: string, removed: string;

  const reference = async (userId: string, businessId: string, branchId?: string) => {
    const membership = await repos.userBusinessRoles.listForUserAtBusiness(userId, businessId);
    const business = await repos.businesses.findById(businessId);
    const branch = branchId ? Boolean(await repos.branches.findById(branchId, businessId)) : undefined;
    const keys = await repos.permissions.findEffectiveKeys(userId, businessId, branchId);
    return { membership: membership.map((m) => m.branchId).sort(), businessStatus: business?.status, branchFound: branch, keys: [...keys].sort() };
  };
  const combined = async (userId: string, businessId: string, branchId?: string) => {
    const r = await repos.tenantAccess.resolve(userId, businessId, branchId);
    return { membership: r.membership.map((m) => m.branchId).sort(), businessStatus: r.businessStatus, branchFound: r.branchFound, keys: [...r.permissionKeys].sort() };
  };

  beforeAll(async () => {
    client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    repos = createRepositories(buildDb(client));
    const user = async (label: string) => (await repos.users.create({ email: `ta-${label}-${tag}@example.test`, passwordHash: 'fixture', fullName: label, status: 'active' })).id;
    owner = await user('owner'); branchStaff = await user('branch'); outsider = await user('outsider'); removed = await user('removed');
    const biz = async (label: string, by: string) => (await repos.businesses.create({ name: `TA ${label} ${tag}`, slug: `ta-${label}-${tag}`, createdBy: by })).id;
    bizA = await biz('a', owner); bizB = await biz('b', outsider); suspended = await biz('s', owner);
    await client.query(`update businesses set status = 'suspended' where id = $1`, [suspended]);
    branchA1 = (await repos.branches.create({ businessId: bizA, name: 'A1', slug: `ta-a1-${tag}` })).id;
    branchA2 = (await repos.branches.create({ businessId: bizA, name: 'A2', slug: `ta-a2-${tag}` })).id;
    branchB1 = (await repos.branches.create({ businessId: bizB, name: 'B1', slug: `ta-b1-${tag}` })).id;
    const provisioning = new RoleProvisioningService(repos);
    const rolesA = await provisioning.seedDefaultRoles(bizA, owner);
    const rolesS = await provisioning.seedDefaultRoles(suspended, owner);
    const rolesB = await provisioning.seedDefaultRoles(bizB, outsider);
    await repos.userBusinessRoles.grant({ businessId: bizA, userId: owner, roleId: rolesA.Owner, branchId: null, createdBy: owner });
    await repos.userBusinessRoles.grant({ businessId: bizA, userId: branchStaff, roleId: rolesA.Manager, branchId: branchA1, createdBy: owner });
    await repos.userBusinessRoles.grant({ businessId: suspended, userId: owner, roleId: rolesS.Owner, branchId: null, createdBy: owner });
    await repos.userBusinessRoles.grant({ businessId: bizB, userId: outsider, roleId: rolesB.Owner, branchId: null, createdBy: outsider });
    const grant = await repos.userBusinessRoles.grant({ businessId: bizA, userId: removed, roleId: rolesA.Manager, branchId: null, createdBy: owner });
    await client.query(`update user_business_roles set deleted_at = now() where id = $1`, [grant.id]);
  });
  afterAll(async () => { await client?.end(); });

  it('matches for a business-wide owner, with and without a branch, and for a foreign-tenant branch', async () => {
    for (const branch of [undefined, branchA1, branchA2, branchB1]) expect(await combined(owner, bizA, branch)).toEqual(await reference(owner, bizA, branch));
    expect((await combined(owner, bizA, branchB1)).branchFound).toBe(false); // a branch of ANOTHER tenant is never found
    expect((await combined(owner, bizA)).keys.length).toBeGreaterThan(0);
  });
  it('matches for a branch-scoped member: own branch, other branch, and no branch', async () => {
    for (const branch of [undefined, branchA1, branchA2]) expect(await combined(branchStaff, bizA, branch)).toEqual(await reference(branchStaff, bizA, branch));
    expect((await combined(branchStaff, bizA)).keys).toEqual([]); // no branch context, no business-wide grant: nothing effective
  });
  it('matches for a non-member, a member of another business, a removed grant and a suspended business', async () => {
    for (const [user, business] of [[outsider, bizA], [owner, bizB], [removed, bizA], [owner, suspended], [owner, randomUUID()]] as const) {
      expect(await combined(user, business)).toEqual(await reference(user, business));
    }
    expect((await combined(outsider, bizA)).membership).toEqual([]);
    expect((await combined(removed, bizA)).membership).toEqual([]);
    expect((await combined(owner, suspended)).businessStatus).toBe('suspended');
    expect((await combined(owner, randomUUID())).businessStatus).toBeUndefined();
  });

  it('through the real middleware chain with the shared request connection: members get their own permissions, everyone else is refused, nothing leaks between requests', async () => {
    const secret = 'tenant-access-test-secret';
    const app = new Hono<{ Bindings: Bindings }>();
    app.use('/api/v1/*', requestDbScope);
    app.route('/api/v1/businesses', businessRoutes);
    app.onError(errorHandler);
    const call = async (userId: string, businessId: string, branchId?: string) => {
      const pending: Promise<unknown>[] = [];
      const env = { HYPERDRIVE: { connectionString: process.env.DATABASE_URL }, JWT_ACCESS_SECRET: secret, API_RATE_LIMITER: { limit: async () => ({ success: true }) } } as unknown as Bindings;
      const headers: Record<string, string> = { Authorization: `Bearer ${await signAccessToken(userId, secret)}`, 'X-Business-Id': businessId };
      if (branchId) headers['X-Branch-Id'] = branchId;
      const res = await app.request('/api/v1/businesses/me', { headers }, env, { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => {}, props: {} });
      const json = (await res.json()) as { data?: { businessId: string; permissions: string[] }; error?: { code: string } };
      await Promise.all(pending);
      return { status: res.status, json };
    };
    const own = await call(owner, bizA);
    expect(own.status).toBe(200);
    expect(own.json.data?.businessId).toBe(bizA);
    expect(own.json.data?.permissions.length).toBeGreaterThan(0);
    // the same process, straight after: another user, another business, a foreign branch, a removed grant, a suspended business
    expect((await call(outsider, bizA)).json.error?.code).toBe('NOT_A_MEMBER');
    expect((await call(owner, bizB)).json.error?.code).toBe('NOT_A_MEMBER');
    expect((await call(removed, bizA)).json.error?.code).toBe('NOT_A_MEMBER');
    expect((await call(owner, bizA, branchB1)).json.error?.code).toBe('BRANCH_ACCESS_DENIED');
    expect((await call(branchStaff, bizA)).json.error?.code).toBe('BRANCH_CONTEXT_REQUIRED');
    expect((await call(branchStaff, bizA, branchA2)).json.error?.code).toBe('BRANCH_ACCESS_DENIED');
    expect((await call(branchStaff, bizA, branchA1)).status).toBe(200);
    expect((await call(owner, suspended)).json.error?.code).toBe('BUSINESS_NOT_ACTIVE');
    expect((await call(owner, bizA)).json.data?.permissions).toEqual(own.json.data?.permissions);
  });
});
