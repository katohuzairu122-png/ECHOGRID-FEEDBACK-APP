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
import { B2bParticipationService } from '../../src/b2b/b2b-participation.service';
import {
  signAccessToken,
  signCashierAccessToken,
  signImpersonationToken,
} from '../../src/auth/jwt';
import { pbkdf2Hash } from '../../src/auth/password';
import { appDbOf } from '../helpers/runtime-db';

const databaseUrl = process.env.DATABASE_URL;
const SECRET = 'b2b-participation-routes-secret';
const app = new Hono<{ Bindings: Bindings }>();
app.route('/api/v1/b2b', b2bRoutes);
app.route('/api/v1/platform/b2b', platformB2bRoutes);
app.onError(errorHandler);

type Call = { token?: string; businessId?: string; method?: string; body?: unknown };
async function request(path: string, call: Call = {}) {
  const pending: Promise<unknown>[] = [];
  const headers = new Headers();
  if (call.token) headers.set('Authorization', `Bearer ${call.token}`);
  if (call.businessId) headers.set('X-Business-Id', call.businessId);
  const env = {
    HYPERDRIVE: { connectionString: process.env.APP_RUNTIME_DATABASE_URL ?? databaseUrl },
    JWT_ACCESS_SECRET: SECRET,
    // An impersonation token is only accepted while impersonation is enabled (a disabled flag answers every such token with 401 before routing).
    // The platform route must still refuse it with 403 when it IS accepted, which is the behaviour this test asserts.
    PLATFORM_IMPERSONATION_ENABLED: 'true',
    API_RATE_LIMITER: { limit: async () => ({ success: true }) },
  } as unknown as Bindings;
  if (call.body !== undefined) headers.set('Content-Type', 'application/json');
  const response = await app.request(
    `/api/v1${path}`,
    {
      method: call.method ?? 'GET',
      headers,
      ...(call.body === undefined ? {} : { body: JSON.stringify(call.body) }),
    },
    env,
    {
      waitUntil: (p: Promise<unknown>) => {
        pending.push(p);
      },
      passThroughOnException: () => {},
      props: {},
    },
  );
  await Promise.all(pending);
  const responseText = await response.text();
  let body: { data?: unknown; error?: { code: string } };
  try {
    body = JSON.parse(responseText) as { data?: unknown; error?: { code: string } };
  } catch {
    body = { error: { code: 'NON_JSON_RESPONSE' } };
  }
  return {
    status: response.status,
    cache: response.headers.get('cache-control'),
    body,
  };
}
const get = (path: string, call: Call = {}) => request(path, { ...call, method: 'GET' });
const post = (path: string, call: Call = {}) => request(path, { ...call, method: 'POST' });

