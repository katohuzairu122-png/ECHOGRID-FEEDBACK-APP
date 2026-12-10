import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { BusinessService } from '../../src/businesses/business.service';
import { LoyaltyProgramService } from '../../src/loyalty/programs/program.service';
import { CustomerMembershipService } from '../../src/customer-relationships/customer-membership.service';
import { LegalDocumentService } from '../../src/legal/legal-document.service';
import { LegalAcceptanceService } from '../../src/legal/legal-acceptance.service';
import { LoyaltyJoinDisclosureService } from '../../src/legal/loyalty-join-disclosure.service';
import { appDbOf } from '../helpers/runtime-db';

/**
 * LEGAL-CENTER-01E against REAL Postgres (a disposable database; never shared): the programme-specific disclosure recorded with the existing
 * join_loyalty consent. Inert when the gate is off; required and digest-pinned when on; a changed programme version or newly published Terms makes a
 * previously shown disclosure stale. All text is synthetic; no existing consent record is modified.
 */
type DisclosureMeta = {
  digest: string; programmeId: string | null; programmeType: string | null; programmeVersion: number | null;
  termsVersionId: string | null; privacyVersionId: string | null; locale: string;
};

describe.skipIf(!process.env.DATABASE_URL)('LEGAL-CENTER-01E programme join disclosure (real Postgres)', () => {
  const run = randomUUID().slice(0, 8);
  let client: Client;
  let repos: ReturnType<typeof createRepositories>;
  let programmes: LoyaltyProgramService;
  let legal: LegalDocumentService;
  let ownerId = '', author = '', reviewer = '', publisher = '';
  let businessId = '', bareBusinessId = '';

  const makeUser = (label: string, platformRole?: string) => client.query<{ id: string }>(
    'INSERT INTO users(email,password_hash,full_name,status,platform_role) VALUES($1,$2,$3,$4,$5) RETURNING id',
    [`lc01e-${label}-${run}@example.test`, 'unused', label, 'active', platformRole ?? null]).then((r) => r.rows[0]!.id);
  const customer = async () => (await repos.customers.create({ phone: `+1587${Math.floor(Math.random() * 9_000_000 + 1_000_000)}`, phoneVerifiedAt: new Date() })).id;

  async function publish(slug: 'terms-of-service' | 'privacy-policy', title: string) {
    const open = (await client.query<{ id: string; status: string }>(
      `SELECT v.id, v.status FROM legal_document_versions v JOIN legal_documents d ON d.id = v.document_id
        WHERE d.slug=$1 AND v.locale='en' AND v.jurisdiction='GLOBAL' AND v.status IN ('draft','in_review','approved')`, [slug])).rows[0];
    let id = open?.id; let status = open?.status;
    if (!id) { id = (await legal.createDraft(author, { slug, locale: 'en', jurisdiction: 'GLOBAL', title, body: 'SYNTHETIC TEST TEXT ONLY.' })).id; status = 'draft'; }
    if (status === 'draft') { await legal.submit(id, author); status = 'in_review'; }
    if (status === 'in_review') { await legal.approve(id, reviewer, 'synthetic-ref'); status = 'approved'; }
    await legal.publish(id, publisher, '2027-01-01');
    return id;
  }

  const disclosure = (enabled: boolean) => {
    const db = appDbOf(buildDb(client));
    return new LoyaltyJoinDisclosureService(db, { enabled, legal: new LegalAcceptanceService(db, { enabled }) });
  };
  const members = (enabled: boolean) => new CustomerMembershipService(appDbOf(buildDb(client)), { disclosure: disclosure(enabled) });
  const grantMeta = async (customerId: string, business: string) => (await client.query<{ consent_version: string; metadata: { disclosure?: DisclosureMeta } }>(
    `SELECT consent_version, metadata FROM consent_grants WHERE customer_id=$1 AND business_id=$2 AND purpose='join_loyalty'`, [customerId, business])).rows[0];
  const memberships = async (customerId: string) => Number((await client.query('SELECT count(*)::int n FROM business_customer_memberships WHERE customer_id=$1', [customerId])).rows[0].n);
  const joinInput = (customerId: string, business: string, extra: Record<string, unknown> = {}) => ({
    customerId, businessId: business, onboardingSource: 'integration_test', onboardingReference: `lc01e-${run}`, consentVersion: 'v1' as const, ...extra,
  });

  beforeAll(async () => {
    const target = new URL(process.env.DATABASE_URL!);
    if (!['localhost', '127.0.0.1'].includes(target.hostname)) throw new Error('LC-01E test requires a disposable loopback PostgreSQL database.');
    client = new Client({ connectionString: process.env.DATABASE_URL }); await client.connect();
    const db = buildDb(client);
    repos = createRepositories(db);
    programmes = new LoyaltyProgramService(appDbOf(db));
    legal = new LegalDocumentService(db);
    [author, reviewer, publisher] = [await makeUser('a', 'admin'), await makeUser('r', 'admin'), await makeUser('p', 'admin')];
    ownerId = await makeUser('owner');
    const bs = new BusinessService(appDbOf(db));
    businessId = (await bs.createBusiness({ name: `LC01E Café ${run}` } as never, ownerId)).businessId;
    bareBusinessId = (await bs.createBusiness({ name: `LC01E Bare ${run}` } as never, ownerId)).businessId;
    const draft = await programmes.createDraft(businessId, ownerId, { type: 'LP-02', config: { pointsPerPurchase: 2 } });
    await programmes.validate(businessId, ownerId, draft.id);
    await programmes.activate(businessId, ownerId, draft.id);
    await publish('terms-of-service', 'SYNTHETIC terms'); await publish('privacy-policy', 'SYNTHETIC privacy');
  });
  afterAll(async () => { await client.end(); });

  it('gate off: nothing is built, the join works as today and records no disclosure', async () => {
    expect(await disclosure(false).build(businessId, 'en')).toBeNull();
    const c = await customer();
    await members(false).join(joinInput(c, businessId));
    const g = await grantMeta(c, businessId);
    expect(g?.consent_version).toBe('v1');
    expect(g?.metadata.disclosure).toBeUndefined();
  });

  it('gate on: the disclosure names the business, programme version and the published Terms/Privacy versions', async () => {
    const built = (await disclosure(true).build(businessId, 'en'))!;
    expect(built.disclosure.business).toEqual({ id: businessId, name: `LC01E Café ${run}` });
    expect(built.disclosure.programme).toMatchObject({ type: 'LP-02', version: 1, legacy: false });
    expect(built.disclosure.terms).not.toBeNull();
    expect(built.disclosure.digest).toMatch(/^[0-9a-f]{64}$/);
    expect((await disclosure(true).build(businessId, 'en'))!.disclosure.digest).toBe(built.disclosure.digest); // deterministic
  });

  it('gate on: a join without the disclosure is refused (422) and writes nothing; a wrong digest is stale (409)', async () => {
    const c = await customer();
    await expect(members(true).join(joinInput(c, businessId))).rejects.toMatchObject({ status: 422, code: 'JOIN_DISCLOSURE_REQUIRED' });
    await expect(members(true).join(joinInput(c, businessId, { disclosureDigest: 'a'.repeat(64) }))).rejects.toMatchObject({ status: 409, code: 'JOIN_DISCLOSURE_STALE' });
    expect(await memberships(c)).toBe(0);
    expect(await grantMeta(c, businessId)).toBeUndefined();
  });

  it('gate on: the accepted join pins the exact disclosure in the existing consent grant (consent wording version unchanged)', async () => {
    const built = (await disclosure(true).build(businessId, 'en'))!;
    const c = await customer();
    await members(true).join(joinInput(c, businessId, { disclosureDigest: built.disclosure.digest, locale: 'en' }));
    const g = (await grantMeta(c, businessId))!;
    expect(g.consent_version).toBe('v1');
    expect(g.metadata.disclosure).toMatchObject({
      digest: built.disclosure.digest, programmeType: 'LP-02', programmeVersion: 1, locale: 'en',
      termsVersionId: built.record.termsVersionId, privacyVersionId: built.record.privacyVersionId,
    });
    expect(g.metadata.disclosure?.programmeId).toBe(built.record.programmeId);
  });

  it('a new programme version makes a previously shown disclosure stale', async () => {
    const shown = (await disclosure(true).build(businessId, 'en'))!;
    const active = (await programmes.list(businessId)).find((p) => p.status === 'active')!;
    await programmes.saveConfig(businessId, ownerId, active.id, { pointsPerPurchase: 3 });
    const now = (await disclosure(true).build(businessId, 'en'))!;
    expect(now.disclosure.digest).not.toBe(shown.disclosure.digest);
    const c = await customer();
    await expect(members(true).join(joinInput(c, businessId, { disclosureDigest: shown.disclosure.digest }))).rejects.toMatchObject({ code: 'JOIN_DISCLOSURE_STALE' });
    await members(true).join(joinInput(c, businessId, { disclosureDigest: now.disclosure.digest }));
    expect((await grantMeta(c, businessId))!.metadata.disclosure?.programmeVersion).toBe(2);
  });

  it('newly published Terms make a previously shown disclosure stale', async () => {
    const shown = (await disclosure(true).build(bareBusinessId, 'en'))!;
    await publish('terms-of-service', 'SYNTHETIC terms v-next');
    const now = (await disclosure(true).build(bareBusinessId, 'en'))!;
    expect(now.disclosure.digest).not.toBe(shown.disclosure.digest);
    const c = await customer();
    await expect(members(true).join(joinInput(c, bareBusinessId, { disclosureDigest: shown.disclosure.digest }))).rejects.toMatchObject({ code: 'JOIN_DISCLOSURE_STALE' });
  });

  it('a business with no active programme still records an honest disclosure (programme null), and earlier consent rows are untouched', async () => {
    const before = (await client.query(`SELECT count(*)::int n, max(created_at) m FROM consent_grants WHERE purpose='join_loyalty' AND business_id=$1`, [businessId])).rows[0];
    const built = (await disclosure(true).build(bareBusinessId, 'en'))!;
    expect(built.disclosure.programme).toBeNull();
    const c = await customer();
    await members(true).join(joinInput(c, bareBusinessId, { disclosureDigest: built.disclosure.digest }));
    const g = (await grantMeta(c, bareBusinessId))!;
    expect(g.metadata.disclosure).toMatchObject({ programmeId: null, programmeType: null, programmeVersion: null });
    const after = (await client.query(`SELECT count(*)::int n, max(created_at) m FROM consent_grants WHERE purpose='join_loyalty' AND business_id=$1`, [businessId])).rows[0];
    expect(after).toEqual(before);
  });
});
