import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { buildDb } from '../../src/db/client';
import { CommunityProfilesService } from '../../src/community/community-profiles.service';
import { CommunityReviewsService } from '../../src/community/community-reviews.service';
import { CommunityReportsService } from '../../src/community/community-reports.service';

/** COM-LIVE-10: reviews anchor on authoritative confirmed purchases only. Synthetic data; the published profile goes live through the real guarded revision path. */
describe.skipIf(!process.env.DATABASE_URL)('Verified-purchase reviews (integration)', () => {
  const run = randomUUID().slice(0, 6);
  let admin: Client; let reviews: CommunityReviewsService; let reports: CommunityReportsService; let social: CommunityProfilesService;
  let biz: string; let bizHandle: string; let moderator: string; let branch: string;
  type K = 'buyer' | 'other' | 'lurker' | 'hidden'; const c = {} as Record<K, string>;
  const purchases: Record<string, string> = {};
  const q = async (text: string, values: unknown[] = []) => (await admin.query(text, values)).rows;

  const purchase = async (customerId: string, status = 'confirmed', business = biz) => {
    const m = (await q('INSERT INTO business_customer_memberships (customer_id, business_id, status) VALUES ($1,$2,\'active\') ON CONFLICT DO NOTHING RETURNING id', [customerId, business]))[0]?.id
      ?? (await q('SELECT id FROM business_customer_memberships WHERE customer_id=$1 AND business_id=$2', [customerId, business]))[0].id;
    const a = (await q('INSERT INTO loyalty_accounts (customer_id, business_id, membership_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id', [customerId, business, m]))[0]?.id
      ?? (await q('SELECT id FROM loyalty_accounts WHERE customer_id=$1 AND business_id=$2', [customerId, business]))[0].id;
    return (await q('INSERT INTO loyalty_purchase_events (business_id, customer_id, membership_id, loyalty_account_id, branch_id, idempotency_key, qualifying_amount, payment_status, external_reference) VALUES ($1,$2,$3,$4,$5,$6,123.45,$7,$8) RETURNING id',
      [business, customerId, m, a, branch, randomUUID(), status, `RCPT-${run}-SECRET`]))[0].id as string;
  };

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    const db = buildDb(admin) as never;
    reviews = new CommunityReviewsService(db); reports = new CommunityReportsService(db); social = new CommunityProfilesService(db);
    moderator = (await q("INSERT INTO users (email, full_name, password_hash, status) VALUES ($1,'m','x','active') RETURNING id", [`rv-mod-${run}@example.test`]))[0].id;
    biz = (await q("INSERT INTO businesses (name, slug, default_locale) VALUES ($1,$2,'en') RETURNING id", [`Review Cafe ${run}`, `review-cafe-${run}`]))[0].id;
    branch = (await q('INSERT INTO branches (business_id, name, slug) VALUES ($1,$2,$3) RETURNING id', [biz, `Main ${run}`, `main-${run}`]))[0].id;
    bizHandle = randomUUID().replace(/-/g, '').slice(0, 22).padEnd(22, 'a');
    // Publish through the real guarded path: draft revision, translation, location, submit, approve (different reviewer), go live.
    const rev = (await q('INSERT INTO business_profile_revisions (business_id, revision_no) VALUES ($1,1) RETURNING id', [biz]))[0].id;
    await q("INSERT INTO business_profile_revision_translations (revision_id, business_id, locale, display_name, summary, description) VALUES ($1,$2,'en','Review Cafe','Coffee','Fresh coffee daily.')", [rev, biz]);
    await q("INSERT INTO business_profile_revision_locations (revision_id, business_id, position, kind, label, country_code, city) VALUES ($1,$2,0,'place','Main shop','GB','London')", [rev, biz]);
    await q("UPDATE business_profile_revisions SET status='submitted', content_digest=$2, submitted_by=$3, submitted_at=now() WHERE id=$1", [rev, '0123456789abcdef'.repeat(4), randomUUID()]);
    await q("UPDATE business_profile_revisions SET status='approved', reviewed_by=$2, reviewed_at=now() WHERE id=$1", [rev, randomUUID()]);
    await q('INSERT INTO business_public_profiles (business_id, profile_handle) VALUES ($1,$2)', [biz, bizHandle]);
    await q("UPDATE business_public_profiles SET publication_state='published', published_revision_id=$2, published_at=now(), version=version+1 WHERE business_id=$1", [biz, rev]);
    for (const k of ['buyer', 'other', 'lurker', 'hidden'] as const) {
      c[k] = (await q("INSERT INTO customers (status) VALUES ('active') RETURNING id"))[0].id;
      await social.upsertOwn(c[k], { displayName: `${k} ${run}`, discoverable: k !== 'hidden' });
    }
    purchases.buyer = await purchase(c.buyer);
    purchases.buyerRefunded = await purchase(c.buyer, 'refunded');
    purchases.other = await purchase(c.other);
    purchases.hidden = await purchase(c.hidden);
    // lurker: membership and loyalty account but NO purchase (scan/membership alone)
    const m = (await q("INSERT INTO business_customer_memberships (customer_id, business_id, status) VALUES ($1,$2,'active') RETURNING id", [c.lurker, biz]))[0].id;
    await q('INSERT INTO loyalty_accounts (customer_id, business_id, membership_id) VALUES ($1,$2,$3)', [c.lurker, biz, m]);
  });
  afterAll(async () => { await admin.end(); });

  it('lists only confirmed, unreviewed purchases, with no amounts or receipts', async () => {
    const list = await reviews.eligiblePurchases(c.buyer);
    expect(list.map((p) => p.purchaseId)).toEqual([purchases.buyer]);
    // Check the projection itself; a legitimate random purchase UUID can contain '123'.
    expect(Object.keys(list[0]!).sort()).toEqual(['branchName','businessHandle','businessName','occurredAt','purchaseId']);
    expect(await reviews.eligiblePurchases(c.lurker)).toEqual([]);
  });

  it('rejects membership alone, a refunded purchase, another customer\'s purchase and invalid input', async () => {
    await expect(reviews.create(c.lurker, { purchaseId: purchases.buyer!, rating: 5 })).rejects.toMatchObject({ code: 'COMMUNITY_REVIEW_NOT_ELIGIBLE' });
    await expect(reviews.create(c.buyer, { purchaseId: purchases.buyerRefunded!, rating: 5 })).rejects.toMatchObject({ code: 'COMMUNITY_REVIEW_NOT_ELIGIBLE' });
    await expect(reviews.create(c.buyer, { purchaseId: purchases.other!, rating: 5 })).rejects.toMatchObject({ code: 'COMMUNITY_REVIEW_NOT_ELIGIBLE' });
    await expect(reviews.create(c.buyer, { purchaseId: randomUUID(), rating: 5 })).rejects.toMatchObject({ code: 'COMMUNITY_REVIEW_NOT_ELIGIBLE' });
    await expect(reviews.create(c.buyer, { purchaseId: purchases.buyer!, rating: 6 })).rejects.toThrow();
    await expect(reviews.create(c.buyer, { purchaseId: purchases.buyer!, rating: 5, body: '<script>' })).rejects.toThrow();
    await expect(reviews.create(c.buyer, { purchaseId: purchases.buyer!, rating: 5, businessId: biz } as never)).rejects.toThrow();
  });

  it('the database itself refuses a forged or unconfirmed anchor', async () => {
    const bad = (pe: string, who: string) => q("INSERT INTO community_business_reviews (handle, reviewer_customer_id, business_id, purchase_event_id, rating) VALUES ($1,$2,$3,$4,5)", [randomUUID().replace(/-/g, '').slice(0, 22).padEnd(22, 'b'), who, biz, pe]);
    await expect(bad(purchases.buyerRefunded!, c.buyer)).rejects.toThrow();
    await expect(bad(purchases.other!, c.buyer)).rejects.toThrow();
  });

  it('publishes one verified review per purchase, concurrency-safe, and shows no financial data', async () => {
    const results = await Promise.allSettled(Array.from({ length: 12 }, () => reviews.create(c.buyer, { purchaseId: purchases.buyer!, rating: 4, body: `Nice ${run}`, recommends: true })));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected').every((r) => (r as PromiseRejectedResult).reason.code === 'COMMUNITY_REVIEW_DUPLICATE')).toBe(true);
    const page = await reviews.listForBusiness(c.other, bizHandle);
    expect(page.summary).toEqual({ count: 1, average: 4 });
    expect(page.items[0]).toMatchObject({ rating: 4, verified: true, reviewerName: `buyer ${run}`, branchName: `Main ${run}`, mine: false });
    expect(JSON.stringify(page)).not.toMatch(/123\.45|RCPT|purchase|amount|balance|external/i);
    expect(await reviews.eligiblePurchases(c.buyer)).toEqual([]);
  });

  it('a non-discoverable reviewer is anonymous to others; blocks hide reviews both ways', async () => {
    await reviews.create(c.hidden, { purchaseId: purchases.hidden!, rating: 1, body: `Poor ${run}` });
    let page = await reviews.listForBusiness(c.other, bizHandle);
    const hidden = page.items.find((i) => i.body === `Poor ${run}`)!;
    expect(hidden).toMatchObject({ reviewerName: null, reviewerId: null });
    expect(page.summary.count).toBe(2);
    await social.block(c.other, c.buyer);
    page = await reviews.listForBusiness(c.other, bizHandle);
    expect(page.items.map((i) => i.body)).not.toContain(`Nice ${run}`);
    expect((await reviews.listForBusiness(c.buyer, bizHandle)).items.some((i) => i.mine)).toBe(true);
    await expect(reviews.listForCustomer(c.other, c.buyer)).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    await social.unblock(c.other, c.buyer);
    expect((await reviews.listForCustomer(c.other, c.buyer)).items).toHaveLength(1);
    await expect(reviews.listForCustomer(c.other, c.hidden)).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
  });

  it('only the author edits or withdraws; a negative review cannot be suppressed by anyone but moderation after a report', async () => {
    const mine = (await reviews.listForBusiness(c.buyer, bizHandle)).items.find((i) => i.mine)!;
    await expect(reviews.edit(c.other, mine.handle, { rating: 1 })).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    await reviews.edit(c.buyer, mine.handle, { rating: 5 });
    expect((await reviews.listForBusiness(c.other, bizHandle)).items.find((i) => i.handle === mine.handle)).toMatchObject({ rating: 5, edited: true });
    const neg = (await reviews.listForBusiness(c.buyer, bizHandle)).items.find((i) => i.body === `Poor ${run}`)!;
    await expect(reviews.withdraw(c.buyer, neg.handle)).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    await expect(reports.report(c.hidden, { kind: 'review', handle: neg.handle, reasonCode: 'spam_or_duplicate' })).rejects.toMatchObject({ code: 'COMMUNITY_SELF_REPORT' });
    await reports.report(c.buyer, { kind: 'review', handle: neg.handle, reasonCode: 'misleading_claim' });
    await reports.report(c.buyer, { kind: 'review', handle: neg.handle, reasonCode: 'misleading_claim' }); // no-op repeat
    const queue = (await reports.queue(100)) as Array<{ kind: string; handle: string; report_id: string; open_reports: number }>;
    const row = queue.find((r) => r.handle === neg.handle)!;
    expect(row).toMatchObject({ kind: 'review', open_reports: 1 });
    await reports.resolve(moderator, row.report_id, 'remove');
    expect((await reviews.listForBusiness(c.other, bizHandle)).items.some((i) => i.handle === neg.handle)).toBe(false);
  });

  it('withdrawal removes the review from the page and an withdrawn business hides everything', async () => {
    const mine = (await reviews.listForBusiness(c.buyer, bizHandle)).items.find((i) => i.mine)!;
    await reviews.withdraw(c.buyer, mine.handle);
    expect((await reviews.listForBusiness(c.other, bizHandle)).summary.count).toBe(0);
    await q("UPDATE business_public_profiles SET publication_state='withdrawn', version=version+1 WHERE business_id=$1", [biz]);
    await expect(reviews.listForBusiness(c.other, bizHandle)).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    await expect(reviews.create(c.other, { purchaseId: purchases.other!, rating: 5 })).rejects.toMatchObject({ code: 'COMMUNITY_REVIEW_NOT_ELIGIBLE' });
  });
});