describe.skipIf(!databaseUrl)('B2B participation API (real HTTP, real PostgreSQL)', () => {
  let client: Client;
  const run = randomUUID().slice(0, 8);
  const ids = {} as {
    bizA: string;
    bizB: string;
    ownerA: string;
    ownerB: string;
    outsider: string;
    branchManagerA: string;
    admin: string;
    support: string;
  };
  const token: Record<string, string> = {};
  let participationService: B2bParticipationService;
  let syntheticTermsVersion: string | undefined;

  beforeAll(async () => {
    client = new Client({ connectionString: databaseUrl });
    await client.connect();
    const repos = createRepositories(appDbOf(buildDb(client)));
    participationService = new B2bParticipationService(appDbOf(buildDb(client)));
    const user = async (label: string, platformRole?: 'admin' | 'support') =>
      (
        await repos.users.create({
          email: `b2b-route-${label}-${run}@example.test`,
          fullName: label,
          passwordHash: await pbkdf2Hash('unused-password-1', 1000),
          status: 'active',
          ...(platformRole ? { platformRole } : {}),
        })
      ).id;
    ids.admin = await user('admin', 'admin');
    ids.support = await user('support', 'support');
    ids.ownerA = await user('owner-a');
    ids.ownerB = await user('owner-b');
    ids.outsider = await user('outsider');
    ids.branchManagerA = await user('branch-manager-a');
    ids.bizA = (
      await repos.businesses.create({ name: 'B2B route A', slug: `b2b-route-a-${run}` })
    ).id;
    ids.bizB = (
      await repos.businesses.create({ name: 'B2B route B', slug: `b2b-route-b-${run}` })
    ).id;
    const branch = (
      await repos.branches.create({ businessId: ids.bizA, name: 'Branch', slug: `b2b-${run}` })
    ).id;
    const provision = new RoleProvisioningService(repos);
    const rolesA = await provision.seedDefaultRoles(ids.bizA, ids.ownerA);
    await repos.userBusinessRoles.grant({
      userId: ids.ownerA,
      businessId: ids.bizA,
      branchId: null,
      roleId: rolesA.Owner,
      createdBy: ids.ownerA,
    });
    const rolesB = await provision.seedDefaultRoles(ids.bizB, ids.ownerB);
    await repos.userBusinessRoles.grant({
      userId: ids.ownerB,
      businessId: ids.bizB,
      branchId: null,
      roleId: rolesB.Owner,
      createdBy: ids.ownerB,
    });
    await repos.userBusinessRoles.grant({
      userId: ids.branchManagerA,
      businessId: ids.bizA,
      branchId: branch,
      roleId: rolesA.Manager,
      createdBy: ids.ownerA,
    });
    for (const [name, id] of Object.entries(ids)) token[name] = await signAccessToken(id, SECRET);
    token.cashier = await signCashierAccessToken(ids.ownerA, SECRET, {
      sessionId: randomUUID(),
      businessId: ids.bizA,
      branchId: branch,
    });
    token.impersonated = (await signImpersonationToken(ids.ownerA, ids.admin, SECRET)).token;
  });

  afterAll(async () => {
    if (syntheticTermsVersion) {
      await client.query(
        `UPDATE b2b_terms_versions SET state='retired', retired_at=now() WHERE version=$1 AND state='active'`,
        [syntheticTermsVersion],
      );
    }
    await client?.end();
  });

  async function makePartnership() {
    const [businessAId, businessBId] =
      ids.bizA < ids.bizB ? [ids.bizA, ids.bizB] : [ids.bizB, ids.bizA];
    const existingPartnership = await client.query<{
      id: string;
      source_request_id: string;
      business_a_id: string;
      business_b_id: string;
    }>(
      `SELECT id, source_request_id, business_a_id, business_b_id
       FROM b2b_partnerships
       WHERE business_a_id=$1 AND business_b_id=$2 AND status='active'`,
      [businessAId, businessBId],
    );
    if (existingPartnership.rows[0]) {
      const partnership = existingPartnership.rows[0];
      return {
        requestId: partnership.source_request_id,
        partnershipId: partnership.id,
        businessAId: partnership.business_a_id,
        businessBId: partnership.business_b_id,
      };
    }
    const activeParticipation = await client.query<{ version: string }>(
      `SELECT version FROM b2b_terms_versions WHERE state='active' ORDER BY effective_at DESC LIMIT 1`,
    );
    if (!activeParticipation.rows[0]) {
      syntheticTermsVersion = `b2b-route-test-${run}`;
      const termsText = 'Synthetic B2B terms for isolated route integration tests.';
      const termsDigest = createHash('sha256').update(termsText).digest('hex');
      await client.query(
        `INSERT INTO b2b_terms_versions (version, terms_digest, state) VALUES ($1,$2,'draft')`,
        [syntheticTermsVersion, termsDigest],
      );
      await client.query(
        `INSERT INTO b2b_terms_documents (terms_version_id, terms_text, authored_by_user_id)
         SELECT id, $2, $3 FROM b2b_terms_versions WHERE version=$1`,
        [syntheticTermsVersion, termsText, ids.admin],
      );
      await client.query(
        `UPDATE b2b_terms_versions SET state='active', effective_at=now() WHERE version=$1`,
        [syntheticTermsVersion],
      );
    }
    const termsVersion = activeParticipation.rows[0]?.version ?? syntheticTermsVersion!;
    for (const [businessId, ownerId] of [
      [ids.bizA, ids.ownerA],
      [ids.bizB, ids.ownerB],
    ] as const) {
      const existing = await client.query(
        `SELECT id FROM b2b_participations WHERE business_id=$1 AND status='active'`,
        [businessId],
      );
      if (existing.rowCount) continue;
      const { acceptanceRef } = await participationService.recordAcceptance({
        businessId,
        authenticatedUserId: ownerId,
        termsVersion,
      });
      await participationService.enroll({
        businessId,
        consentingUserId: ownerId,
        platformAdminId: ids.admin,
        termsVersion,
        acceptanceRef,
      });
    }
    const requestId = randomUUID();
    const partnershipId = randomUUID();
    const now = new Date();
    await client.query(
      `INSERT INTO b2b_partnership_requests (id, requester_business_id, target_business_id, created_by_user_id, status, reason, idempotency_key, expires_at, responded_at, responded_by_user_id) VALUES ($1,$2,$3,$4,'accepted','synthetic integration fixture',$5,$6,$7,$8)`,
      [
        requestId,
        ids.bizA,
        ids.bizB,
        ids.ownerA,
        randomUUID().replaceAll('-', ''),
        new Date(now.getTime() + 86400000),
        now,
        ids.ownerB,
      ],
    );
    await client.query(
      `INSERT INTO b2b_partnerships (id, source_request_id, business_a_id, business_b_id, status) VALUES ($1,$2,$3,$4,'active')`,
      [partnershipId, requestId, businessAId, businessBId],
    );
    return { requestId, partnershipId, businessAId, businessBId };
  }

  it('returns only the authenticated business participation state and disables caching', async () => {
    const res = await get('/b2b/participation', { token: token.ownerA!, businessId: ids.bizA });
    expect(res.status).toBe(200);
    expect(res.cache).toBe('no-store');
    expect(res.body.data).toEqual({
      businessId: ids.bizA,
      status: 'not_enrolled',
      termsVersionId: null,
      enrolledAt: null,
      suspendedAt: null,
    });
  });

  it('requires current consent and active participation, records opt-in, and permits immediate withdrawal', async () => {
    const path = '/b2b/research/preference';
    const initial = await get(`${path}`, { token: token.ownerA!, businessId: ids.bizA });
    expect(initial.status).toBe(200);
    expect(initial.body.data).toMatchObject({ businessId: ids.bizA, status: 'opted_out' });
    expect(
      (
        await post(`${path}/opt-in`, {
          token: token.ownerA!,
          businessId: ids.bizA,
          body: { consentVersion: 'b2b-research-invitations-v1' },
        })
      ).status,
    ).toBe(409);

    await makePartnership();
    const optedIn = await post(`${path}/opt-in`, {
      token: token.ownerA!,
      businessId: ids.bizA,
      body: { consentVersion: 'b2b-research-invitations-v1' },
    });
    expect(optedIn.status).toBe(200);
    expect(optedIn.body.data).toMatchObject({
      businessId: ids.bizA,
      status: 'opted_in',
      consentVersion: 'b2b-research-invitations-v1',
    });
    expect((optedIn.body.data as { consentedAt?: string }).consentedAt).toBeTruthy();

    const withdrawn = await post(`${path}/withdraw`, {
      token: token.ownerA!,
      businessId: ids.bizA,
    });
    expect(withdrawn.status).toBe(200);
    expect(withdrawn.body.data).toMatchObject({
      businessId: ids.bizA,
      status: 'opted_out',
      consentVersion: null,
    });
    expect((withdrawn.body.data as { withdrawnAt?: string }).withdrawnAt).toBeTruthy();

    const events = await client.query(
      `SELECT event_type, actor_user_id FROM b2b_research_consent_events WHERE business_id=$1 ORDER BY created_at, id`,
      [ids.bizA],
    );
    expect(events.rows.map((row) => row.event_type)).toEqual(['opted_in', 'withdrawn']);
    expect(events.rows.every((row) => row.actor_user_id === ids.ownerA)).toBe(true);
    const audits = await client.query(
      `SELECT action, entity_id FROM audit_log WHERE business_id=$1 AND entity_type='b2b_research_participation' ORDER BY created_at`,
      [ids.bizA],
    );
    expect(audits.rows.map((row) => row.action)).toEqual([
      'b2b.research_invitation_opted_in',
      'b2b.research_invitation_withdrawn',
    ]);
    expect(audits.rows.every((row) => row.entity_id === ids.bizA)).toBe(true);
  });

  it('requires b2b:manage and rejects stale invitation-consent versions', async () => {
    const path = '/b2b/research/preference/opt-in';
    expect(
      (
        await post(path, {
          token: token.branchManagerA!,
          businessId: ids.bizA,
          body: { consentVersion: 'b2b-research-invitations-v1' },
        })
      ).status,
    ).toBe(403);
    await makePartnership();
    const stale = await post(path, {
      token: token.ownerA!,
      businessId: ids.bizA,
      body: { consentVersion: 'old-consent-version' },
    });
    expect(stale.status).toBe(400);
  });

  it('keeps non-financial marketing consent independent per partner and auditable', async () => {
    const { partnershipId } = await makePartnership();
    const path = `/b2b/partnerships/${partnershipId}/marketing-preference`;
    const first = await get(path, { token: token.ownerA!, businessId: ids.bizA });
    expect(first.status).toBe(200);
    expect(first.body.data).toMatchObject({ status: 'opted_out', campaignUse: 'disabled' });

    const consentVersion = 'b2b-partner-marketing-nonfinancial-v1';
    const optedInA = await post(`${path}/opt-in`, {
      token: token.ownerA!,
      businessId: ids.bizA,
      body: { consentVersion },
    });
    expect(optedInA.status).toBe(200);
    expect(optedInA.body.data).toMatchObject({
      businessId: ids.bizA,
      status: 'opted_in',
      consentVersion,
      campaignUse: 'disabled',
    });

    const preferenceB = await get(path, { token: token.ownerB!, businessId: ids.bizB });
    expect(preferenceB.body.data).toMatchObject({ businessId: ids.bizB, status: 'opted_out' });
    expect(
      (
        await post(`${path}/opt-in`, {
          token: token.ownerB!,
          businessId: ids.bizB,
          body: { consentVersion },
        })
      ).status,
    ).toBe(200);

    const withdrawnA = await post(`${path}/withdraw`, {
      token: token.ownerA!,
      businessId: ids.bizA,
    });
    expect(withdrawnA.status).toBe(200);
    expect(withdrawnA.body.data).toMatchObject({ status: 'opted_out', campaignUse: 'disabled' });

    expect(
      (
        await post(`${path}/opt-in`, {
          token: token.outsider!,
          businessId: ids.bizA,
          body: { consentVersion },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await post(`${path}/opt-in`, {
          token: token.cashier!,
          businessId: ids.bizA,
          body: { consentVersion },
        })
      ).status,
    ).toBe(403);

    await post(`/b2b/partnerships/${partnershipId}/terminate`, {
      token: token.ownerA!,
      businessId: ids.bizA,
    });
    const afterTermination = await post(`${path}/opt-in`, {
      token: token.ownerB!,
      businessId: ids.bizB,
      body: { consentVersion },
    });
    expect(afterTermination.status).toBe(409);

    const events = await client.query(
      `SELECT consenting_business_id, event_type FROM b2b_partner_marketing_consent_events WHERE partnership_id=$1 ORDER BY consenting_business_id, event_type`,
      [partnershipId],
    );
    expect(
      events.rows.map((row) => `${row.consenting_business_id}:${row.event_type}`).sort(),
    ).toEqual([`${ids.bizA}:opted_in`, `${ids.bizA}:withdrawn`, `${ids.bizB}:opted_in`].sort());
    const audit = await client.query(
      `SELECT action, business_id, entity_id FROM audit_log WHERE entity_type='b2b_partner_marketing_preference' AND entity_id=$1 ORDER BY created_at`,
      [partnershipId],
    );
    expect(audit.rows.map((row) => row.action)).toEqual([
      'b2b.partner_marketing_opted_in',
      'b2b.partner_marketing_opted_in',
      'b2b.partner_marketing_withdrawn',
    ]);
    expect(audit.rows.every((row) => row.entity_id === partnershipId)).toBe(true);
    const evidence = await client.query<{ id: string }>(
      `SELECT id FROM b2b_partner_marketing_consent_events WHERE partnership_id=$1 LIMIT 1`,
      [partnershipId],
    );
    const evidenceId = evidence.rows[0]!.id;
    await expect(
      client.query(
        `UPDATE b2b_partner_marketing_consent_events SET event_type='withdrawn' WHERE id=$1`,
        [evidenceId],
      ),
    ).rejects.toThrow(/append-only/);
    await expect(
      client.query(`DELETE FROM b2b_partner_marketing_consent_events WHERE id=$1`, [evidenceId]),
    ).rejects.toThrow(/append-only/);
    await expect(
      client.query(`TRUNCATE TABLE b2b_partner_marketing_consent_events`),
    ).rejects.toThrow(/append-only/);
  });

  it('denies anonymous, foreign-tenant, and branch-scoped requests', async () => {
    expect((await get('/b2b/participation', { businessId: ids.bizA })).status).toBe(401);
    expect(
      (await get('/b2b/participation', { token: token.outsider!, businessId: ids.bizA })).status,
    ).toBe(403);
    expect(
      (await get('/b2b/participation', { token: token.branchManagerA!, businessId: ids.bizA }))
        .status,
    ).toBe(403);
    expect(
      (await get('/b2b/participation', { token: token.ownerA!, businessId: ids.bizB })).status,
    ).toBe(403);
    expect(
      (await get('/b2b/participation', { token: token.cashier!, businessId: ids.bizA })).status,
    ).toBe(403);
  });

  it('exposes purpose-bound read-only participation oversight to support and admins', async () => {
    const purpose = '&purpose=participation_oversight&purposeDetails=Routine+eligibility+review';
    const allowed = await get(`/platform/b2b/participations?limit=10&offset=0${purpose}`, {
      token: token.admin!,
    });
    expect(allowed.status).toBe(200);
    expect(allowed.cache).toBe('no-store');
    const page = allowed.body.data as {
      data: Array<{ businessId: string; participationStatus: string }>;
      page: { limit: number; offset: number; hasMore: boolean };
    };
    expect(page.page.limit).toBe(10);
    expect(page.page.offset).toBe(0);
    expect(typeof page.page.hasMore).toBe('boolean');
    expect(page.data.length).toBeLessThanOrEqual(10);
    expect(
      page.data.every(
        (row) => typeof row.businessId === 'string' && typeof row.participationStatus === 'string',
      ),
    ).toBe(true);
    const support = await get(`/platform/b2b/participations?limit=10&offset=0${purpose}`, {
      token: token.support!,
    });
    expect(support.status).toBe(200);
    expect(support.cache).toBe('no-store');
    const audit = await client.query(
      `SELECT actor_user_id, entity_type, metadata, created_at FROM audit_log WHERE actor_user_id=$1 AND action='b2b.oversight_accessed' AND entity_type='b2b_participation_page' ORDER BY created_at DESC LIMIT 1`,
      [ids.support],
    );
    expect(audit.rows[0]).toMatchObject({
      actor_user_id: ids.support,
      entity_type: 'b2b_participation_page',
      metadata: expect.objectContaining({
        actorRole: 'support',
        accessPurpose: 'participation_oversight',
        purposeDetails: 'Routine eligibility review',
        resourceIdentity: { type: 'b2b_participation_page', id: null, limit: 10, offset: 0 },
      }),
    });
    expect(audit.rows[0].created_at).toBeInstanceOf(Date);
    expect((await get('/platform/b2b/participations', { token: token.ownerA! })).status).toBe(403);
    expect((await get('/platform/b2b/participations', { token: token.impersonated! })).status).toBe(
      403,
    );
    expect(
      (await get('/platform/b2b/participations?limit=101', { token: token.admin! })).status,
    ).toBe(400);
    expect(
      (
        await get(
          '/platform/b2b/participations?purpose=abuse_report_review&purposeDetails=Investigating+reported+content',
          { token: token.admin! },
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await get('/platform/b2b/participations?purpose=participation_oversight', {
          token: token.admin!,
        })
      ).status,
    ).toBe(400);
  });

  it('denies support all B2B writes at the API boundary', async () => {
    const common = { token: token.support! };
    expect(
      (
        await post(`/platform/b2b/participations/${ids.bizA}/suspend`, {
          ...common,
          body: { reason: 'Support is read only' },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await post(`/platform/b2b/participations/${ids.bizA}/reinstate`, {
          ...common,
          body: { reason: 'Support is read only' },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await post('/platform/b2b/reports/11111111-1111-4111-8111-111111111111/review', {
          ...common,
          body: { status: 'resolved', reason: 'Support is read only' },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await post('/platform/b2b/partnerships/11111111-1111-4111-8111-111111111111/moderate', {
          ...common,
          body: { action: 'terminate', reason: 'Support is read only' },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await post('/platform/b2b/partnerships/11111111-1111-4111-8111-111111111111/approve', {
          ...common,
          body: {},
        })
      ).status,
    ).toBe(404);
    expect((await post('/platform/b2b/terms/activate', { ...common, body: {} })).status).toBe(404);
    expect(
      (
        await get(
          '/platform/b2b/reports?purpose=abuse_report_review&purposeDetails=Investigating+reported+content',
          { token: token.cashier! },
        )
      ).status,
    ).toBe(403);
  });

  it('records purpose-bound support report and partnership investigations', async () => {
    const reportId = randomUUID();
    await client.query(
      `INSERT INTO b2b_abuse_reports (id, reporter_business_id, reporter_user_id, target_business_id, resource_type, resource_id, reason_code, details) VALUES ($1,$2,$3,$4,'business',$4,'other','synthetic report')`,
      [reportId, ids.bizA, ids.ownerA, ids.bizB],
    );
    const list = await get(
      '/platform/b2b/reports?purpose=abuse_report_review&purposeDetails=Reviewing+reported+business+content',
      { token: token.support! },
    );
    expect(list.status).toBe(200);
    expect(list.cache).toBe('no-store');
    const detail = await get(
      `/platform/b2b/reports/${reportId}?purpose=abuse_report_review&purposeDetails=Reviewing+reported+business+content`,
      { token: token.support! },
    );
    expect(detail.status).toBe(200);
    const row = await client.query(
      `SELECT entity_id, metadata FROM audit_log WHERE actor_user_id=$1 AND entity_type='b2b_abuse_report' AND entity_id=$2 ORDER BY created_at DESC LIMIT 1`,
      [ids.support, reportId],
    );
    expect(row.rows[0]).toMatchObject({
      entity_id: reportId,
      metadata: expect.objectContaining({
        actorRole: 'support',
        accessPurpose: 'abuse_report_review',
        purposeDetails: 'Reviewing reported business content',
        resourceIdentity: { type: 'b2b_abuse_report', id: reportId },
      }),
    });
    expect(
      (
        await get(
          `/platform/b2b/reports/${reportId}?purpose=participation_oversight&purposeDetails=Reviewing+reported+business+content`,
          { token: token.support! },
        )
      ).status,
    ).toBe(400);

    const partnership = await makePartnership();
    const history = await get(
      `/platform/b2b/partnerships/${partnership.partnershipId}/history?purpose=partnership_investigation&purposeDetails=Investigating+reported+partnership+conduct`,
      { token: token.support! },
    );
    expect(history.status).toBe(200);
    expect(history.cache).toBe('private, no-store');
    const historyAudit = await client.query(
      `SELECT entity_id, metadata FROM audit_log WHERE actor_user_id=$1 AND entity_type='b2b_partnership' AND entity_id=$2 ORDER BY created_at DESC LIMIT 1`,
      [ids.support, partnership.partnershipId],
    );
    expect(historyAudit.rows[0]).toMatchObject({
      entity_id: partnership.partnershipId,
      metadata: expect.objectContaining({
        actorRole: 'support',
        accessPurpose: 'partnership_investigation',
      }),
    });
    expect(
      (
        await post(`/platform/b2b/partnerships/${partnership.partnershipId}/moderate`, {
          token: token.admin!,
          body: { action: 'terminate', reason: 'Close the synthetic investigation fixture' },
        })
      ).status,
    ).toBe(200);
  });

  it('allows audited administrator partnership restrictions and termination with immediate messaging revocation', async () => {
    const partnership = await makePartnership();
    await client.query(
      `INSERT INTO b2b_messages (partnership_id, sender_business_id, sender_user_id, body) VALUES ($1,$2,$3,'synthetic partnership message')`,
      [partnership.partnershipId, ids.bizA, ids.ownerA],
    );
    const messagesPath = `/b2b/partnerships/${partnership.partnershipId}/messages`;
    expect((await get(messagesPath, { token: token.ownerA!, businessId: ids.bizA })).status).toBe(
      200,
    );

    const suspend = await post(`/platform/b2b/partnerships/${partnership.partnershipId}/moderate`, {
      token: token.admin!,
      body: { action: 'suspend', reason: 'Synthetic policy verification' },
    });
    expect(suspend.status).toBe(200);
    expect(
      (await get(messagesPath, { token: token.ownerA!, businessId: ids.bizA })).status,
    ).not.toBe(200);

    expect(
      (
        await post(`/platform/b2b/partnerships/${partnership.partnershipId}/moderate`, {
          token: token.admin!,
          body: { action: 'reinstate', reason: 'Synthetic restriction lifted' },
        })
      ).status,
    ).toBe(200);
    expect((await get(messagesPath, { token: token.ownerA!, businessId: ids.bizA })).status).toBe(
      200,
    );

    const terminate = await post(
      `/platform/b2b/partnerships/${partnership.partnershipId}/moderate`,
      {
        token: token.admin!,
        body: { action: 'terminate', reason: 'Synthetic relationship termination' },
      },
    );
    expect(terminate.status).toBe(200);
    expect(
      (await get(messagesPath, { token: token.ownerA!, businessId: ids.bizA })).status,
    ).not.toBe(200);
    const stored = await client.query(
      `SELECT status, terminated_by_business_id, terminated_by_user_id, terminated_by_platform_admin_id, termination_reason FROM b2b_partnerships WHERE id=$1`,
      [partnership.partnershipId],
    );
    expect(stored.rows[0]).toMatchObject({
      status: 'terminated',
      terminated_by_business_id: null,
      terminated_by_user_id: ids.admin,
      terminated_by_platform_admin_id: ids.admin,
      termination_reason: 'Synthetic relationship termination',
    });
    const requestHistory = await client.query(
      `SELECT status, responded_by_user_id FROM b2b_partnership_requests WHERE id=$1`,
      [partnership.requestId],
    );
    expect(requestHistory.rows[0]).toMatchObject({
      status: 'accepted',
      responded_by_user_id: ids.ownerB,
    });
    const event = await client.query(
      `SELECT event_type, actor_business_id, actor_user_id, actor_role, metadata FROM b2b_partnership_events WHERE partnership_id=$1 ORDER BY created_at DESC LIMIT 1`,
      [partnership.partnershipId],
    );
    expect(event.rows[0]).toMatchObject({
      event_type: 'terminated',
      actor_business_id: null,
      actor_user_id: ids.admin,
      actor_role: 'platform_admin',
      metadata: { reason: 'Synthetic relationship termination' },
    });
    const actions = await client.query(
      `SELECT count(*)::int AS count FROM b2b_moderation_actions WHERE partnership_id=$1`,
      [partnership.partnershipId],
    );
    expect(actions.rows[0].count).toBe(3);
    const notices = await client.query(
      `SELECT count(*)::int AS count FROM b2b_notifications WHERE resource_id IN (SELECT id FROM b2b_moderation_actions WHERE partnership_id=$1)`,
      [partnership.partnershipId],
    );
    expect(notices.rows[0].count).toBe(6);
  });

  it('serializes concurrent partnership moderation and retains a single final transition', async () => {
    const partnership = await makePartnership();
    const runModeration = () =>
      post(`/platform/b2b/partnerships/${partnership.partnershipId}/moderate`, {
        token: token.admin!,
        body: { action: 'suspend', reason: 'Concurrent synthetic moderation' },
      });
    const results = await Promise.all([runModeration(), runModeration()]);
    expect(results.map(({ status }) => status).sort()).toEqual([200, 409]);
    const actions = await client.query(
      `SELECT count(*)::int AS count FROM b2b_moderation_actions WHERE partnership_id=$1`,
      [partnership.partnershipId],
    );
    expect(actions.rows[0].count).toBe(1);
  });
});
