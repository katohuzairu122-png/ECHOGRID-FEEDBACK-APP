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
import { BusinessProfileService } from '../../src/business-profile/business-profile.service';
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

type Call = { token?: string; businessId?: string; method?: string; body?: unknown; catalogue?: boolean; inquiries?: boolean; idempotencyKey?: string };
async function request(path: string, call: Call = {}) {
  const pending: Promise<unknown>[] = [];
  const headers = new Headers();
  if (call.token) headers.set('Authorization', `Bearer ${call.token}`);
  if (call.businessId) headers.set('X-Business-Id', call.businessId);
  if (call.idempotencyKey) headers.set('Idempotency-Key', call.idempotencyKey);
  const env = {
    HYPERDRIVE: { connectionString: process.env.APP_RUNTIME_DATABASE_URL ?? databaseUrl },
    JWT_ACCESS_SECRET: SECRET,
    ...(call.catalogue ? { B2B_CATALOGUE_ENABLED: 'true' } : {}),
    ...(call.inquiries ? { B2B_INQUIRIES_ENABLED: 'true' } : {}),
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
    participationService = new B2bParticipationService(appDbOf(buildDb(client)), async () => undefined);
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
    for (const [key, price] of [['growth', 6000], ['starter', 3000]] as const) {
      await client.query('INSERT INTO subscription_plans (key, name, price_monthly_cents) VALUES ($1,$1,$2) ON CONFLICT (key) DO NOTHING', [key, price]);
    }
    await client.query(
      "INSERT INTO business_subscriptions (business_id, plan_id, status) SELECT unnest($1::uuid[]), id, 'active' FROM subscription_plans WHERE key='growth'",
      [[ids.bizA, ids.bizB]],
    );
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

  it('fails closed on research opt-in while allowing immediate preference withdrawal', async () => {
    const path = '/b2b/research/preference';
    const initial = await get(path, { token: token.ownerA!, businessId: ids.bizA });
    expect(initial.status).toBe(200);
    expect(initial.body.data).toMatchObject({ businessId: ids.bizA, status: 'opted_out' });

    const optedIn = await post(`${path}/opt-in`, {
      token: token.ownerA!,
      businessId: ids.bizA,
      body: { consentVersion: 'b2b-research-invitations-v1' },
    });
    expect(optedIn.status).toBe(403);
    expect(optedIn.body.error?.code).toBe('B2B_VERIFICATION_REQUIRED');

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
    expect((withdrawn.body.data as { withdrawnAt?: string | null }).withdrawnAt).toBeNull();

    const events = await client.query(
      `SELECT event_type, actor_user_id FROM b2b_research_consent_events WHERE business_id=$1 ORDER BY created_at, id`,
      [ids.bizA],
    );
    expect(events.rows.map((row) => row.event_type)).toEqual(['withdrawn']);
    expect(events.rows.every((row) => row.actor_user_id === ids.ownerA)).toBe(true);
    const audits = await client.query(
      `SELECT action, entity_id FROM audit_log WHERE business_id=$1 AND entity_type='b2b_research_participation' ORDER BY created_at`,
      [ids.bizA],
    );
    expect(audits.rows.map((row) => row.action)).toEqual(['b2b.research_invitation_withdrawn']);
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

  it('fails closed for partner marketing opt-in until authoritative business verification exists', async () => {
    const { partnershipId } = await makePartnership();
    const path = `/b2b/partnerships/${partnershipId}/marketing-preference`;
    const first = await get(path, { token: token.ownerA!, businessId: ids.bizA });
    expect(first.status).toBe(200);
    expect(first.body.data).toMatchObject({ status: 'opted_out', campaignUse: 'disabled' });

    const consentVersion = 'b2b-partner-marketing-nonfinancial-v1';
    for (const [businessId, ownerToken] of [
      [ids.bizA, token.ownerA!],
      [ids.bizB, token.ownerB!],
    ] as const) {
      const denied = await post(`${path}/opt-in`, {
        token: ownerToken,
        businessId,
        body: { consentVersion },
      });
      expect(denied.status).toBe(403);
      const preference = await get(path, { token: ownerToken, businessId });
      expect(preference.status).toBe(200);
      expect(preference.body.data).toMatchObject({ businessId, status: 'opted_out' });
    }

    const outsider = await post(`${path}/opt-in`, {
      token: token.outsider!,
      businessId: ids.bizA,
      body: { consentVersion },
    });
    expect(outsider.status).toBe(403);
    const cashier = await post(`${path}/opt-in`, {
      token: token.cashier!,
      businessId: ids.bizA,
      body: { consentVersion },
    });
    expect(cashier.status).toBe(403);

    const withdrawnA = await post(`${path}/withdraw`, {
      token: token.ownerA!,
      businessId: ids.bizA,
    });
    expect(withdrawnA.status).toBe(200);
    expect(withdrawnA.body.data).toMatchObject({ status: 'opted_out', campaignUse: 'disabled' });

    await post(`/b2b/partnerships/${partnershipId}/terminate`, {
      token: token.ownerA!,
      businessId: ids.bizA,
    });
    const afterTermination = await post(`${path}/opt-in`, {
      token: token.ownerB!,
      businessId: ids.bizB,
      body: { consentVersion },
    });
    expect(afterTermination.status).toBe(403);

    const events = await client.query(
      `SELECT consenting_business_id, event_type FROM b2b_partner_marketing_consent_events WHERE partnership_id=$1 ORDER BY consenting_business_id, event_type`,
      [partnershipId],
    );
    expect(events.rows.map((row) => `${row.consenting_business_id}:${row.event_type}`)).toEqual([
      `${ids.bizA}:withdrawn`,
    ]);
    const audit = await client.query(
      `SELECT action, business_id, entity_id FROM audit_log WHERE entity_type='b2b_partner_marketing_preference' AND entity_id=$1 ORDER BY created_at`,
      [partnershipId],
    );
    expect(audit.rows.map((row) => row.action)).toEqual(['b2b.partner_marketing_withdrawn']);
    expect(audit.rows[0]).toMatchObject({ business_id: ids.bizA, entity_id: partnershipId });
  });

  it('keeps administrator moderation available while unverified tenants cannot read private history', async () => {
    const partnership = await makePartnership();
    await client.query(
      `INSERT INTO b2b_messages (partnership_id, sender_business_id, sender_user_id, body) VALUES ($1,$2,$3,'synthetic partnership message')`,
      [partnership.partnershipId, ids.bizA, ids.ownerA],
    );
    const messagesPath = `/b2b/partnerships/${partnership.partnershipId}/messages`;
    // Lifecycle actions and durable records remain; private detail needs current verification.
    expect((await get(messagesPath, { token: token.ownerA!, businessId: ids.bizA })).status).toBe(403);
    const unverified = await post(messagesPath, { token: token.ownerA!, businessId: ids.bizA, body: { body: 'synthetic new message' } });
    expect(unverified.status).toBe(403);
    expect(unverified.body.error?.code).toBe('B2B_VERIFICATION_REQUIRED');

    const suspend = await post(`/platform/b2b/partnerships/${partnership.partnershipId}/moderate`, {
      token: token.admin!,
      body: { action: 'suspend', reason: 'Synthetic policy verification' },
    });
    expect(suspend.status).toBe(200);
    expect((await get(messagesPath, { token: token.ownerA!, businessId: ids.bizA })).status).toBe(404); // a suspended partnership is not an active one

    expect(
      (
        await post(`/platform/b2b/partnerships/${partnership.partnershipId}/moderate`, {
          token: token.admin!,
          body: { action: 'reinstate', reason: 'Synthetic restriction lifted' },
        })
      ).status,
    ).toBe(200);
    expect((await get(messagesPath, { token: token.ownerA!, businessId: ids.bizA })).status).toBe(403);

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

  const verify = async (id: string) => {
      await client.query('insert into business_verifications(business_id) values($1) on conflict do nothing', [id]);
      const current = (await client.query('SELECT state FROM business_verifications WHERE business_id=$1', [id])).rows[0]?.state;
      if (current === 'verified') return;
      for (const st of ['pending', 'under_review', 'verified']) {
        await client.query(`update business_verifications set state=$2, version=version+1, verified_at = case when $2='verified' then now() end, expires_at = case when $2='verified' then now() + interval '300 days' end where business_id=$1 and state <> $2`, [id, st]);
      }
    };

  it('enforces published catalogue, explicit contacts, inquiry consent, paid access and non-commercial exits', async () => {
    await verify(ids.bizA);
    await verify(ids.bizB);
    const profile = new BusinessProfileService(buildDb(client));
    await client.query("UPDATE businesses SET category_id=(SELECT id FROM business_categories ORDER BY id LIMIT 1), default_locale='en' WHERE id=$1", [ids.bizB]);
    const owner = { userId: ids.ownerB, role: 'business' } as const;
    const admin = { userId: ids.admin, role: 'platform_admin' } as const;
    const draft = await profile.saveDraft(ids.bizB, owner, {
      translations: [{ locale: 'en', displayName: 'Synthetic Wholesale', summary: 'Supply example', description: 'Details for a supplier' }],
      locations: [{ kind: 'place', label: 'Main showroom', countryCode: 'GB', city: 'London' }],
    });
    const submitted = await profile.submit(ids.bizB, owner, draft.revisionId!);
    await profile.approve(submitted.revisionId!, admin, submitted.digest);
    const a = { token: token.ownerA!, businessId: ids.bizA, catalogue: true, inquiries: true };
    const b = { token: token.ownerB!, businessId: ids.bizB, catalogue: true, inquiries: true };
    const mod = { token: token.admin!, catalogue: true };
    const lead = '/b2b/catalogue';
    expect((await get(`${lead}/profile`, { ...b, catalogue: false })).status).toBe(404);
    const disabledCatalogueWrite = await request(`${lead}/profile`, {
      ...b, catalogue: false, method: 'PUT',
      body: { version: 0, discoverable: true, classifications: ['supplier'] },
    });
    expect(disabledCatalogueWrite.status).toBe(404);
    const disabledInquiryWrite = await request('/b2b/inquiries/preference', {
      ...b, inquiries: false, method: 'PUT', body: { accepting: true },
    });
    expect(disabledInquiryWrite.status).toBe(404);
    expect((await get('/b2b/inquiries/inbox', { ...b, inquiries: false })).status).toBe(404);
    const settings = await request(`${lead}/profile`, { ...b, method: 'PUT', body: {
      version: 0, discoverable: true, classifications: ['supplier', 'manufacturer'],
    } });
    expect(settings.status).toBe(200);
    const input = { name: 'Roasted Beans', description: 'Private supply notes', kind: 'product_sold', unit: 'Kilogram', availability: 'available', coverage: 'Greater London', imageAssetId: null };
    const created = await post(`${lead}/listings`, { ...b, body: input });
    expect(created.status).toBe(201);
    const listing = created.body.data as { id: string; version: number };
    const thread = `${lead}/listings/${listing.id}`;
    expect((await post(`${thread}/submit`, { ...a, body: { version: 1 } })).status).toBe(404);
    expect((await post(`${thread}/submit`, { ...b, body: { version: 1 } })).status).toBe(200);
    const search = (filters = '') => get(`${lead}/search?country=GB&city=London&classification=supplier${filters}`, a);
    expect((await search()).body.data).toMatchObject({ data: [] });
    const review = (business: Call = mod) => post(`/platform/b2b/catalogue/${listing.id}/review`, {
      ...business, body: { version: 2, decision: 'approve', reason: 'Reviewed synthetic listing' },
    });
    expect((await review(b)).status).toBe(403);
    expect((await Promise.all([review(), review()])).map((r) => r.status).sort()).toEqual([200, 409]);
    const paid = await search();
    expect(paid.status).toBe(200);
    expect(paid.cache).toContain('no-store');
    expect(paid.body.data).toMatchObject({ full: true, data: [{ name: 'Roasted Beans', description: 'Private supply notes', unit: 'Kilogram' }] });
    const handle = (paid.body.data as { data: { handle: string }[] }).data[0]!.handle;
    const off = { publish: false } as const;
    const contacts = { version: 0, telephone: { publish: true, value: '+12025550127' }, email: off, whatsapp: off, website: off, address: off };
    expect((await get(`${lead}/contacts/${handle}`, a)).status).toBe(404);
    const contactWrite = await request(`${lead}/contacts`, { ...b, method: 'PUT', body: contacts });
    expect(contactWrite.status).toBe(200);
    expect((await get(`${lead}/contacts/${handle}`, a)).body.data).toEqual({
      telephone: '+12025550127', email: null, whatsapp: null, website: null, address: null,
    });
    expect((await request(`${lead}/contacts`, { ...b, method: 'PUT', body: contacts })).status).toBe(409);

    const privateText = 'Request a wholesale sample';
    const open = (key: string, body = privateText, caller: Call = a) => post('/b2b/inquiries', {
      ...caller, idempotencyKey: key, body: { handle, listingId: listing.id, body },
    });
    expect((await open('synthetic-inquiry')).status).toBe(404);
    expect((await request('/b2b/inquiries/preference', { ...b, method: 'PUT', body: { accepting: true } })).status).toBe(200);
    const beforePairs = (await client.query('SELECT count(*)::int AS n FROM b2b_partnerships')).rows[0]?.n;
    const opened = await open('synthetic-inquiry');
    expect(opened.status).toBe(201);
    const inquiry = (opened.body.data as { id: string }).id;
    const threadApi = `/b2b/inquiries/${inquiry}`;
    expect((await open('synthetic-inquiry')).body.data).toMatchObject({ id: inquiry, created: false });
    expect((await open('synthetic-inquiry', 'A different message')).status).toBe(409);
    expect((await open('synthetic-duplicate')).status).toBe(409);
    expect((await client.query('SELECT count(*)::int AS n FROM b2b_partnerships')).rows[0]?.n).toEqual(beforePairs);
    const incoming = (options: Call = b) => get('/b2b/inquiries/inbox?direction=incoming', options);
    expect((await incoming()).body.data).toMatchObject({ data: [{ id: inquiry, unread: 1, preview: privateText, listingName: 'Roasted Beans' }] });
    expect((await get('/b2b/overview', b)).body.data).toMatchObject({
      verification: 'verified', profileConfigured: true, discoverability: true, publishedListings: 1, fullCommercialAccess: true,
      communications: { incoming: 1, outgoing: 0, unread: 1 },
    });
    const reads = await get(threadApi, b);
    expect(reads.body.data).toMatchObject({ data: [{ body: privateText }] });
    const messageId = (reads.body.data as { data: { id: string }[] }).data[0]!.id;
    expect((await post(`${threadApi}/read`, { ...b, body: { messageIds: [messageId, randomUUID()] } })).status).toBe(200);
    expect((await incoming()).body.data).toMatchObject({ data: [{ id: inquiry, unread: 0 }] });
    expect((await get(threadApi, { ...b, token: token.outsider! })).status).toBe(403);
    expect((await post(`${threadApi}/reply`, { ...b, body: { body: 'Samples are available' } })).status).toBe(201);
    expect(JSON.stringify((await get('/b2b/notifications', b)).body)).not.toContain(privateText);
    await client.query("UPDATE business_subscriptions SET plan_id=(SELECT id FROM subscription_plans WHERE key='starter') WHERE business_id=$1", [ids.bizA]);
    const preview = await search();
    expect(preview.status).toBe(200);
    expect(preview.body.data).toMatchObject({ full: false, data: [{ name: 'Roasted Beans', businessName: 'Synthetic Wholesale' }] });
    expect(JSON.stringify(preview.body)).not.toMatch(/Private supply notes|Kilogram|Greater London|imageAssetId/);
    expect((await search('&q=Private')).body.data).toMatchObject({ data: [] });
    expect((await search('&kind=procurement_opportunity')).body.data).toMatchObject({ data: [] });
    expect((await get(`${lead}/contacts/${handle}`, a)).status).toBe(403);
    expect((await get('/b2b/inquiries/inbox', a)).status).toBe(403);
    expect((await get('/b2b/overview', a)).body.data).toMatchObject({ fullCommercialAccess: false, communications: null });
    expect((await get(threadApi, a)).status).toBe(403);
    expect((await get(threadApi, b)).status).toBe(409);
    expect((await incoming()).body.data).toMatchObject({ data: [] });
    expect((await post(`${threadApi}/reply`, { ...a, body: { body: 'Not permitted on Starter' } })).status).toBe(403);
    expect((await get('/b2b/inquiries/exits', a)).body.data).toMatchObject({ data: [{ id: inquiry, status: 'open' }] });
    expect((await post(`${threadApi}/report`, { ...a, body: { reasonCode: 'other' } })).status).toBe(201);
    expect((await post(`${threadApi}/block`, a)).status).toBe(200);
    const savedBodies = (await client.query('SELECT body FROM b2b_messages WHERE inquiry_id=$1 ORDER BY created_at', [inquiry])).rows;
    expect(savedBodies.map((row) => row.body)).toEqual([privateText, 'Samples are available']);
    await client.query("UPDATE business_subscriptions SET plan_id=(SELECT id FROM subscription_plans WHERE key='starter') WHERE business_id=$1", [ids.bizB]);
    expect((await request(`${lead}/contacts`, { ...b, method: 'PUT', body: { ...contacts, version: 1, telephone: off } })).body.data).toMatchObject({ telephone: null });
    await client.query("UPDATE business_subscriptions SET plan_id=(SELECT id FROM subscription_plans WHERE key='growth') WHERE business_id=$1", [ids.bizB]);
    expect((await post(`${thread}/withdraw`, { ...b, body: { version: 3 } })).status).toBe(200);
    expect((await search()).body.data).toMatchObject({ data: [] });
    expect((await post(`${thread}/archive`, { ...b, body: { version: 4 } })).status).toBe(200);
    await client.query("UPDATE business_subscriptions SET plan_id=(SELECT id FROM subscription_plans WHERE key='growth') WHERE business_id=$1", [ids.bizA]);
  });

  it('paid access over HTTP: downgrade and verification loss hide private content but preserve records', async () => {
    // Earlier cases in this file leave a suspended pair behind; end it so a fresh active partnership can exist.
    await client.query(
      `UPDATE b2b_partnerships SET status='terminated', suspended_at=NULL, suspended_by_user_id=NULL, suspension_reason=NULL,
         terminated_at=now(), terminated_by_user_id=$3, terminated_by_business_id=$1 WHERE status='suspended' AND (business_a_id=$1 OR business_b_id=$1) AND (business_a_id=$2 OR business_b_id=$2)`,
      [ids.bizA, ids.bizB, ids.ownerA],
    );
    const partnership = await makePartnership();
    await verify(ids.bizA);
    await verify(ids.bizB);
    const messagesPath = `/b2b/partnerships/${partnership.partnershipId}/messages`;
    const sent = await post(messagesPath, { token: token.ownerA!, businessId: ids.bizA, body: { body: 'synthetic verified message' } });
    expect(sent.status).toBe(201);

    const proposalsPath = `/b2b/partnerships/${partnership.partnershipId}/proposals`;
    const proposal = await post(proposalsPath, { token: token.ownerA!, businessId: ids.bizA,
      body: { title: 'Shared supplier study', description: 'Compare anonymized product seasonality without customer records' } });
    expect(proposal.status).toBe(201);
    const proposalId = (proposal.body.data as { id: string }).id;
    expect((await get(proposalsPath, { token: token.ownerB!, businessId: ids.bizB })).body.data).toMatchObject({
      data: [{ id: proposalId, status: 'pending', title: 'Shared supplier study' }],
    });
    expect((await post(`/b2b/proposals/${proposalId}/accept`, { token: token.ownerB!, businessId: ids.bizB })).body.data).toMatchObject({ status: 'accepted' });
    const invalidProposal = await post(proposalsPath, { token: token.ownerA!, businessId: ids.bizA,
      body: { title: 'Ineligible proposal', description: 'Transfer $100 for participation' } });
    expect(invalidProposal.body.error?.code).toBe('B2B_PROPOSAL_FINANCIAL_COMMITMENT_RESTRICTED');

    const catalogueB = { token: token.ownerB!, businessId: ids.bizB, catalogue: true };
    const currentContact = await get('/b2b/catalogue/contacts', catalogueB);
    const unpublished = { publish: false } as const;
    const savedContact = await request('/b2b/catalogue/contacts', { ...catalogueB, method: 'PUT', body: {
      version: (currentContact.body.data as { version: number }).version,
      telephone: unpublished, email: { publish: true, value: 'partners@example.test' }, whatsapp: unpublished, website: unpublished, address: unpublished,
    } });
    expect(savedContact.status).toBe(200);
    const partnerCard = `/b2b/catalogue/partner-contacts/${partnership.partnershipId}`;
    expect((await get(partnerCard, { token: token.ownerA!, businessId: ids.bizA, catalogue: true })).body.data).toMatchObject({ email: 'partners@example.test' });
    expect((await get(partnerCard, { token: token.outsider!, businessId: ids.bizA, catalogue: true })).status).toBe(403);

    const readA = () => get(messagesPath, { token: token.ownerA!, businessId: ids.bizA });
    const readB = () => get(messagesPath, { token: token.ownerB!, businessId: ids.bizB });
    expect((await readB()).status).toBe(200);
    await client.query("UPDATE business_subscriptions SET plan_id=(SELECT id FROM subscription_plans WHERE key='starter') WHERE business_id=$1", [ids.bizB]);
    expect(await readB()).toMatchObject({ status: 403, body: { error: { code: 'ENTITLEMENT_REQUIRED' } } });
    expect(await readA()).toMatchObject({ status: 409, body: { error: { code: 'B2B_COUNTERPARTY_NOT_ENTITLED' } } });
    expect((await get('/b2b/unread', { token: token.ownerB!, businessId: ids.bizB })).status).toBe(403);
    await client.query("UPDATE business_subscriptions SET plan_id=(SELECT id FROM subscription_plans WHERE key='growth') WHERE business_id=$1", [ids.bizB]);
    expect(JSON.stringify((await readB()).body.data)).toContain('synthetic verified message');

    // Verification is lost by the OTHER partner (revoked): new activity stops for both sides immediately.
    await client.query(`update business_verifications set state='revoked', version=version+1, verified_at=null, expires_at=null where business_id=$1`, [ids.bizB]);
    const blocked = await post(messagesPath, { token: token.ownerA!, businessId: ids.bizA, body: { body: 'synthetic blocked message' } });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error?.code).toBe('B2B_VERIFICATION_REQUIRED');
    const history = await get(messagesPath, { token: token.ownerA!, businessId: ids.bizA });
    expect(history.status).toBe(403);
    expect(JSON.stringify(history.body)).not.toContain('synthetic verified message');
    const preserved = await client.query('SELECT body FROM b2b_messages WHERE partnership_id=$1', [partnership.partnershipId]);
    expect(preserved.rows).toEqual([{ body: 'synthetic verified message' }]);
    const [biz] = (await client.query('select status from businesses where id=$1', [ids.bizB])).rows;
    expect(biz.status).toBe('active'); // the account itself is untouched
  });
});
