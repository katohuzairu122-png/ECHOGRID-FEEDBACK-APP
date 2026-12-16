import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import app from '../../src/index';
import { CONTROL_KEYS } from '../../src/platform/config-registry';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { RoleProvisioningService } from '../../src/rbac/role-provisioning.service';
import { signAccessToken } from '../../src/auth/jwt';
import type { Bindings } from '../../src/config/env';

/**
 * PCC-OD-03 E-2 extension (batch 9): role-by-role authorization against the REAL permission SQL and the REAL default roles, over HTTP.
 * Covers insufficient permission, a cashier-level (Staff) account attempting owner operations, a branch-scoped manager outside scope, a foreign
 * business, a revoked grant, ownership protection and the re-authentication requirement. Disposable database only.
 *
 * Reading the result: a request that PASSES authorization reaches body validation (400/422) or the re-auth gate (403 REAUTH_REQUIRED); a request that
 * is refused by authorization answers 401/403/404. Nothing here sends a valid body, so no route executes its action.
 */
const databaseUrl = process.env.DATABASE_URL;
const SECRET = 'e2-matrix-access-secret';
const OPEN = { ENVIRONMENT: 'development', ...Object.fromEntries(CONTROL_KEYS.map((k) => [k, 'true'])) };
const limiters = Object.fromEntries(['API_RATE_LIMITER', 'AUTH_RATE_LIMITER', 'CUSTOMER_API_RATE_LIMITER', 'FOLLOWUP_QUESTION_RATE_LIMITER', 'LOOKUP_RATE_LIMITER', 'OTP_RATE_LIMITER', 'PUBLIC_RATE_LIMITER'].map((k) => [k, { limit: async () => ({ success: true }) }]));
const NIL = '00000000-0000-4000-8000-000000000000';

