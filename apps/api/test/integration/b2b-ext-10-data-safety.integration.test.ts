import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createB2bFixture, type B2bFixture } from '../helpers/b2b-commercial-fixture';
import { B2bCatalogueService } from '../../src/b2b/b2b-catalogue.service';
import { B2bInquiriesService } from '../../src/b2b/b2b-inquiries.service';
import { B2bCommercialContactsService } from '../../src/b2b/b2b-commercial-contacts';

/**
 * B2B-EXT-10 block 3: data safety against REAL Postgres. A suspended or deleted business disappears from discovery and
 * private engagement, but nothing is erased: messages, inquiries and audit rows stay, and the other side keeps its exits.
 * Audit and message history are immutable. No API payload carries registration contact data, ids of people, plan or
 * verification details, or message text outside the thread itself. Synthetic data only.
 */
type Key = 'supplier' | 'buyer';
const PERSONAL = /@example\.test|\+\d{6,}|"password|stripe|plan_id|planKey|"planId|verification|passwordHash/i;

describe.skipIf(!process.env.DATABASE_URL)('B2B-EXT-10 data safety (integration)', () => {
  let fx: B2bFixture<Key>;
  let inquiryId: string;
  const inquiries = () => new B2bInquiriesService(fx.db as never);
  const catalogue = () => new B2bCatalogueService(fx.db as never);
  const contacts = () => new B2bCommercialContactsService(fx.db as never, true);
  const payloads: unknown[] = [];

  beforeAll(async () => {
    fx = await createB2bFixture('extsafe', ['supplier', 'buyer'] as const);
    await fx.makeBusiness('supplier', 'growth', { enrolled: true });
    await fx.makeBusiness('buyer', 'business', { enrolled: true });
    await catalogue().updateProfile(fx.actor(fx.biz.supplier), { discoverable: true, classifications: ['supplier'], version: 0 });
    const listing = await catalogue().create(fx.actor(fx.biz.supplier), {
      kind: 'product_sold', name: `Extten ${fx.run} safe goods`, description: 'Synthetic goods.', unit: null, availability: 'available', coverage: null, imageAssetId: null,
    });
    const pending = await catalogue().change(fx.actor(fx.biz.supplier), listing.id, listing.version, 'submit');
    await catalogue().moderate(fx.moderator, listing.id, pending.version, 'approve', 'Synthetic review passed');
    await contacts().publish(fx.biz.supplier, fx.ownerUser, {
      version: 0, telephone: { publish: true, value: '+442071234567' }, email: { publish: false },
      whatsapp: { publish: false }, website: { publish: false }, address: { publish: false },
    });
    await inquiries().setPreference(fx.actor(fx.biz.supplier), true);
    inquiryId = (await inquiries().open(fx.actor(fx.biz.buyer), fx.handle.supplier, listing.id, `s-${fx.run}`, 'Synthetic private question')).id;
    await inquiries().reply(fx.actor(fx.biz.supplier), inquiryId, 'Synthetic private answer');
  });
  afterAll(async () => { await fx.close(); });

  it('returns no registration contact data, people ids, plan or verification detail in any commercial payload', async () => {
    payloads.push(await catalogue().search(fx.biz.buyer, { q: `Extten ${fx.run} safe`, limit: 20, offset: 0 } as never));
    payloads.push(await inquiries().inbox(fx.actor(fx.biz.buyer), 20, 0, 'all'));
    payloads.push(await inquiries().read(fx.actor(fx.biz.buyer), inquiryId, 50, 0));
    payloads.push(await inquiries().exits(fx.actor(fx.biz.buyer), 20, 0));
    payloads.push(await inquiries().totals(fx.biz.buyer, fx.ownerUser));
    payloads.push(await catalogue().profile(fx.biz.supplier));
    const text = JSON.stringify(payloads);
    expect(text).not.toMatch(PERSONAL);
    expect(text).not.toContain(fx.ownerUser);
    // B2B-EXT-11A (closes B2B-EXT-10-F1): no payload carries the counterparty's internal business id.
    expect(text).not.toContain(fx.biz.supplier);
    expect(text).not.toContain('senderBusinessId');
    // The published contact card is the only place a phone number may appear, and only on an entitled, unblocked read.
    expect(JSON.stringify(await contacts().read(fx.biz.buyer, fx.handle.supplier))).toContain('+442071234567');
    // Notifications carry no message text or contact data.
    const notices = JSON.stringify(await fx.q('SELECT subject, body FROM b2b_notifications WHERE resource_id = $1', [inquiryId]));
    expect(notices).not.toMatch(/private (question|answer)|\+44/);
  });

  it('shows thread senders only as a thread-scoped own/peer marker from either side', async () => {
    const buyerView = await inquiries().read(fx.actor(fx.biz.buyer), inquiryId, 50, 0);
    const supplierView = await inquiries().read(fx.actor(fx.biz.supplier), inquiryId, 50, 0);
    for (const view of [buyerView, supplierView]) {
      expect(view.data.length).toBeGreaterThanOrEqual(2);
      for (const row of view.data) {
        expect(Object.keys(row).sort()).toEqual(['body', 'createdAt', 'id', 'sender']);
        expect(['own', 'peer']).toContain(row.sender);
      }
      const raw = JSON.stringify(view);
      expect(raw).not.toContain(fx.biz.buyer);
      expect(raw).not.toContain(fx.biz.supplier);
    }
    const bodiesBy = (view: typeof buyerView, who: 'own' | 'peer') => view.data.filter((row) => row.sender === who).map((row) => row.body);
    expect(bodiesBy(buyerView, 'own')).toContain('Synthetic private question');
    expect(bodiesBy(buyerView, 'peer')).toContain('Synthetic private answer');
    // The two views are exact mirrors: what one side calls own, the other calls peer.
    expect(bodiesBy(supplierView, 'own')).toEqual(bodiesBy(buyerView, 'peer'));
    expect(bodiesBy(supplierView, 'peer')).toEqual(bodiesBy(buyerView, 'own'));
  });

  it('keeps the audit trail and message history immutable', async () => {
    const audit = await fx.q<{ id: string }>("SELECT id FROM audit_log WHERE business_id = $1 AND action LIKE 'b2b.%' LIMIT 1", [fx.biz.supplier]);
    expect(audit).toHaveLength(1);
    await expect(fx.admin.query('UPDATE audit_log SET action = $2 WHERE id = $1', [audit[0]!.id, 'tampered'])).rejects.toThrow();
    await expect(fx.admin.query('DELETE FROM audit_log WHERE id = $1', [audit[0]!.id])).rejects.toThrow();
    await expect(fx.admin.query('TRUNCATE audit_log')).rejects.toThrow();
    await expect(fx.admin.query("UPDATE b2b_messages SET body = 'tampered' WHERE inquiry_id = $1", [inquiryId])).rejects.toThrow();
    await expect(fx.admin.query('DELETE FROM b2b_messages WHERE inquiry_id = $1', [inquiryId])).rejects.toThrow();
  });

  it('hides a suspended business from discovery and private engagement while preserving every record and the exits', async () => {
    const before = Number((await fx.q<{ n: number }>('SELECT count(*)::int AS n FROM b2b_messages WHERE inquiry_id = $1', [inquiryId]))[0]!.n);
    await fx.q("UPDATE businesses SET status = 'suspended' WHERE id = $1", [fx.biz.supplier]);
    expect((await catalogue().search(fx.biz.buyer, { q: `Extten ${fx.run} safe`, limit: 20, offset: 0 } as never)).data).toEqual([]);
    expect(await fx.errorCode(contacts().read(fx.biz.buyer, fx.handle.supplier))).toBe('B2B_NOT_FOUND');
    expect(await fx.errorCode(inquiries().read(fx.actor(fx.biz.buyer), inquiryId, 50, 0))).not.toBe('NO_ERROR');
    expect((await inquiries().inbox(fx.actor(fx.biz.buyer), 20, 0, 'all')).data).toEqual([]);
    expect((await inquiries().exits(fx.actor(fx.biz.buyer), 20, 0)).data.map((row) => row.id)).toContain(inquiryId);
    expect(await inquiries().closeOrBlock(fx.actor(fx.biz.buyer), inquiryId, false)).toEqual({ id: inquiryId, status: 'closed' });
    expect(Number((await fx.q<{ n: number }>('SELECT count(*)::int AS n FROM b2b_messages WHERE inquiry_id = $1', [inquiryId]))[0]!.n)).toBe(before);
  });

  it('treats a soft-deleted business the same way and restores access only when the business is active again', async () => {
    // B2B-EXT-11D correction: the previous version ran while the supplier was still suspended, so it never exercised deletion. Restore first,
    // then soft-delete exactly as the product does (BusinessRepository.softDelete sets is_deleted AND deleted_at).
    await fx.q("UPDATE businesses SET status = 'active' WHERE id = $1", [fx.biz.supplier]);
    expect((await catalogue().search(fx.biz.buyer, { q: `Extten ${fx.run} safe`, limit: 20, offset: 0 } as never)).data).toHaveLength(1);
    await fx.q("UPDATE businesses SET is_deleted = true, deleted_at = now() WHERE id = $1", [fx.biz.supplier]);
    expect((await catalogue().search(fx.biz.buyer, { q: `Extten ${fx.run} safe`, limit: 20, offset: 0 } as never)).data).toEqual([]);
    expect(await fx.errorCode(inquiries().open(fx.actor(fx.biz.buyer), fx.handle.supplier, null, `s2-${fx.run}`, 'Synthetic again'))).toBe('B2B_NOT_FOUND');
    await fx.q("UPDATE businesses SET is_deleted = false, deleted_at = NULL, status = 'active' WHERE id = $1", [fx.biz.supplier]);
    expect((await catalogue().search(fx.biz.buyer, { q: `Extten ${fx.run} safe`, limit: 20, offset: 0 } as never)).data).toHaveLength(1);
  });

  it('refuses the same actions to a closed business itself, and never leaks another tenant\'s inquiry by id', async () => {
    await fx.q("UPDATE businesses SET status = 'suspended' WHERE id = $1", [fx.biz.buyer]);
    expect(await fx.errorCode(inquiries().open(fx.actor(fx.biz.buyer), fx.handle.supplier, null, `s3-${fx.run}`, 'Synthetic closed'))).not.toBe('NO_ERROR');
    await fx.q("UPDATE businesses SET status = 'active' WHERE id = $1", [fx.biz.buyer]);
    const stranger = { businessId: crypto.randomUUID(), userId: fx.ownerUser };
    expect(await fx.errorCode(inquiries().read(stranger, inquiryId, 50, 0))).toBe('B2B_NOT_FOUND');
    expect(await fx.errorCode(inquiries().reply(stranger, inquiryId, 'Synthetic intrusion'))).toBe('B2B_NOT_FOUND');
    expect(await fx.errorCode(inquiries().closeOrBlock(stranger, inquiryId, true))).toBe('B2B_NOT_FOUND');
  });
});
