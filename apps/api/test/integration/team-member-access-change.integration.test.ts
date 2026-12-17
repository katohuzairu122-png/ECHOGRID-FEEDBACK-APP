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
 * TEAM-FIX-01: changing a member's access (PATCH /team/members/:grantId) must never leave the member without access and must answer a refusal with a
 * stable 4xx code. Disposable database only.
 */
const databaseUrl = process.env.DATABASE_URL;
const SECRET = 'team-access-change-secret';
const OPEN = { ENVIRONMENT: 'development', ...Object.fromEntries(CONTROL_KEYS.map((k) => [k, 'true'])) };
const limiters = Object.fromEntries(['API_RATE_LIMITER', 'AUTH_RATE_LIMITER', 'CUSTOMER_API_RATE_LIMITER', 'FOLLOWUP_QUESTION_RATE_LIMITER', 'LOOKUP_RATE_LIMITER', 'OTP_RATE_LIMITER', 'PUBLIC_RATE_LIMITER'].map((k) => [k, { limit: async () => ({ success: true }) }]));

describe.skipIf(!databaseUrl)('team member access change (integration)', () => {
  let db: Client; let repos: ReturnType<typeof createRepositories>;
  let business: string; let branch: string; let ownerToken: string; let ownerId: string; let memberId: string;
  const roles = { Owner: '', Admin: '', Manager: '', Staff: '' };

  const patch = async (grantId: string, body: unknown) => {
    const res = await app.fetch(new Request(`https://api.test/api/v1/team/members/${grantId}`, {
      method: 'PATCH', headers: { authorization: `Bearer ${ownerToken}`, 'x-business-id': business, 'content-type': 'application/json' }, body: JSON.stringify(body),
    }), { HYPERDRIVE: { connectionString: databaseUrl }, JWT_ACCESS_SECRET: SECRET, ...limiters, ...OPEN } as unknown as Bindings, { waitUntil() {}, passThroughOnException() {}, props: {} } as never);
    const json = (await res.json().catch(() => ({}))) as { error?: { code?: string } };
    return { status: res.status, code: json.error?.code };
  };
  const active = async () => (await repos.userBusinessRoles.listForUserAtBusiness(memberId, business)).map((g) => `${g.roleId}:${g.branchId ?? 'all'}`).sort();
  const user = async (name: string) => (await repos.users.create({ email: `tfx-${name}-${randomUUID()}@example.test`, passwordHash: 'x', fullName: name, status: 'active' })).id;

  beforeAll(async () => {
    db = new Client({ connectionString: databaseUrl }); await db.connect(); repos = createRepositories(buildDb(db));
    ownerId = await user('owner'); memberId = await user('member');
    ownerToken = await signAccessToken(ownerId, SECRET);
    business = (await repos.businesses.create({ name: 'TFX', slug: `tfx-${randomUUID()}` })).id;
    branch = (await repos.branches.create({ businessId: business, name: 'B1', slug: 'b1' })).id;
    Object.assign(roles, await new RoleProvisioningService(repos).seedDefaultRoles(business, ownerId));
    await repos.userBusinessRoles.grant({ userId: ownerId, businessId: business, branchId: null, roleId: roles.Owner, createdBy: ownerId });
  });
  afterAll(async () => { await db.end(); });

  it('changes a role, and an unchanged save succeeds without touching access', async () => {
    const g = await repos.userBusinessRoles.grant({ userId: memberId, businessId: business, branchId: null, roleId: roles.Staff, createdBy: ownerId });
    const changed = await patch(g.id, { roleId: roles.Manager });
    expect(changed.status).toBe(200);
    const [now] = await repos.userBusinessRoles.listForUserAtBusiness(memberId, business);
    const same = await patch(now!.id, { roleId: roles.Manager });
    expect(same.status).toBe(200);
    expect(await active()).toEqual([`${roles.Manager}:all`]);
  });

  it('refuses a change that duplicates another active grant with 409 and keeps the member\'s access intact', async () => {
    const extra = await repos.userBusinessRoles.grant({ userId: memberId, businessId: business, branchId: branch, roleId: roles.Manager, createdBy: ownerId });
    const before = await active();
    const r = await patch(extra.id, { roleId: roles.Manager, branchId: null });
    expect(r.status).toBe(409); expect(r.code).toBe('TEAM_GRANT_EXISTS');
    expect(await active()).toEqual(before);
  });
});
