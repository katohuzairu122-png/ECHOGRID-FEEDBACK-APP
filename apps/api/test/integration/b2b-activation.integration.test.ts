import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { Client } from 'pg';
import { createHash, randomUUID } from 'node:crypto';
import type { Bindings } from '../../src/config/env';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { RoleProvisioningService } from '../../src/rbac/role-provisioning.service';
import { errorHandler } from '../../src/lib/error-handler';
import { b2bRoutes } from '../../src/b2b/b2b.routes';
import { platformB2bRoutes } from '../../src/platform/b2b.routes';
import { signAccessToken } from '../../src/auth/jwt';
import { pbkdf2Hash } from '../../src/auth/password';
import { appDbOf } from '../helpers/runtime-db';

/**
 * B2B-ACTIVATION-01 (01J): operational acceptance of the activation path with two disposable synthetic businesses, over real HTTP
 * and real PostgreSQL. Draft -> submit -> independent review -> digest-confirmed activation (only while the control is on) ->
 * business acceptance -> platform enrollment queue -> enrollment that still refuses an unverified business.
 */
const databaseUrl = process.env.DATABASE_URL;
const SECRET = 'b2b-activation-secret';
const app = new Hono<{ Bindings: Bindings }>();
app.route('/api/v1/b2b', b2bRoutes);
app.route('/api/v1/platform/b2b', platformB2bRoutes);
app.onError(errorHandler);

type Call = { token: string; businessId?: string; method?: string; body?: unknown; activation?: boolean };
async function call(path: string, input: Call) {
  const pending: Promise<unknown>[] = [];
  const headers = new Headers({ Authorization: `Bearer ${input.token}` });
  if (input.businessId) headers.set('X-Business-Id', input.businessId);
  if (input.body !== undefined) headers.set('Content-Type', 'application/json');
  const env = {
    HYPERDRIVE: { connectionString: process.env.APP_RUNTIME_DATABASE_URL ?? databaseUrl },
    JWT_ACCESS_SECRET: SECRET,
    ...(input.activation ? { B2B_TERMS_ACTIVATION_ENABLED: 'true' } : {}),
    API_RATE_LIMITER: { limit: async () => ({ success: true }) },
  } as unknown as Bindings;
  const response = await app.request(
    `/api/v1${path}`,
    { method: input.method ?? 'GET', headers, ...(input.body === undefined ? {} : { body: JSON.stringify(input.body) }) },
    env,
    { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException: () => {}, props: {} },
  );
  await Promise.all(pending);
  const body = (await response.json().catch(() => ({ error: { code: 'NON_JSON_RESPONSE' } }))) as { data?: any; error?: { code: string } }; // eslint-disable-line @typescript-eslint/no-explicit-any
  return { status: response.status, cache: response.headers.get('cache-control'), body };
}

