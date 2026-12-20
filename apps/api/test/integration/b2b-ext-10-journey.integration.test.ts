import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHash, randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { BusinessProfileService, type ProfileActor } from '../../src/business-profile/business-profile.service';
import { RoleProvisioningService } from '../../src/rbac/role-provisioning.service';
import { B2bParticipationService } from '../../src/b2b/b2b-participation.service';
import { appDbOf } from '../helpers/runtime-db';
import { B2bCatalogueService } from '../../src/b2b/b2b-catalogue.service';
import { B2bInquiriesService } from '../../src/b2b/b2b-inquiries.service';
import { B2bCommercialContactsService } from '../../src/b2b/b2b-commercial-contacts';

/**
 * B2B-EXT-10 block 1: the complete commercial journey against REAL Postgres through the real services
 * (profile opt-in, listing review, discovery, inquiry, reply, reads, contact consent and revocation, report,
 * close and block). Synthetic data only; every business is created here and left soft-deleted at the end.
 */
describe.skipIf(!process.env.DATABASE_URL)('B2B-EXT-10 commercial journey (integration)', () => {
  const run = [...randomUUID().replace(/-/g, '')].slice(0, 8).map((c) => 'ghijklmnop'[parseInt(c, 16) % 10]).join('');
  let admin: Client;
  let db: ReturnType<typeof buildDb>;
  let repos: ReturnType<typeof createRepositories>;
  let profiles: BusinessProfileService;
  let termsVersionId: string;
  let syntheticTerms: string | null = null;
  let termsVersionName: string;
  let participation: B2bParticipationService;
  let ownerUser: string;
  let moderator: string;
  const biz = {} as Record<'supplier' | 'buyer' | 'starter' | 'outsider', string>;
  const handle = {} as Record<keyof typeof biz, string>;
  const actor = (businessId: string) => ({ businessId, userId: ownerUser });
  const q = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await admin.query(sql, params)).rows as T[];
  const errorCode = async (promise: Promise<unknown>) => {
    try { await promise; } catch (error) { return (error as { code?: string }).code ?? 'NO_CODE'; }
    return 'NO_ERROR';
  };

  async function setPlan(businessId: string, key: string) {
    await q(`INSERT INTO business_subscriptions (business_id, plan_id, status, current_period_end)
      SELECT $1, id, 'active', now() + interval '30 days' FROM subscription_plans WHERE key = $2
      ON CONFLICT (business_id) DO UPDATE SET plan_id = EXCLUDED.plan_id, status = 'active', trial_ends_at = NULL, current_period_end = EXCLUDED.current_period_end`, [businessId, key]);
  }

  async function makeBusiness(key: keyof typeof biz, plan: string, opts: { enrolled: boolean }) {
    const b = await repos.businesses.create({ name: `Extten ${run} ${key}`, slug: `ext10-${run}-${key}` });
    biz[key] = b.id;
    await q('UPDATE businesses SET category_id = (SELECT id FROM business_categories LIMIT 1) WHERE id = $1', [b.id]);
    const draft = await profiles.saveDraft(b.id, { userId: ownerUser, role: 'business' } as ProfileActor, {
      websiteUrl: `https://example.test/${key}`,
      translations: [{ locale: 'en', displayName: `Extten ${run} ${key}`, summary: 'Synthetic summary', description: 'Synthetic description.' }],
      locations: [{ kind: 'place', label: 'Main site', countryCode: 'GB', city: 'London' }],
    });
    const submitted = await profiles.submit(b.id, { userId: ownerUser, role: 'business' } as ProfileActor, draft.revisionId!);
    await profiles.approve(submitted.revisionId!, { userId: moderator, role: 'platform_admin' } as ProfileActor, submitted.digest);
    handle[key] = (await q<{ profile_handle: string }>('SELECT profile_handle FROM business_public_profiles WHERE business_id = $1', [b.id]))[0]!.profile_handle;
    await setPlan(b.id, plan);
    if (!opts.enrolled) return;
    await q('INSERT INTO business_verifications(business_id) VALUES ($1) ON CONFLICT DO NOTHING', [b.id]);
    for (const state of ['pending', 'under_review', 'verified']) {
      await q(`UPDATE business_verifications SET state=$2, version=version+1,
        verified_at = CASE WHEN $2='verified' THEN now() END, expires_at = CASE WHEN $2='verified' THEN now() + interval '300 days' END
        WHERE business_id=$1 AND state <> $2`, [b.id, state]);
    }
    const roles = await new RoleProvisioningService(repos).seedDefaultRoles(b.id, ownerUser);
    await repos.userBusinessRoles.grant({ userId: ownerUser, businessId: b.id, branchId: null, roleId: roles.Owner, createdBy: ownerUser });
    const { acceptanceRef } = await participation.recordAcceptance({ businessId: b.id, authenticatedUserId: ownerUser, termsVersion: termsVersionName });
    await participation.enroll({ businessId: b.id, consentingUserId: ownerUser, platformAdminId: moderator, termsVersion: termsVersionName, acceptanceRef });
  }

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL });
    await admin.connect();
    db = buildDb(admin);
    repos = createRepositories(db);
    profiles = new BusinessProfileService(db);
    const user = async (label: string, platformRole: string | null = null) =>
      (await q<{ id: string }>('INSERT INTO users(email,password_hash,full_name,status,platform_role) VALUES($1,$2,$3,$4,$5) RETURNING id', [`ext10-${label}-${run}@example.test`, 'unused', label, 'active', platformRole]))[0]!.id;
    ownerUser = await user('owner');
    moderator = await user('moderator', 'admin');
    participation = new B2bParticipationService(appDbOf(db), async () => undefined);
    const existing = (await q<{ id: string; version: string }>("SELECT id, version FROM b2b_terms_versions WHERE state = 'active' ORDER BY effective_at DESC LIMIT 1"))[0];
    if (existing) { termsVersionId = existing.id; termsVersionName = existing.version; }
    else {
      const text = `Synthetic Extten terms ${run}`;
      const digest = createHash('sha256').update(text).digest('hex');
      syntheticTerms = `extten-${run}`;
      termsVersionName = syntheticTerms;
      termsVersionId = (await q<{ id: string }>("INSERT INTO b2b_terms_versions (version, terms_digest, state) VALUES ($1,$2,'draft') RETURNING id", [syntheticTerms, digest]))[0]!.id;
      await q('INSERT INTO b2b_terms_documents (terms_version_id, terms_text, authored_by_user_id) VALUES ($1,$2,$3)', [termsVersionId, text, moderator]);
      await q("UPDATE b2b_terms_versions SET state = 'active', effective_at = now() WHERE id = $1", [termsVersionId]);
    }
    await makeBusiness('supplier', 'growth', { enrolled: true });
    await makeBusiness('buyer', 'business', { enrolled: true });
    await makeBusiness('starter', 'starter', { enrolled: true });
    await makeBusiness('outsider', 'growth', { enrolled: false });
  });

  afterAll(async () => {
    for (const id of Object.values(biz)) await q('UPDATE businesses SET is_deleted = true WHERE id = $1', [id]);
    // The guard allows active -> retired only; leave no synthetic terms active for later suites.
    if (syntheticTerms) await q("UPDATE b2b_terms_versions SET state = 'retired', retired_at = now() WHERE version = $1 AND state = 'active'", [syntheticTerms]);
    await admin.end();
  });

  const catalogue = () => new B2bCatalogueService(db as never);
  const inquiries = () => new B2bInquiriesService(db as never);
  const contacts = () => new B2bCommercialContactsService(db as never, true);
  const search = (as: keyof typeof biz, filters: Record<string, unknown> = {}) =>
    catalogue().search(biz[as], { q: `Extten ${run}`, limit: 20, offset: 0, ...filters } as never);
  let listingId: string;
  let listingVersion: number;
  let inquiryId: string;

  it('keeps a business out of discovery until it opts in and an approved listing exists', async () => {
    const draft = await catalogue().create(actor(biz.supplier), {
      kind: 'product_sold', name: `Extten ${run} oat flour`, description: 'Stone-milled oat flour in 25kg sacks.',
      unit: 'sack', availability: 'available', coverage: 'United Kingdom', imageAssetId: null,
    });
    listingId = draft.id; listingVersion = draft.version;
    expect(draft.status).toBe('draft');
    expect((await search('buyer')).data).toEqual([]);

    const submitted = await catalogue().change(actor(biz.supplier), listingId, listingVersion, 'submit');
    listingVersion = submitted.version;
    expect(submitted.status).toBe('pending');
    expect((await search('buyer')).data).toEqual([]);
    expect((await catalogue().listPending(50, 0)).map((row) => row.id)).toContain(listingId);

    const approved = await catalogue().moderate(moderator, listingId, listingVersion, 'approve', 'Synthetic review passed');
    listingVersion = approved.version;
    expect(approved.status).toBe('published');
    // Published, but the business has not opted in to commercial discovery yet.
    expect((await search('buyer')).data).toEqual([]);

    const profile = await catalogue().updateProfile(actor(biz.supplier), { discoverable: true, classifications: ['supplier', 'manufacturer'], version: 1 });
    expect(profile).toMatchObject({ discoverable: true, classifications: ['supplier', 'manufacturer'] });
  });

  it('shows the full listing to an entitled buyer and only the free projection to a Starter business', async () => {
    const full = await search('buyer');
    expect(full.full).toBe(true);
    expect(full.data).toHaveLength(1);
    expect(full.data[0]).toMatchObject({ id: listingId, handle: handle.supplier, description: 'Stone-milled oat flour in 25kg sacks.', coverage: 'United Kingdom' });
    expect(JSON.stringify(full)).not.toContain(biz.supplier);

    const free = await search('starter');
    expect(free.full).toBe(false);
    expect(free.data).toHaveLength(1);
    expect(Object.keys(free.data[0]!)).not.toContain('description');
    expect(Object.keys(free.data[0]!)).not.toContain('coverage');

    expect((await search('buyer', { classification: 'distributor' })).data).toEqual([]);
    expect((await search('buyer', { classification: 'manufacturer', city: 'London' })).data).toHaveLength(1);
    expect(await errorCode(search('outsider'))).toBe('B2B_VERIFICATION_REQUIRED');
  });

  it('refuses informal contact details in listings and in inquiry text', async () => {
    expect(await errorCode(catalogue().create(actor(biz.supplier), {
      kind: 'product_sold', name: 'Reach me on +44 7700 900123', description: 'x', unit: null, availability: 'available', coverage: null, imageAssetId: null,
    }))).not.toBe('NO_ERROR');
    expect(await errorCode(inquiries().open(actor(biz.buyer), handle.supplier, null, `k-bad-${run}`, 'Email me at someone@example.com'))).not.toBe('NO_ERROR');
  });

  it('refuses an inquiry until the recipient opts in, then opens it once (idempotent) and notifies without content', async () => {
    expect(await errorCode(inquiries().open(actor(biz.buyer), handle.supplier, listingId, `k1-${run}`, 'Do you ship pallets?'))).toBe('B2B_NOT_FOUND');
    expect(await inquiries().setPreference(actor(biz.supplier), true)).toEqual({ accepting: true });
    expect(await errorCode(inquiries().open(actor(biz.starter), handle.supplier, listingId, `k2-${run}`, 'Hello'))).toBe('ENTITLEMENT_REQUIRED');

    const opened = await inquiries().open(actor(biz.buyer), handle.supplier, listingId, `k3-${run}`, 'Do you ship pallets?');
    expect(opened.created).toBe(true);
    inquiryId = opened.id;
    const replay = await inquiries().open(actor(biz.buyer), handle.supplier, listingId, `k3-${run}`, 'Do you ship pallets?');
    expect(replay).toMatchObject({ id: inquiryId, created: false });
    expect(await errorCode(inquiries().open(actor(biz.buyer), handle.supplier, listingId, `k3-${run}`, 'A different message'))).toBe('B2B_IDEMPOTENCY_CONFLICT');
    expect(await errorCode(inquiries().open(actor(biz.buyer), handle.supplier, listingId, `k4-${run}`, 'A second parallel inquiry'))).toBe('B2B_INQUIRY_ALREADY_OPEN');

    const notices = await q<{ subject: string; body: string }>("SELECT subject, body FROM b2b_notifications WHERE recipient_business_id = $1 AND resource_id = $2", [biz.supplier, inquiryId]);
    expect(notices).toHaveLength(1);
    expect(JSON.stringify(notices)).not.toContain('pallets');
  });

  it('shows the inquiry in the recipient inbox with an unread count, then tracks reads and replies', async () => {
    const inbox = await inquiries().inbox(actor(biz.supplier), 20, 0, 'incoming');
    expect(inbox.data).toHaveLength(1);
    expect(inbox.data[0]).toMatchObject({ id: inquiryId, kind: 'inquiry', direction: 'incoming', status: 'open', listingName: `Extten ${run} oat flour` });
    expect(Number(inbox.data[0]!.unread)).toBe(1);
    expect(await inquiries().inbox(actor(biz.buyer), 20, 0, 'incoming').then((r) => r.data)).toEqual([]);

    const thread = await inquiries().read(actor(biz.supplier), inquiryId, 50, 0);
    expect(thread.data).toHaveLength(1);
    await inquiries().markRead(actor(biz.supplier), inquiryId, thread.data.map((m) => m.id));
    expect(Number((await inquiries().inbox(actor(biz.supplier), 20, 0, 'incoming')).data[0]!.unread)).toBe(0);

    await inquiries().reply(actor(biz.supplier), inquiryId, 'Yes, pallets ship within three days.');
    const buyerInbox = await inquiries().inbox(actor(biz.buyer), 20, 0, 'outgoing');
    expect(buyerInbox.data[0]).toMatchObject({ id: inquiryId, direction: 'outgoing' });
    expect(Number(buyerInbox.data[0]!.unread)).toBe(1);
    expect(await errorCode(inquiries().read({ businessId: biz.outsider, userId: ownerUser }, inquiryId, 50, 0))).toBe('B2B_NOT_FOUND');
    expect(await inquiries().totals(biz.buyer, ownerUser)).toMatchObject({ outgoing: 1, unread: 1 });
  });

  it('publishes contact fields only with per-field consent, and revocation takes effect immediately', async () => {
    expect(await errorCode(contacts().read(biz.buyer, handle.supplier))).toBe('B2B_NOT_FOUND');
    await contacts().publish(biz.supplier, ownerUser, {
      version: 0, telephone: { publish: true, value: '+442071234567' }, email: { publish: false },
      whatsapp: { publish: false }, website: { publish: false }, address: { publish: false },
    });
    expect(await contacts().read(biz.buyer, handle.supplier)).toMatchObject({ telephone: '+442071234567', email: null, whatsapp: null });
    expect(await errorCode(contacts().read(biz.starter, handle.supplier))).toBe('ENTITLEMENT_REQUIRED');
    await contacts().publish(biz.supplier, ownerUser, {
      version: 1, telephone: { publish: false }, email: { publish: false },
      whatsapp: { publish: false }, website: { publish: false }, address: { publish: false },
    });
    expect(await errorCode(contacts().read(biz.buyer, handle.supplier))).toBe('B2B_NOT_FOUND');
  });

  it('lets the recipient report, close and block; a blocked pair loses all private access but keeps its exit record', async () => {
    const report = await inquiries().report(actor(biz.supplier), inquiryId, 'spam', 'Synthetic report');
    expect(report.status).toBe('open');
    expect((await inquiries().report(actor(biz.supplier), inquiryId, 'spam')).id).toBe(report.id);

    expect(await inquiries().closeOrBlock(actor(biz.supplier), inquiryId, false)).toEqual({ id: inquiryId, status: 'closed' });
    expect(await errorCode(inquiries().reply(actor(biz.buyer), inquiryId, 'Following up'))).toBe('B2B_INQUIRY_CLOSED');

    await inquiries().closeOrBlock(actor(biz.supplier), inquiryId, true);
    expect(await errorCode(inquiries().read(actor(biz.buyer), inquiryId, 50, 0))).toBe('B2B_NOT_FOUND');
    expect(await errorCode(inquiries().open(actor(biz.buyer), handle.supplier, null, `k5-${run}`, 'Trying again'))).toBe('B2B_NOT_FOUND');
    expect(await errorCode(contacts().read(biz.buyer, handle.supplier))).toBe('B2B_NOT_FOUND');
    expect((await inquiries().inbox(actor(biz.buyer), 20, 0, 'all')).data).toEqual([]);
    expect((await inquiries().exits(actor(biz.buyer), 20, 0)).data).toEqual([{ id: inquiryId, status: 'closed' }]);
  });

  it('records an audit trail for the whole journey and leaks no counterparty plan or contact data', async () => {
    const actions = (await q<{ action: string }>("SELECT DISTINCT action FROM audit_log WHERE business_id = ANY($1::uuid[]) AND action LIKE 'b2b.%'", [[biz.supplier, biz.buyer]])).map((r) => r.action);
    for (const expected of ['b2b.catalogue.created', 'b2b.catalogue.submit', 'b2b.catalogue.approve', 'b2b.catalogue.profile_settings',
      'b2b.inquiry.opt_in', 'b2b.inquiry.opened', 'b2b.inquiry.closed', 'b2b.inquiry.blocked', 'b2b.commercial_contact_consent']) {
      expect(actions).toContain(expected);
    }
    const stored = JSON.stringify(await q('SELECT metadata FROM audit_log WHERE business_id = ANY($1::uuid[]) AND action LIKE \'b2b.%\'', [[biz.supplier, biz.buyer]]));
    expect(stored).not.toContain('+442071234567');
    expect(stored).not.toContain('pallets');
  });
});
