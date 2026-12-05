import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { buildDb } from '../../src/db/client';
import { CommunityProfilesService } from '../../src/community/community-profiles.service';
import { CommunityReviewsService } from '../../src/community/community-reviews.service';
import { CommunityReviewResponsesService } from '../../src/community/community-review-responses.service';
import { CommunityReportsService } from '../../src/community/community-reports.service';

/** COM-LIVE-11: a business answers reviews of ITS OWN business; it can never alter, hide or delete a review. Synthetic data. */
describe.skipIf(!process.env.DATABASE_URL)('Business review responses (integration)', () => {
  const run = randomUUID().slice(0, 6);
  let admin: Client; let reviews: CommunityReviewsService; let resp: CommunityReviewResponsesService; let reports: CommunityReportsService;
  let bizA: string; let bizB: string; let handleA: string; let moderator: string; let userA: string;
  let buyer: string; let reader: string; let reviewHandle: string; let respHandle: string;
  const q = async (text: string, values: unknown[] = []) => (await admin.query(text, values)).rows;

  async function business(tag: string) {
    const biz = (await q("INSERT INTO businesses (name, slug, default_locale) VALUES ($1,$2,'en') RETURNING id", [`Resp ${tag} ${run}`, `resp-${tag}-${run}`]))[0].id as string;
    const handle = randomUUID().replace(/-/g, '').slice(0, 22).padEnd(22, 'a');
    const rev = (await q('INSERT INTO business_profile_revisions (business_id, revision_no) VALUES ($1,1) RETURNING id', [biz]))[0].id;
    await q("INSERT INTO business_profile_revision_translations (revision_id, business_id, locale, display_name, summary, description) VALUES ($1,$2,'en','Cafe','Coffee','Fresh coffee daily.')", [rev, biz]);
    await q("INSERT INTO business_profile_revision_locations (revision_id, business_id, position, kind, label, country_code, city) VALUES ($1,$2,0,'place','Main shop','GB','London')", [rev, biz]);
    await q("UPDATE business_profile_revisions SET status='submitted', content_digest=$2, submitted_by=$3, submitted_at=now() WHERE id=$1", [rev, '0123456789abcdef'.repeat(4), randomUUID()]);
    await q("UPDATE business_profile_revisions SET status='approved', reviewed_by=$2, reviewed_at=now() WHERE id=$1", [rev, randomUUID()]);
    await q('INSERT INTO business_public_profiles (business_id, profile_handle) VALUES ($1,$2)', [biz, handle]);
    await q("UPDATE business_public_profiles SET publication_state='published', published_revision_id=$2, published_at=now(), version=version+1 WHERE business_id=$1", [biz, rev]);
    return { biz, handle };
  }

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    const db = buildDb(admin) as never;
    reviews = new CommunityReviewsService(db); resp = new CommunityReviewResponsesService(db); reports = new CommunityReportsService(db);
    const social = new CommunityProfilesService(db);
    moderator = (await q("INSERT INTO users (email, full_name, password_hash, status) VALUES ($1,'m','x','active') RETURNING id", [`rr-mod-${run}@example.test`]))[0].id;
    userA = (await q("INSERT INTO users (email, full_name, password_hash, status) VALUES ($1,'a','x','active') RETURNING id", [`rr-a-${run}@example.test`]))[0].id;
    const a = await business('a'); const b = await business('b'); bizA = a.biz; bizB = b.biz; handleA = a.handle;
    buyer = (await q("INSERT INTO customers (status) VALUES ('active') RETURNING id"))[0].id;
    reader = (await q("INSERT INTO customers (status) VALUES ('active') RETURNING id"))[0].id;
    await social.upsertOwn(buyer, { displayName: `buyer ${run}`, discoverable: true });
    const m = (await q("INSERT INTO business_customer_memberships (customer_id, business_id, status) VALUES ($1,$2,'active') RETURNING id", [buyer, bizA]))[0].id;
    const acc = (await q('INSERT INTO loyalty_accounts (customer_id, business_id, membership_id) VALUES ($1,$2,$3) RETURNING id', [buyer, bizA, m]))[0].id;
    const pe = (await q("INSERT INTO loyalty_purchase_events (business_id, customer_id, membership_id, loyalty_account_id, idempotency_key, qualifying_amount, payment_status) VALUES ($1,$2,$3,$4,$5,50,'confirmed') RETURNING id", [bizA, buyer, m, acc, randomUUID()]))[0].id;
    reviewHandle = (await reviews.create(buyer, { purchaseId: pe, rating: 1, body: `Terrible ${run}` })).handle;
  });
  afterAll(async () => { await admin.end(); });

  it('only the reviewed business can respond; other businesses and bad input are refused', async () => {
    await expect(resp.respond(bizB, userA, reviewHandle, { body: 'not mine' })).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    await expect(resp.respond(bizA, userA, reviewHandle, { body: '<b>x</b>' })).rejects.toThrow();
    await expect(resp.respond(bizA, userA, reviewHandle, { body: 'x', rating: 5 } as never)).rejects.toThrow();
    await expect(resp.respond(bizA, userA, 'short', { body: 'x' })).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
  });

  it('the database refuses a response to another business\'s review, even by direct SQL', async () => {
    const rid = (await q('SELECT id FROM community_business_reviews WHERE handle=$1', [reviewHandle]))[0].id;
    await expect(q("INSERT INTO community_review_responses (handle, review_id, business_id, body) VALUES ($1,$2,$3,'x')", [randomUUID().replace(/-/g, '').slice(0, 22).padEnd(22, 'c'), rid, bizB])).rejects.toThrow();
  });

  it('responds once (concurrency-safe); the response shows on the review and the review is untouched', async () => {
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => resp.respond(bizA, userA, reviewHandle, { body: `We are sorry ${run}` })));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected').every((r) => (r as PromiseRejectedResult).reason.code === 'COMMUNITY_RESPONSE_DUPLICATE')).toBe(true);
    const page = await reviews.listForBusiness(reader, handleA);
    expect(page.summary).toEqual({ count: 1, average: 1 });
    expect(page.items[0]).toMatchObject({ rating: 1, body: `Terrible ${run}`, response: { body: `We are sorry ${run}`, edited: false } });
    respHandle = page.items[0]!.response!.handle;
    expect((await resp.list(bizA, { unanswered: true })).items).toHaveLength(0);
    expect((await resp.list(bizA)).items[0]).toMatchObject({ response: { handle: respHandle } });
    expect(JSON.stringify(await resp.list(bizA))).not.toMatch(/purchase|amount|reviewerId|customer_id/i);
    expect((await resp.list(bizB)).items).toHaveLength(0);
  });

  it('the business edits and withdraws only its own response', async () => {
    await expect(resp.edit(bizB, respHandle, { body: 'hijack' })).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    await resp.edit(bizA, respHandle, { body: `Updated ${run}` });
    expect((await reviews.listForBusiness(reader, handleA)).items[0]!.response).toMatchObject({ body: `Updated ${run}`, edited: true });
    await expect(resp.withdraw(bizB, respHandle)).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
  });

  it('a customer reports a response; moderation removes it and the negative review stays', async () => {
    await reports.report(reader, { kind: 'response', handle: respHandle, reasonCode: 'misleading_claim' });
    await reports.report(reader, { kind: 'response', handle: respHandle, reasonCode: 'misleading_claim' });
    const row = ((await reports.queue(100)) as Array<{ kind: string; handle: string; report_id: string; open_reports: number }>).find((r) => r.handle === respHandle)!;
    expect(row).toMatchObject({ kind: 'response', open_reports: 1 });
    await reports.resolve(moderator, row.report_id, 'remove');
    const item = (await reviews.listForBusiness(reader, handleA)).items[0]!;
    expect(item.response).toBeNull();
    expect(item).toMatchObject({ rating: 1, body: `Terrible ${run}` });
    await expect(resp.edit(bizA, respHandle, { body: 'again' })).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
  });

  it('a withdrawn review cannot receive a response and a business cannot reach the review rows', async () => {
    await reviews.withdraw(buyer, reviewHandle);
    await expect(resp.respond(bizA, userA, reviewHandle, { body: 'late' })).rejects.toMatchObject({ code: 'COMMUNITY_NOT_FOUND' });
    expect(Object.getOwnPropertyNames(CommunityReviewResponsesService.prototype).filter((n) => /review|remove|hide|delete/i.test(n))).toEqual([]);
  });
});