describe.skipIf(!databaseUrl)('B2B-ACTIVATION-01 operational acceptance (two synthetic businesses)', () => {
  let client: Client;
  const run = randomUUID().slice(0, 8);
  const version = `activation-it-${run}`;
  const termsText = `Synthetic Business Network participation terms for acceptance run ${run}. Not legal text.`;
  const digest = createHash('sha256').update(termsText).digest('hex');
  const ids = {} as { author: string; reviewer: string; ownerA: string; ownerB: string; bizA: string; bizB: string };
  const token: Record<string, string> = {};
  let previousActive: string | null = null;

  beforeAll(async () => {
    client = new Client({ connectionString: databaseUrl });
    await client.connect();
    const repos = createRepositories(appDbOf(buildDb(client)));
    const user = async (label: string, platformRole?: 'admin') =>
      (await repos.users.create({
        email: `b2b-activation-${label}-${run}@example.test`,
        fullName: label,
        passwordHash: await pbkdf2Hash('unused-password-1', 1000),
        status: 'active',
        ...(platformRole ? { platformRole } : {}),
      })).id;
    ids.author = await user('author', 'admin');
    ids.reviewer = await user('reviewer', 'admin');
    ids.ownerA = await user('owner-a');
    ids.ownerB = await user('owner-b');
    ids.bizA = (await repos.businesses.create({ name: 'Synthetic supplier A', slug: `b2b-activation-a-${run}` })).id;
    ids.bizB = (await repos.businesses.create({ name: 'Synthetic buyer B', slug: `b2b-activation-b-${run}` })).id;
    await client.query("INSERT INTO subscription_plans (key, name, price_monthly_cents) VALUES ('growth','growth',6000) ON CONFLICT (key) DO NOTHING");
    await client.query(
      "INSERT INTO business_subscriptions (business_id, plan_id, status) SELECT unnest($1::uuid[]), id, 'active' FROM subscription_plans WHERE key='growth'",
      [[ids.bizA, ids.bizB]],
    );
    const provision = new RoleProvisioningService(repos);
    for (const [biz, owner] of [[ids.bizA, ids.ownerA], [ids.bizB, ids.ownerB]] as const) {
      const roles = await provision.seedDefaultRoles(biz, owner);
      await repos.userBusinessRoles.grant({ userId: owner, businessId: biz, branchId: null, roleId: roles.Owner, createdBy: owner });
    }
    for (const [name, id] of Object.entries(ids)) token[name] = await signAccessToken(id, SECRET);
    const active = await client.query<{ version: string }>(`SELECT version FROM b2b_terms_versions WHERE state='active' LIMIT 1`);
    previousActive = active.rows[0]?.version ?? null;
  });

  afterAll(async () => {
    // Leave no synthetic terms active for later suites (the guard allows active -> retired only).
    await client?.query(`UPDATE b2b_terms_versions SET state='retired', retired_at=now() WHERE version=$1 AND state='active'`, [version]);
    await client?.end();
  });

  const verify = async (businessId: string) => {
    await client.query('INSERT INTO business_verifications(business_id) VALUES ($1) ON CONFLICT DO NOTHING', [businessId]);
    for (const state of ['pending', 'under_review', 'verified']) {
      await client.query(
        `UPDATE business_verifications SET state=$2, version=version+1,
           verified_at = CASE WHEN $2='verified' THEN now() END,
           expires_at = CASE WHEN $2='verified' THEN now() + interval '300 days' END
         WHERE business_id=$1 AND state <> $2`,
        [businessId, state],
      );
    }
  };

  it('serves the authoritative category catalogue to a business before enrollment', async () => {
    const res = await call('/b2b/categories', { token: token.ownerA!, businessId: ids.bizA });
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data?.data)).toBe(true);
    for (const row of res.body.data.data) expect(Object.keys(row).sort()).toEqual(['groupKey', 'id', 'name']);
  });

  it('keeps activation hidden until the control is on, and approval alone never activates', async () => {
    const controls = await call('/platform/b2b/terms/controls', { token: token.author! });
    expect(controls.status).toBe(200);
    expect(controls.body.data).toEqual({ activationEnabled: false });

    expect((await call('/platform/b2b/terms/drafts', { token: token.author!, method: 'POST', body: { version, termsText } })).status).toBe(200);
    expect((await call(`/platform/b2b/terms/${version}/submit`, { token: token.author!, method: 'POST' })).status).toBe(200);
    const selfReview = await call(`/platform/b2b/terms/${version}/review`, {
      token: token.author!, method: 'POST', body: { decision: 'approved', reason: 'Synthetic self review' },
    });
    expect(selfReview.status).toBeGreaterThanOrEqual(400);
    const review = await call(`/platform/b2b/terms/${version}/review`, {
      token: token.reviewer!, method: 'POST', body: { decision: 'approved', reason: 'Synthetic independent review' },
    });
    expect(review.status).toBe(200);

    const state = await client.query<{ state: string }>(`SELECT state FROM b2b_terms_versions WHERE version=$1`, [version]);
    expect(state.rows[0]?.state).toBe('draft');
    const disabled = await call(`/platform/b2b/terms/${version}/activate`, {
      token: token.author!, method: 'POST', body: { confirmDigest: digest, supersedesVersion: previousActive, reason: 'Synthetic activation' },
    });
    expect(disabled.status).toBe(404);
    expect(disabled.body.error?.code).toBe('B2B_TERMS_ACTIVATION_DISABLED');
  });

  it('activates only with the exact digest and the current active version restated', async () => {
    const attempt = (body: object) => call(`/platform/b2b/terms/${version}/activate`, { token: token.author!, method: 'POST', activation: true, body });
    const wrongDigest = await attempt({ confirmDigest: 'f'.repeat(64), supersedesVersion: previousActive, reason: 'Synthetic activation' });
    expect(wrongDigest.status).toBe(409);
    expect(wrongDigest.body.error?.code).toBe('B2B_TERMS_DIGEST_MISMATCH');
    const wrongSupersede = await attempt({ confirmDigest: digest, supersedesVersion: `not-${run}`, reason: 'Synthetic activation' });
    expect(wrongSupersede.status).toBe(409);
    expect(wrongSupersede.body.error?.code).toBe('B2B_TERMS_SUPERSEDE_MISMATCH');

    const activated = await attempt({ confirmDigest: digest, supersedesVersion: previousActive, reason: 'Synthetic activation' });
    expect(activated.status).toBe(200);
    expect(activated.body.data).toMatchObject({ version, termsDigest: digest, state: 'active', retiredVersion: previousActive });
    const rows = await client.query<{ version: string; state: string }>(
      `SELECT version, state FROM b2b_terms_versions WHERE version = ANY($1::text[])`,
      [[version, previousActive].filter(Boolean)],
    );
    expect(rows.rows.find((row) => row.version === version)?.state).toBe('active');
    if (previousActive) expect(rows.rows.find((row) => row.version === previousActive)?.state).toBe('retired');
    const audit = await client.query(`SELECT 1 FROM audit_log WHERE action='b2b.terms_activated' AND actor_user_id=$1`, [ids.author]);
    expect(audit.rowCount).toBe(1);
  });

  it('moves both synthetic businesses from acceptance through the enrollment queue, refusing enrollment before verification', async () => {
    for (const [biz, owner] of [[ids.bizA, 'ownerA'], [ids.bizB, 'ownerB']] as const) {
      const before = await call('/b2b/overview', { token: token[owner]!, businessId: biz });
      expect(before.status).toBe(200);
      expect(before.body.data.terms).toEqual({ active: true, version, acceptedCurrent: false, awaitingEnrollment: false });
      const accepted = await call('/b2b/participation/terms/accept', { token: token[owner]!, businessId: biz, method: 'POST', body: { version } });
      expect(accepted.status).toBe(200);
      const after = await call('/b2b/overview', { token: token[owner]!, businessId: biz });
      expect(after.body.data.terms.awaitingEnrollment).toBe(true);
    }

    const queue = await call('/platform/b2b/enrollments/pending', { token: token.author! });
    expect(queue.status).toBe(200);
    expect(queue.cache).toBe('no-store');
    const mine = (queue.body.data as Array<{ businessId: string; acceptanceRef: string; consentingUserId: string; verification: string; termsVersion: string }>)
      .filter((row) => row.businessId === ids.bizA || row.businessId === ids.bizB);
    expect(mine).toHaveLength(2);
    expect(mine.every((row) => row.verification === 'unverified' && row.termsVersion === version)).toBe(true);

    const enroll = (row: (typeof mine)[number]) => call(`/platform/b2b/participations/${row.businessId}/enroll`, {
      token: token.author!, method: 'POST',
      body: { termsVersion: version, acceptanceRef: row.acceptanceRef, consentingUserId: row.consentingUserId },
    });
    const refused = await enroll(mine[0]!);
    expect(refused.status).toBe(403);
    expect(refused.body.error?.code).toBe('B2B_VERIFICATION_REQUIRED');

    await verify(ids.bizA);
    await verify(ids.bizB);
    for (const row of mine) expect((await enroll(row)).status).toBe(200);

    const drained = await call('/platform/b2b/enrollments/pending', { token: token.author! });
    expect((drained.body.data as Array<{ businessId: string }>).some((row) => row.businessId === ids.bizA || row.businessId === ids.bizB)).toBe(false);
    for (const [biz, owner] of [[ids.bizA, 'ownerA'], [ids.bizB, 'ownerB']] as const) {
      const overview = await call('/b2b/overview', { token: token[owner]!, businessId: biz });
      expect(overview.body.data.participation).toBe('active');
      expect(overview.body.data.terms).toMatchObject({ acceptedCurrent: true, awaitingEnrollment: false });
    }
  });

  it('refuses the platform-only steps to a business owner', async () => {
    for (const path of ['/platform/b2b/terms/controls', '/platform/b2b/enrollments/pending']) {
      expect((await call(path, { token: token.ownerA! })).status).toBeGreaterThanOrEqual(401);
    }
  });
});
