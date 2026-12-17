import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import type { Bindings } from '../../src/config/env';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { errorHandler } from '../../src/lib/error-handler';
import { RoleProvisioningService } from '../../src/rbac/role-provisioning.service';
import { signAccessToken } from '../../src/auth/jwt';
import { partnerConsentRoutes, PARTNER_TERMS_V1 } from '../../src/partner-credits/partner-consent.routes';

const url = process.env.DATABASE_URL;
const runtimeUrl = process.env.APP_RUNTIME_DATABASE_URL ?? url;
const local = (value: string | undefined) => !!value && ['localhost','127.0.0.1','[::1]'].includes(new URL(value).hostname);
const secret = 'pca-01-fixture-only';
const app = new Hono<{ Bindings: Bindings }>();
app.route('/api/v1/partner-credits/consent', partnerConsentRoutes);
app.onError(errorHandler);

async function get(path: string, token?: string, businessId?: string, branchId?: string) {
  const pending: Promise<unknown>[] = [];
  const headers = new Headers();
  if (token) headers.set('Authorization', 'Bearer ' + token);
  if (businessId) headers.set('X-Business-Id', businessId);
  if (branchId) headers.set('X-Branch-Id', branchId);
  const env = { HYPERDRIVE: { connectionString: runtimeUrl }, JWT_ACCESS_SECRET: secret } as unknown as Bindings;
  const res = await app.request('/api/v1/partner-credits/consent/' + path, { headers }, env,
    { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => {}, props: {} });
  await Promise.all(pending);
  const json = await res.json() as { data?: unknown };
  return { status: res.status, data: json.data, cache: res.headers.get('cache-control') };
}

describe.skipIf(!local(url) || !local(runtimeUrl))('PCA-01 own-business partner status, disposable loopback PostgreSQL', () => {
  let client: Client;
  let ownerId: string, ownerToken: string, adminToken: string, otherToken: string, biz: string, otherBiz: string, branch: string;
  const tag = randomUUID();
  const acceptedAt = '2026-12-01T12:00:00.000Z';
  const effectiveAt = '2026-12-02T12:00:00.000Z';
  beforeAll(async () => {
    client = new Client({ connectionString: url });
    await client.connect();
    const repos = createRepositories(buildDb(client));
    const createUser = async (name: string) => {
      const user = await repos.users.create({ email: 'pca-' + name + '-' + tag + '@example.test', fullName: name, passwordHash: 'fixture', status: 'active' });
      return { id: user.id, token: await signAccessToken(user.id, secret) };
    };
    const owner = await createUser('owner'), admin = await createUser('admin'), other = await createUser('other');
    ownerId = owner.id; ownerToken = owner.token; adminToken = admin.token; otherToken = other.token;
    biz = (await repos.businesses.create({ name: 'PCA fixture', slug: 'pca-' + tag, createdBy: ownerId })).id;
    otherBiz = (await repos.businesses.create({ name: 'Other fixture', slug: 'other-' + tag, createdBy: other.id })).id;
    const provision = new RoleProvisioningService(repos);
    const roles = await provision.seedDefaultRoles(biz, ownerId);
    const otherRoles = await provision.seedDefaultRoles(otherBiz, other.id);
    await repos.userBusinessRoles.grant({ businessId: biz, userId: ownerId, roleId: roles.Owner, branchId: null, createdBy: ownerId });
    await repos.userBusinessRoles.grant({ businessId: biz, userId: admin.id, roleId: roles.Admin, branchId: null, createdBy: ownerId });
    await repos.userBusinessRoles.grant({ businessId: otherBiz, userId: other.id, roleId: otherRoles.Owner, branchId: null, createdBy: other.id });
    branch = (await repos.branches.create({ businessId: biz, name: 'Fixture branch', slug: 'pca-branch-' + tag })).id;
    // Synthetic historical enrollment only. No policy activation, credit grant, or consent bypass in an application endpoint.
    await client.query("INSERT INTO partner_program_enrollments(business_id,status,policy_version,accepted_by_user_id,accepted_at,effective_at) VALUES($1,'active','PC-ECON/1',$2,$3,$4)",
      [biz, ownerId, acceptedAt, effectiveAt]);
  });
  afterAll(async () => { await client?.end(); });
  it('exposes a deliberate absence separately from an existing enrollment, without actor IDs or balances', async () => {
    const actual = await get('status', ownerToken, biz);
    expect(actual.status).toBe(200);
    expect(actual.cache).toBe('private, no-store');
    expect(actual.data).toEqual({ businessId: biz, enrollment: { status: 'active', policyVersion: 'PC-ECON/1', acceptedAt, effectiveAt, suspendedAt: null } });
    expect((await get('status', otherToken, otherBiz)).data).toEqual({ businessId: otherBiz, enrollment: null });
  });
  it('requires direct business-wide billing management and refuses foreign business context', async () => {
    expect((await get('status')).status).toBe(401);
    expect((await get('status', adminToken, biz)).status).toBe(403);
    expect((await get('status', otherToken, biz)).status).toBe(403);
    expect((await get('status', ownerToken, biz, branch)).status).toBe(403);
  });
  it('preserves the exact original terms and digest, independent of enrollment', async () => {
    const actual = await get('terms', ownerToken, biz);
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(PARTNER_TERMS_V1))),
      b => b.toString(16).padStart(2,'0')).join('');
    expect(actual.status).toBe(200);
    expect(actual.data).toEqual({ policyVersion: 'PC-ECON/1', terms: PARTNER_TERMS_V1, termsDigest: digest });
  });
});