describe.skipIf(!databaseUrl)('E-2 role-by-role authorization matrix', () => {
  let admin: Client; let repos: ReturnType<typeof createRepositories>;
  let businessA: string; let businessB: string; let branchA1: string; let branchA2: string;
  const roles: Record<'Owner' | 'Admin' | 'Manager' | 'Staff', string> = { Owner: '', Admin: '', Manager: '', Staff: '' };
  const tokens: Record<string, string> = {}; const ids: Record<string, string> = {};
  const grants: Record<string, string> = {};

  const call = async (who: string, method: string, path: string, opts: { business?: string | undefined; branch?: string | undefined; body?: unknown; headers?: Record<string, string> } = {}) => {
    const res = await app.fetch(new Request(`https://api.test${path}`, {
      method,
      headers: { authorization: `Bearer ${tokens[who]}`, 'x-business-id': opts.business ?? businessA, ...(opts.branch ? { 'x-branch-id': opts.branch } : {}), 'content-type': 'application/json', ...opts.headers },
      ...(method === 'GET' ? {} : { body: JSON.stringify(opts.body ?? {}) }),
    }), { HYPERDRIVE: { connectionString: databaseUrl }, JWT_ACCESS_SECRET: SECRET, ...limiters, ...OPEN } as unknown as Bindings, { waitUntil() {}, passThroughOnException() {}, props: {} } as never);
    const json = (await res.json().catch(() => ({}))) as { error?: { code?: string }; code?: string };
    return { status: res.status, code: json.error?.code ?? json.code };
  };
  // A 404 for the (deliberately non-existent) grant id is a lookup AFTER authorization passed; REAUTH_REQUIRED is the re-authentication gate AFTER the role check.
const PAST_AUTHORIZATION = new Set(['REAUTH_REQUIRED', 'TEAM_GRANT_NOT_FOUND', 'CASHIER_ACCOUNT_NOT_FOUND']);
  const passesAuthorization = (r: { status: number; code?: string | undefined }) => ![401, 403, 404].includes(r.status) || PAST_AUTHORIZATION.has(r.code ?? '');

  const newUser = async (name: string) => {
    const u = await repos.users.create({ email: `e2m-${name}-${randomUUID()}@example.test`, passwordHash: 'x', fullName: name, status: 'active' });
    ids[name] = u.id; tokens[name] = await signAccessToken(u.id, SECRET); return u.id;
  };
  const grant = async (name: string, role: keyof typeof roles, businessId: string, branchId: string | null = null) => {
    const g = await repos.userBusinessRoles.grant({ userId: ids[name]!, businessId, branchId, roleId: roles[role], createdBy: ids.founder! });
    grants[name] = g.id; return g;
  };

  beforeAll(async () => {
    admin = new Client({ connectionString: databaseUrl }); await admin.connect();
    repos = createRepositories(buildDb(admin));
    await newUser('founder');
    businessA = (await repos.businesses.create({ name: 'E2M A', slug: `e2m-a-${randomUUID()}` })).id;
    businessB = (await repos.businesses.create({ name: 'E2M B', slug: `e2m-b-${randomUUID()}` })).id;
    branchA1 = (await repos.branches.create({ businessId: businessA, name: 'A1', slug: 'a1' })).id;
    branchA2 = (await repos.branches.create({ businessId: businessA, name: 'A2', slug: 'a2' })).id;
    const seeded = (await new RoleProvisioningService(repos).seedDefaultRoles(businessA, ids.founder!)) as typeof roles;
    Object.assign(roles, seeded);
    await new RoleProvisioningService(repos).seedDefaultRoles(businessB, ids.founder!);
    for (const n of ['owner', 'admin', 'manager', 'managerA1', 'staff', 'revoked', 'ownerB', 'second']) await newUser(n);
    await grant('owner', 'Owner', businessA);
    await grant('second', 'Owner', businessA);
    await grant('admin', 'Admin', businessA);
    await grant('manager', 'Manager', businessA);
    await grant('managerA1', 'Manager', businessA, branchA1);
    await grant('staff', 'Staff', businessA);
    const revoked = await grant('revoked', 'Owner', businessA);
    await repos.userBusinessRoles.revoke(revoked.id, ids.founder!);
    // ownerB holds Owner in business B only: roles are seeded per business, so look B's Owner role up.
    const rolesB = await repos.roles.listByBusiness(businessB);
    await repos.userBusinessRoles.grant({ userId: ids.ownerB!, businessId: businessB, branchId: null, roleId: rolesB.find((r) => r.name === 'Owner')!.id, createdBy: ids.founder! });
  });
  afterAll(async () => { await admin.end(); });

  // [label, method, path, body, roles that pass authorization]
  const MATRIX: ReadonlyArray<readonly [string, string, string, string[]]> = [
    ['invite a team member (team:invite)', 'POST', '/api/v1/team/invitations', ['owner', 'second', 'admin']],
    ['change a member role (roles:manage)', 'PATCH', `/api/v1/team/members/${NIL}`, ['owner', 'second', 'admin']],
    ['remove a member (team:remove)', 'DELETE', `/api/v1/team/members/${NIL}`, ['owner', 'second', 'admin']],
    ['cashier re-authentication (cashier:manage)', 'POST', '/api/v1/cashier-accounts/reauth', ['owner', 'second', 'admin']],
    ['create a cashier account (cashier:manage + fresh re-auth)', 'POST', '/api/v1/cashier-accounts', ['owner', 'second', 'admin']],
    ['rename a cashier (cashier:manage + fresh re-auth)', 'PATCH', `/api/v1/cashier-accounts/${NIL}/display-name`, ['owner', 'second', 'admin']],
    ['create a branch (branches:manage, business-wide)', 'POST', '/api/v1/branches', ['owner', 'second', 'admin', 'manager']],
  ];

  describe.each(MATRIX)('%s', (_label, method, path, allowed) => {
    for (const who of ['owner', 'second', 'admin', 'manager', 'managerA1', 'staff', 'revoked', 'ownerB']) {
      const expectPass = allowed.includes(who);
      it(`${who}: ${expectPass ? 'passes authorization' : 'is refused'}`, async () => {
        const r = await call(who, method, path);
        if (expectPass) expect(passesAuthorization(r), `${r.status} ${r.code}`).toBe(true);
        else expect([401, 403, 404], `${r.status} ${r.code}`).toContain(r.status);
        if (!expectPass) expect(PAST_AUTHORIZATION.has(r.code ?? ''), `${r.status} ${r.code}`).toBe(false); // refused on the role itself, not merely for lack of re-authentication or a missing record
      });
    }
  });

  it('re-authentication is required even for the owner: no proof, no cashier mutation', async () => {
    const r = await call('owner', 'POST', '/api/v1/cashier-accounts');
    expect(r.status).toBe(403); expect(r.code).toBe('REAUTH_REQUIRED');
    const forged = await call('owner', 'POST', '/api/v1/cashier-accounts', { headers: { 'x-reauth-proof': 'forged.proof.value' } });
    expect(forged.status).toBe(403); expect(forged.code).toBe('REAUTH_REQUIRED');
  });

  it('cashier-level (Staff) account cannot reach any owner operation, with or without a header naming a branch', async () => {
    for (const [, method, path] of MATRIX) for (const branch of [undefined, branchA1]) {
      const r = await call('staff', method, path, { branch });
      expect([401, 403, 404], `${method} ${path} ${r.status}`).toContain(r.status);
    }
  });

  it('a manager scoped to branch A1 is refused business-wide operations and any other branch', async () => {
    expect([401, 403, 404]).toContain((await call('managerA1', 'POST', '/api/v1/branches', { branch: branchA1 })).status);
    expect([401, 403, 404]).toContain((await call('managerA1', 'PATCH', `/api/v1/branches/${branchA2}`, { branch: branchA1 })).status);
    expect([401, 403, 404]).toContain((await call('managerA1', 'PATCH', `/api/v1/branches/${branchA2}`, { branch: branchA2 })).status);
    expect(passesAuthorization(await call('managerA1', 'PATCH', `/api/v1/branches/${branchA1}`, { branch: branchA1 }))).toBe(true);
  });

  it('a foreign business owner is refused on every row, and a request naming the foreign business with this business\'s grants is refused', async () => {
    for (const [, method, path] of MATRIX) {
      expect([401, 403, 404], `${method} ${path}`).toContain((await call('ownerB', method, path)).status);
      expect([401, 403, 404], `${method} ${path}`).toContain((await call('owner', method, path, { business: businessB })).status);
    }
  });

  it('a revoked grant stops working at once, and a missing or malformed token is refused', async () => {
    expect([401, 403, 404]).toContain((await call('revoked', 'POST', '/api/v1/team/invitations')).status);
    for (const authorization of ['', 'Bearer', 'Bearer not.a.token']) {
      const res = await app.fetch(new Request('https://api.test/api/v1/team/invitations', { method: 'POST', headers: { authorization, 'x-business-id': businessA, 'content-type': 'application/json' }, body: '{}' }),
        { HYPERDRIVE: { connectionString: databaseUrl }, JWT_ACCESS_SECRET: SECRET, ...limiters, ...OPEN } as unknown as Bindings, { waitUntil() {}, passThroughOnException() {}, props: {} } as never);
      expect(res.status).toBe(401);
    }
  });

  it('ownership: the last business-wide Owner cannot be demoted or removed, and a revoked grant cannot be replayed', async () => {
    // Make 'second' the only owner by revoking 'owner' via the API as 'second'.
    const removed = await call('second', 'DELETE', `/api/v1/team/members/${grants.owner}`);
    expect(removed.status).toBe(200);
    const replay = await call('second', 'DELETE', `/api/v1/team/members/${grants.owner}`);
    expect(replay.status).toBe(404); // the same grant cannot be revoked twice
    const lastRemoval = await call('second', 'DELETE', `/api/v1/team/members/${grants.second}`);
    expect(lastRemoval.status).toBe(409); expect(lastRemoval.code).toBe('LAST_OWNER');
    const demote = await call('second', 'PATCH', `/api/v1/team/members/${grants.second}`, { body: { roleId: roles.Manager } });
    expect(demote.status).toBe(409); expect(demote.code).toBe('LAST_OWNER');
    expect((await call('owner', 'POST', '/api/v1/team/invitations')).status).toBe(403); // the removed owner lost access immediately
  });

  it('an Admin cannot make themselves, or anyone, an Owner; cannot invite, change or remove an Owner; an Owner still can', async () => {
    const self = await call('admin', 'PATCH', `/api/v1/team/members/${grants.admin}`, { body: { roleId: roles.Owner } });
    expect(self.status).toBe(403); expect(self.code).toBe('OWNER_ROLE_RESTRICTED');
    const promoteOther = await call('admin', 'PATCH', `/api/v1/team/members/${grants.manager}`, { body: { roleId: roles.Owner } });
    expect(promoteOther.code).toBe('OWNER_ROLE_RESTRICTED');
    const invite = await call('admin', 'POST', '/api/v1/team/invitations', { body: { email: `e2m-inv-${randomUUID()}@example.test`, roleId: roles.Owner } });
    expect(invite.status).toBe(403); expect(invite.code).toBe('OWNER_ROLE_RESTRICTED');
    expect((await call('admin', 'PATCH', `/api/v1/team/members/${grants.second}`, { body: { roleId: roles.Manager } })).code).toBe('OWNER_ROLE_RESTRICTED');
    expect((await call('admin', 'DELETE', `/api/v1/team/members/${grants.second}`)).code).toBe('OWNER_ROLE_RESTRICTED');
    expect((await repos.userBusinessRoles.listForUserAtBusiness(ids.admin!, businessA)).map((g) => g.roleId)).toEqual([roles.Admin]);
    // The Admin keeps every non-Owner team power.
    expect((await call('admin', 'PATCH', `/api/v1/team/members/${grants.manager}`, { body: { roleId: roles.Staff } })).status).toBe(200);
    // An Owner can still appoint another Owner.
    expect((await call('second', 'PATCH', `/api/v1/team/members/${grants.staff}`, { body: { roleId: roles.Owner } })).status).toBe(200);
  });

  it('every authorized change touching the Owner role leaves audit evidence naming the actor, the roles and the Owner flag', async () => {
    const rows = (await admin.query(`select action, actor_user_id, metadata from audit_log where business_id = $1 and action in ('team.role_changed','team.access_revoked') order by created_at`, [businessA])).rows as Array<{ action: string; actor_user_id: string; metadata: { ownerRoleChange?: boolean; toRole?: string; fromRole?: string } }>;
    const ownerRows = rows.filter((r) => r.metadata?.ownerRoleChange === true);
    expect(ownerRows.length).toBeGreaterThanOrEqual(2);
    expect(ownerRows.some((r) => r.action === 'team.role_changed' && r.actor_user_id === ids.second && r.metadata.toRole === 'Owner')).toBe(true);
    expect(ownerRows.some((r) => r.action === 'team.access_revoked' && r.actor_user_id === ids.second)).toBe(true);
    // Refused attempts (the Admin's) wrote no success row.
    expect(rows.some((r) => r.actor_user_id === ids.admin && r.metadata?.ownerRoleChange === true)).toBe(false);
  });
});
