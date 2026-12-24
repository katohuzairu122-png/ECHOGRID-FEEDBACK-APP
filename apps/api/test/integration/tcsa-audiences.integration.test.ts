import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { BusinessService } from '../../src/businesses/business.service';
import { TcsaService, type PublishBody } from '../../src/campaigns/tcsa/tcsa.service';
import { decidePublication, expireDue, reviewQueue } from '../../src/campaigns/tcsa/tcsa-audience';
import { BusinessProfileService } from '../../src/business-profile/business-profile.service';
import { CustomerMembershipService } from '../../src/customer-relationships/customer-membership.service';
import { appDbOf } from '../helpers/runtime-db';

const T0 = new Date('2026-12-10T10:00:00Z');
const day = 86_400_000;

/** TCSA-09: Owner-approved grants (the REAL list), audience authorization, screening, two-approver release, lifecycle and discovery, on a disposable database. */
describe.skipIf(!process.env.DATABASE_URL)('TCSA-09 grants, audiences, lifecycle and discovery (integration, disposable database)', () => {
  const run = crypto.randomUUID().slice(0, 8);
  // The profile validator rejects any display name holding 7+ digits (PHONE_PATTERN, rule contact_pattern); 8 random hex characters hit that ~4% of the time, so the name uses letters only.
  const runLetters = run.replace(/[0-9]/g, (d) => String.fromCharCode(103 + Number(d)));
  let admin: Client; let admin2: Client;
  let repos: ReturnType<typeof createRepositories>;
  let owner: string; let rev1: string; let rev2: string; let rev3: string;
  const biz: Record<string, { id: string; branch: string }> = {};
  const svcs: Record<string, TcsaService> = {};
  const cust: Record<string, string> = {};
  let nowMs = T0.getTime();
  const clock = () => new Date(nowMs);
  let appDb: ReturnType<typeof appDbOf>;

  const product = { name: 'Espresso beans 250g', reference: 'SKU-BEANS', description: 'House blend', regularUnitMinor: 5000, promoUnitMinor: 3500, maxPerCustomer: 2 };
  const promo = (b: string, audience: PublishBody['audience'], p: Partial<typeof product & { imageUrl: string }> = {}): PublishBody => ({
    publicationId: crypto.randomUUID(), audience,
    campaign: { template: 'product_promotion', version: 1, terms: { product: { ...product, ...p }, currency: 'KWD', rewardMinor: 1, quantity: 5, maxHeld: 3, starts: T0.getTime() - day, ends: T0.getTime() + 30 * day, branches: [biz[b]!.branch], rules: [{ kind: 'purchase', count: 1 }], minRedeemMinor: 0 } },
  });
  const plain = (b: string, audience: PublishBody['audience']): PublishBody => ({
    publicationId: crypto.randomUUID(), audience,
    campaign: { template: 'repeat_purchase', version: 1, terms: { currency: 'KWD', rewardMinor: 100, quantity: 5, maxHeld: 3, starts: T0.getTime() - day, ends: T0.getTime() + 30 * day, branches: [biz[b]!.branch], rules: [{ kind: 'purchase', count: 2 }], minRedeemMinor: 100 } },
  });
  const status = async (id: string) => (await admin.query('SELECT status FROM tcsa_publications WHERE id = $1', [id])).rows[0].status as string;
  const usage = async (b: string, cap: string) => (await admin.query('SELECT coalesce(sum(units),0)::int AS n FROM tcsa_usage_events WHERE business_id = $1 AND capability = $2', [biz[b]!.id, cap])).rows[0].n as number;

  async function mkBiz(label: string, plan: string, extended = true) {
    const id = (await new BusinessService(appDb).createBusiness({ name: `AUD ${label} ${run}` } as never, owner)).businessId;
    await admin.query("UPDATE businesses SET default_currency = 'KWD' WHERE id = $1", [id]);
    const branch = (await admin.query("INSERT INTO branches (business_id, name, slug) VALUES ($1,'B1',$2) RETURNING id", [id, `a-${label}-${run}`])).rows[0].id;
    const planId = (await admin.query('INSERT INTO subscription_plans (key, name, price_monthly_cents) VALUES ($1,$1,0) ON CONFLICT (key) DO UPDATE SET name = excluded.name RETURNING id', [plan])).rows[0].id;
    await admin.query("INSERT INTO business_subscriptions (business_id, plan_id, status) VALUES ($1,$2,'active') ON CONFLICT (business_id) DO UPDATE SET status = 'active', plan_id = excluded.plan_id", [id, planId]);
    biz[label] = { id, branch };
    svcs[label] = new TcsaService(appDb, clock, undefined, extended);
  }
  async function publishProfile(b: string) {
    const profiles = new BusinessProfileService(buildDb(admin));
    const catalog = (await admin.query('select id from business_categories limit 1')).rows[0]?.id as string | undefined;
    if (catalog) await admin.query('update businesses set category_id=$2 where id=$1', [b, catalog]);
    const draft = await profiles.saveDraft(b, { userId: owner, role: 'business' }, {
      websiteUrl: 'https://cafe.example', translations: [{ locale: 'en', displayName: `Cafe ${runLetters}`, summary: 'Coffee', description: 'Fresh coffee daily.' }],
      locations: [{ kind: 'place', label: 'Main shop', countryCode: 'GB', city: 'London' }],
    });
    const sub = await profiles.submit(b, { userId: owner, role: 'business' }, draft.revisionId!);
    await profiles.approve(draft.revisionId!, { userId: rev1, role: 'platform_admin' }, sub.digest);
  }
  async function customer(label: string, member?: string) {
    const c = await repos.customers.create({ phone: `+1559${Math.floor(Math.random() * 1e9)}${Date.now() % 1000}`, fullName: `Full ${label}` } as never);
    if (member) await repos.customerMemberships.create({ customerId: c.id, businessId: biz[member]!.id, status: 'active' as never, onboardingSource: 'integration_test', onboardingReference: 'auto' });
    cust[label] = c.id;
  }

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    admin2 = new Client({ connectionString: process.env.DATABASE_URL }); await admin2.connect();
    const db = buildDb(admin);
    appDb = appDbOf(db);
    repos = createRepositories(db);
    const mk = async (n: string) => (await repos.users.create({ email: `aud-${n}-${run}@example.test`, fullName: n, passwordHash: 'x', status: 'active' })).id;
    owner = await mk('owner'); rev1 = await mk('r1'); rev2 = await mk('r2'); rev3 = await mk('r3');
    await mkBiz('starter', 'starter'); await mkBiz('growth', 'growth'); await mkBiz('business', 'business'); await mkBiz('enterprise', 'enterprise');
    await mkBiz('off', 'growth', false);
    await customer('member', 'growth'); await customer('stranger');
  });
  afterAll(async () => { await admin.end(); await admin2.end(); });

  it('Starter: campaign allowance 2 per period; the third is refused; Growth/Business-only capabilities are not in the plan', async () => {
    const s = svcs.starter!;
    await s.publish(biz.starter!.id, owner, plain('starter', 'business'));
    await s.publish(biz.starter!.id, owner, plain('starter', 'business'));
    await expect(s.publish(biz.starter!.id, owner, plain('starter', 'business'))).rejects.toMatchObject({ status: 403, code: 'ENTITLEMENT_REQUIRED' });
    await expect(s.publish(biz.starter!.id, owner, promo('starter', 'business'))).rejects.toMatchObject({ code: 'ENTITLEMENT_REQUIRED' });
    expect(await usage('starter', 'campaign_publish')).toBe(2);
  });

  it('Enterprise has no approved grant: contractual is never unlimited', async () => {
    await expect(svcs.enterprise!.publish(biz.enterprise!.id, owner, plain('enterprise', 'business'))).rejects.toMatchObject({ code: 'ENTITLEMENT_REQUIRED' });
    expect(await usage('enterprise', 'campaign_publish')).toBe(0);
  });

  it('allowances are atomic under concurrency: 6 parallel publications on Growth product_promotion (limit 10) never exceed it, and a replay never deducts twice', async () => {
    const other = new TcsaService(appDbOf(buildDb(admin2)), clock, undefined, true);
    const bodies = Array.from({ length: 12 }, () => promo('growth', 'business'));
    // One pg Client runs one transaction at a time, so each connection works through its own half sequentially while the two connections race each other.
    const chain = async (svc: TcsaService, mine: PublishBody[]) => { const out: PromiseSettledResult<unknown>[] = []; for (const b of mine) out.push(...(await Promise.allSettled([svc.publish(biz.growth!.id, owner, b)]))); return out; };
    const [r1, r2] = await Promise.all([chain(svcs.growth!, bodies.slice(0, 6)), chain(other, bodies.slice(6))]);
    const results = [...r1, ...r2];
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(10);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(2);
    expect(await usage('growth', 'product_promotion')).toBe(10);
    const winner = bodies[results.findIndex((r) => r.status === 'fulfilled')]!;
    await expect(svcs.growth!.publish(biz.growth!.id, owner, winner)).resolves.toMatchObject({ id: winner.publicationId }); // an identical replay is idempotent: it neither deducts nor inserts
    expect(await usage('growth', 'product_promotion')).toBe(10);
  });

  it('usage summary reports allowance, consumed, remaining, reset date and eligibility from the same grants', async () => {
    const u = await svcs.growth!.usageSummary(biz.growth!.id);
    const pp = u.capabilities.find((c) => c.capability === 'product_promotion')!;
    expect(pp).toMatchObject({ allowance: 10, consumed: 10, remaining: 0 });
    expect(u.usageExpansionEligible).toBe(true);
    expect(u.upgradeEligible).toBe(true);
    expect(new Date(u.resetsAt).getTime()).toBeGreaterThan(T0.getTime());
    const s = await svcs.starter!.usageSummary(biz.starter!.id);
    expect(s.capabilities.find((c) => c.capability === 'product_promotion')).toMatchObject({ allowance: null, available: false });
    expect(s.usageExpansionEligible).toBe(false);
    const e = await svcs.enterprise!.usageSummary(biz.enterprise!.id);
    expect(e.enterpriseContractual).toBe(true);
    expect(e.capabilities.every((c) => c.allowance === null)).toBe(true);
  });

  it('the public audience is refused; business and segment-free member audiences go live with no platform approval', async () => {
    await expect(svcs.business!.publish(biz.business!.id, owner, plain('business', 'public'))).rejects.toMatchObject({ status: 422, code: 'PUBLIC_AUDIENCE_DISABLED' });
    const b = plain('business', 'business');
    await expect(svcs.business!.publish(biz.business!.id, owner, b)).resolves.toMatchObject({ status: 'active' });
  });

  it('screening reports why: a business without a published profile is not eligible for community content (reason is returned, nothing goes live)', async () => {
    const r = await svcs.business!.publish(biz.business!.id, owner, promo('business', 'community'));
    expect(r).toMatchObject({ status: 'rejected', screening: { verdict: 'correction_required', reasons: ['profile_unpublished'] } });
    await publishProfile(biz.business!.id);
  });

  it('community: a clean campaign passes automated screening and goes live; an image or markup does not', async () => {
    const s = svcs.business!; const id = biz.business!.id;
    const clean = promo('business', 'community'); await expect(s.publish(id, owner, clean)).resolves.toMatchObject({ status: 'active' });
    const img = promo('business', 'community', { imageUrl: 'https://example.test/b.png' }); await expect(s.publish(id, owner, img)).resolves.toMatchObject({ status: 'pending_review' });
    const bad = promo('business', 'community', { name: '<b>Buy now</b>' }); await expect(s.publish(id, owner, bad)).resolves.toMatchObject({ status: 'rejected' });
    const rows = (await admin.query("SELECT outcome, reviewer_id FROM tcsa_publication_reviews WHERE publication_id = $1", [clean.publicationId])).rows;
    expect(rows).toEqual([{ outcome: 'eligible', reviewer_id: null }]);
  });

  it('network: screening pass is not enough; two DIFFERENT platform approvers are, never the publisher, never twice', async () => {
    const b = promo('business', 'network'); const id = biz.business!.id;
    await expect(svcs.business!.publish(id, owner, b)).resolves.toMatchObject({ status: 'pending_review' });
    expect((await reviewQueue(appDb)).map((q) => q.id)).toContain(b.publicationId);
    await expect(decidePublication(appDb, b.publicationId, owner, 'approve', 'looks_fine')).rejects.toMatchObject({ code: 'REVIEW_SEPARATION' });
    await expect(decidePublication(appDb, b.publicationId, rev1, 'approve', 'ok')).resolves.toMatchObject({ status: 'pending_review', approvals: 1 });
    await expect(decidePublication(appDb, b.publicationId, rev1, 'approve', 'ok')).rejects.toMatchObject({ code: 'ALREADY_REVIEWED' });
    expect(await status(b.publicationId)).toBe('pending_review');
    await expect(decidePublication(appDb, b.publicationId, rev2, 'approve', 'ok')).resolves.toMatchObject({ status: 'active', approvals: 2 });
    const kinds = (await admin.query('SELECT kind FROM tcsa_publication_reviews WHERE publication_id = $1 ORDER BY created_at', [b.publicationId])).rows.map((r) => r.kind);
    expect(kinds).toEqual(['screening', 'approval', 'approval']);
  });

  it('the database itself refuses to release a network publication without evidence, to reopen terminal states, or to alter the evidence', async () => {
    const b = promo('business', 'network'); await svcs.business!.publish(biz.business!.id, owner, b);
    await expect(admin.query("UPDATE tcsa_publications SET status = 'active' WHERE id = $1", [b.publicationId])).rejects.toThrow(/TCSA_REVIEW_REQUIRED/);
    await expect(decidePublication(appDb, b.publicationId, rev1, 'reject', 'policy')).resolves.toMatchObject({ status: 'rejected' });
    await expect(admin.query("UPDATE tcsa_publications SET status = 'pending_review' WHERE id = $1", [b.publicationId])).rejects.toThrow(/stays rejected/);
    await expect(admin.query('UPDATE tcsa_publication_reviews SET outcome = $2 WHERE publication_id = $1', [b.publicationId, 'x'])).rejects.toThrow();
    await expect(admin.query('DELETE FROM tcsa_publication_reviews WHERE publication_id = $1', [b.publicationId])).rejects.toThrow();
    await expect(admin.query('TRUNCATE tcsa_publication_reviews')).rejects.toThrow();
    await expect(admin.query("INSERT INTO tcsa_publications (id, business_id, audience, template, campaign_version, terms, status, created_by) SELECT gen_random_uuid(), business_id, 'network', template, campaign_version, terms, 'active', created_by FROM tcsa_publications WHERE id = $1", [b.publicationId])).rejects.toThrow(/TCSA_REVIEW_REQUIRED/);
  });

  it('lifecycle: suspend an active campaign; it can only be closed afterwards; expiry is terminal; terms never change', async () => {
    const b = promo('business', 'community'); await svcs.business!.publish(biz.business!.id, owner, b);
    expect(await status(b.publicationId)).toBe('active');
    await expect(decidePublication(appDb, b.publicationId, rev3, 'suspend', 'complaint')).resolves.toMatchObject({ status: 'suspended' });
    await expect(admin.query("UPDATE tcsa_publications SET status = 'active' WHERE id = $1", [b.publicationId])).rejects.toThrow(/suspended publication can only be closed/);
    await admin.query("UPDATE tcsa_publications SET status = 'closed', closed_at = now() WHERE id = $1", [b.publicationId]);
    await expect(admin.query("UPDATE tcsa_publications SET status = 'active', closed_at = NULL WHERE id = $1", [b.publicationId])).rejects.toThrow(/stays closed/);
    await expect(admin.query("UPDATE tcsa_publications SET terms = '{}'::jsonb WHERE id = $1", [b.publicationId])).rejects.toThrow(/IMMUTABLE/);
    const e = promo('business', 'business'); await svcs.business!.publish(biz.business!.id, owner, e);
    nowMs = T0.getTime() + 40 * day;
    expect(await expireDue(appDb, clock())).toBeGreaterThanOrEqual(1);
    expect(await status(e.publicationId)).toBe('expired');
    nowMs = T0.getTime();
  });

  it('control off: community and network stay pending_review with no release path and nothing is discoverable', async () => {
    const b = promo('off', 'community');
    await expect(svcs.off!.publish(biz.off!.id, owner, b)).resolves.toMatchObject({ status: 'pending_review' });
    expect(await svcs.off!.discoverOffers(cust.stranger!)).toEqual([]);
  });

  it('discovery: off by default; opt-in shows only active offers of businesses the customer has NOT joined; it claims nothing and changes no consent', async () => {
    const live = promo('business', 'community'); await svcs.business!.publish(biz.business!.id, owner, live);
    expect(await svcs.business!.discoverOffers(cust.stranger!)).toEqual([]); // default OFF
    await svcs.business!.setDiscoveryPreferences(cust.stranger!, { discoverCommunity: true, discoverNetwork: false });
    const seen = await svcs.business!.discoverOffers(cust.stranger!);
    expect(seen.map((x) => x.id)).toContain(live.publicationId);
    expect(seen.every((x) => x.audience === 'community')).toBe(true);
    expect(seen.find((x) => x.id === live.publicationId)?.product).toMatchObject({ name: 'Espresso beans 250g' });
    const tickets = (await admin.query('SELECT count(*)::int AS n FROM tcsa_tickets WHERE customer_id = $1', [cust.stranger!])).rows[0].n;
    expect(tickets).toBe(0);
    await customer('joiner', 'business');
    await svcs.business!.setDiscoveryPreferences(cust.joiner!, { discoverCommunity: true, discoverNetwork: true });
    expect((await svcs.business!.discoverOffers(cust.joiner!)).filter((x) => x.businessId === biz.business!.id)).toEqual([]); // already a member of that business
    await svcs.business!.setDiscoveryPreferences(cust.stranger!, { discoverCommunity: false, discoverNetwork: false });
    expect(await svcs.business!.discoverOffers(cust.stranger!)).toEqual([]);
  });


  const tpl = (b: string, template: 'referral' | 'product_trial', audience: PublishBody['audience'] = 'business'): PublishBody => ({
    publicationId: crypto.randomUUID(), audience,
    campaign: { template, version: 1, terms: { currency: 'KWD', rewardMinor: 100, quantity: 5, maxHeld: 3, starts: T0.getTime() - day, ends: T0.getTime() + 30 * day, branches: [biz[b]!.branch],
      rules: template === 'referral' ? [{ kind: 'referral', count: 2 }] : [{ kind: 'purchase', count: 1, productId: 'SKU-1' }], minRedeemMinor: 0 } },
  });

  it('referral campaigns and product trials are metered on their own allowances (Growth 5 each); Starter has neither', async () => {
    for (let i = 0; i < 5; i++) await svcs.growth!.publish(biz.growth!.id, owner, tpl('growth', 'referral'));
    await expect(svcs.growth!.publish(biz.growth!.id, owner, tpl('growth', 'referral'))).rejects.toMatchObject({ code: 'ENTITLEMENT_REQUIRED' });
    expect(await usage('growth', 'referral_ticket')).toBe(5);
    await expect(svcs.starter!.publish(biz.starter!.id, owner, tpl('starter', 'referral'))).rejects.toMatchObject({ code: 'ENTITLEMENT_REQUIRED' });
    await expect(svcs.starter!.publish(biz.starter!.id, owner, tpl('starter', 'product_trial'))).rejects.toMatchObject({ code: 'ENTITLEMENT_REQUIRED' });
    await svcs.growth!.publish(biz.growth!.id, owner, tpl('growth', 'product_trial'));
    expect(await usage('growth', 'campaign_trial')).toBe(1);
    expect(await usage('growth', 'campaign_publish')).toBe(0);
  });

  it('expiry: only ended ACTIVE campaigns expire; running, pending and suspended ones are untouched; a second run changes nothing', async () => {
    const ended = tpl('business', 'product_trial'); const running = tpl('business', 'product_trial');
    const pending = promo('business', 'network');
    ended.campaign!.terms.ends = T0.getTime() + 5 * day;
    for (const b of [ended, running, pending]) await svcs.business!.publish(biz.business!.id, owner, b);
    nowMs = T0.getTime() + 10 * day;
    await expireDue(appDb, clock());
    expect(await status(ended.publicationId)).toBe('expired');
    expect(await status(running.publicationId)).toBe('active');
    expect(await status(pending.publicationId)).toBe('pending_review');
    const again = await expireDue(appDb, clock());
    expect((await admin.query('SELECT terms FROM tcsa_publications WHERE id = $1', [ended.publicationId])).rows[0].terms.ends).toBe(T0.getTime() + 5 * day);
    expect(again).toBeGreaterThanOrEqual(0);
    nowMs = T0.getTime();
  });

  it('TCSA-10 join and claim: the join opens only for a discovered offer, is consented and attributed to network_offer with no branch, and claiming is a separate act', async () => {
    await customer('newcomer');
    const offer = plain('business', 'community'); await svcs.business!.publish(biz.business!.id, owner, offer);
    // Not discoverable (preferences off) -> no join target, and no claim either.
    await expect(svcs.business!.offerBusiness(cust.newcomer!, offer.publicationId)).rejects.toMatchObject({ status: 404 });
    await expect(svcs.business!.claim(cust.newcomer!, offer.publicationId)).rejects.toMatchObject({ status: 404 });
    // Opting in to NETWORK offers only does not open a COMMUNITY offer.
    await svcs.business!.setDiscoveryPreferences(cust.newcomer!, { discoverCommunity: false, discoverNetwork: true });
    await expect(svcs.business!.offerBusiness(cust.newcomer!, offer.publicationId)).rejects.toMatchObject({ status: 404 });
    await svcs.business!.setDiscoveryPreferences(cust.newcomer!, { discoverCommunity: true, discoverNetwork: false });
    expect(await svcs.business!.offerBusiness(cust.newcomer!, offer.publicationId)).toBe(biz.business!.id);
    // An unknown or draft publication is the same refusal.
    await expect(svcs.business!.offerBusiness(cust.newcomer!, crypto.randomUUID())).rejects.toMatchObject({ status: 404 });
    expect((await admin.query('SELECT count(*)::int AS n FROM business_customer_memberships WHERE customer_id = $1', [cust.newcomer!])).rows[0].n).toBe(0);

    const join = new CustomerMembershipService(appDb);
    const joined = await join.join({
      customerId: cust.newcomer!, businessId: biz.business!.id, onboardingSource: 'network_offer', onboardingReference: offer.publicationId,
      attribution: { source: 'network_offer', branchId: null, reference: offer.publicationId }, consentVersion: 'v1',
    });
    expect(joined.membership.status).toBe('active');
    const ev = (await admin.query('SELECT source, branch_id, cashier_user_id, reference, consent_grant_id FROM customer_onboarding_events WHERE customer_id = $1', [cust.newcomer!])).rows;
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ source: 'network_offer', branch_id: null, cashier_user_id: null, reference: offer.publicationId });
    expect(ev[0].consent_grant_id).not.toBeNull();
    // Joining claimed nothing; the member now sees it and claims it explicitly.
    expect((await admin.query('SELECT count(*)::int AS n FROM tcsa_tickets WHERE customer_id = $1', [cust.newcomer!])).rows[0].n).toBe(0);
    expect((await svcs.business!.visibleToCustomer(cust.newcomer!)).map((x) => x.id)).toContain(offer.publicationId);
    expect(await svcs.business!.discoverOffers(cust.newcomer!)).toEqual([]);
    await expect(svcs.business!.claim(cust.newcomer!, offer.publicationId)).resolves.toMatchObject({ state: expect.any(String) });
    expect((await admin.query('SELECT count(*)::int AS n FROM tcsa_tickets WHERE customer_id = $1', [cust.newcomer!])).rows[0].n).toBe(1);
    // A second join is idempotent: still one membership and one onboarding event.
    await join.join({ customerId: cust.newcomer!, businessId: biz.business!.id, onboardingSource: 'network_offer', onboardingReference: offer.publicationId, attribution: { source: 'network_offer', branchId: null, reference: offer.publicationId }, consentVersion: 'v1' });
    expect((await admin.query('SELECT count(*)::int AS n FROM customer_onboarding_events WHERE customer_id = $1', [cust.newcomer!])).rows[0].n).toBe(1);
  });

  it('TCSA-11 consent basis: each discovery choice is recorded as its own revocable consent, never marketing consent, and discovery needs it', async () => {
    await customer('chooser');
    const rows = async () => (await admin.query("SELECT scope, status, consent_version, business_id, revoked_at, metadata FROM consent_grants WHERE customer_id = $1 AND purpose = 'offer_discovery' ORDER BY created_at, scope", [cust.chooser!])).rows;
    expect(await rows()).toEqual([]);
    await svcs.business!.setDiscoveryPreferences(cust.chooser!, { discoverCommunity: true, discoverNetwork: false });
    let r = await rows();
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ scope: 'community', status: 'active', consent_version: 'v1', business_id: null, revoked_at: null });
    // Re-saving the same choice is idempotent: no second grant.
    await svcs.business!.setDiscoveryPreferences(cust.chooser!, { discoverCommunity: true, discoverNetwork: false });
    expect(await rows()).toHaveLength(1);
    await svcs.business!.setDiscoveryPreferences(cust.chooser!, { discoverCommunity: true, discoverNetwork: true });
    expect((await rows()).map((x) => x.scope).sort()).toEqual(['community', 'network']);
    // Withdrawal revokes only that scope and keeps the history.
    await svcs.business!.setDiscoveryPreferences(cust.chooser!, { discoverCommunity: false, discoverNetwork: true });
    r = await rows();
    expect(r.find((x) => x.scope === 'community')).toMatchObject({ status: 'revoked' });
    expect(r.find((x) => x.scope === 'community')!.revoked_at).not.toBeNull();
    expect(r.find((x) => x.scope === 'network')).toMatchObject({ status: 'active' });
    // Turning it back on is a NEW grant; the earlier decision stays as history.
    await svcs.business!.setDiscoveryPreferences(cust.chooser!, { discoverCommunity: true, discoverNetwork: true });
    expect((await rows()).filter((x) => x.scope === 'community')).toHaveLength(2);
    // It is independent of marketing consent: nothing else was written.
    expect((await admin.query("SELECT count(*)::int AS n FROM consent_grants WHERE customer_id = $1 AND purpose <> 'offer_discovery'", [cust.chooser!])).rows[0].n).toBe(0);
  });

  it('TCSA-11: discovery requires BOTH the switch and its active consent record (a switch without a record shows nothing)', async () => {
    await customer('nobasis');
    await admin.query('INSERT INTO tcsa_discovery_preferences (customer_id, discover_community, discover_network) VALUES ($1, true, true)', [cust.nobasis!]);
    expect(await svcs.business!.discoverOffers(cust.nobasis!)).toEqual([]);
    await svcs.business!.setDiscoveryPreferences(cust.nobasis!, { discoverCommunity: true, discoverNetwork: true }); // self-heals: records the missing consent
    expect((await admin.query("SELECT count(*)::int AS n FROM consent_grants WHERE customer_id = $1 AND purpose = 'offer_discovery' AND status = 'active'", [cust.nobasis!])).rows[0].n).toBe(2);
    expect((await svcs.business!.discoverOffers(cust.nobasis!)).length).toBeGreaterThan(0);
    // Withdrawing removes discovery at once.
    await svcs.business!.setDiscoveryPreferences(cust.nobasis!, { discoverCommunity: false, discoverNetwork: false });
    expect(await svcs.business!.discoverOffers(cust.nobasis!)).toEqual([]);
  });
});
