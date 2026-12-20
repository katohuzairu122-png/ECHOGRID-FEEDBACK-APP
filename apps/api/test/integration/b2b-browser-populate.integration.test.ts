import { describe, expect, it } from 'vitest';
import { createB2bFixture } from '../helpers/b2b-commercial-fixture';
import { B2bCatalogueService } from '../../src/b2b/b2b-catalogue.service';
import { B2bInquiriesService } from '../../src/b2b/b2b-inquiries.service';
import { B2bCommercialContactsService } from '../../src/b2b/b2b-commercial-contacts';

/**
 * B2B-EXT-11C: browser-acceptance fixture, NOT a regression test. `apps/web/ux-acceptance/b2b-populated.spec.ts` signs a real owner up through the
 * product, then runs this file (B2B_BROWSER_OWNER_EMAIL set) to make that owner's business verified, enrolled and on the Growth plan and to populate
 * discovery, listings in every moderation state, an inquiry thread and a published contact card, all through the real services. Disposable local
 * databases only. It is skipped in every normal run (the variable is never set there), and the synthetic data is intentionally left in place.
 */
const email = process.env.B2B_BROWSER_OWNER_EMAIL;
const database = new URL(process.env.DATABASE_URL ?? 'postgresql://unset/unset');
describe.skipIf(!email)('B2B-EXT-11C browser populate', () => {
  it('populates the signed-up owner and a synthetic supplier', async () => {
    if (!['localhost', '127.0.0.1'].includes(database.hostname) || !/echogrid_ux_test/.test(database.pathname)) throw new Error('Needs the disposable echogrid_ux_test database.');
    const fx = await createB2bFixture('uxpop', ['supplier', 'buyer'] as const);
    try {
      const owner = (await fx.q<{ id: string }>('SELECT id FROM users WHERE email = $1', [email]))[0]!.id;
      const business = (await fx.q<{ business_id: string }>('SELECT business_id FROM user_business_roles WHERE user_id = $1 LIMIT 1', [owner]))[0]!.business_id;
      await fx.q("UPDATE businesses SET name = $2 WHERE id = $1", [business, `Uxpop ${fx.run} buyer`]);
      const supplier = await fx.makeBusiness('supplier', 'growth', { enrolled: true }); // synthetic supplier, owned by the fixture user
      {
        await fx.makeBusiness('buyer', 'growth', { enrolled: true, adopt: { businessId: business, ownerUserId: owner } });
        const catalogue = new B2bCatalogueService(fx.db as never);
        const inquiries = new B2bInquiriesService(fx.db as never);
        const contacts = new B2bCommercialContactsService(fx.db as never, true);
        const mine = { businessId: business, userId: owner };
        const theirs = fx.actor(supplier);
        const listing = { description: 'Synthetic description for browser acceptance.', unit: 'sack', availability: 'available', coverage: 'United Kingdom', imageAssetId: null } as const;
        // The supplier: one approved listing, discoverable, with a published telephone.
        const sup = await catalogue.create(theirs, { kind: 'product_sold', name: `Uxpop ${fx.run} oat flour`, ...listing });
        const supPending = await catalogue.change(theirs, sup.id, sup.version, 'submit');
        const supPublished = await catalogue.moderate(fx.moderator, sup.id, supPending.version, 'approve', 'Synthetic review passed');
        expect(supPublished.status).toBe('published');
        await catalogue.updateProfile(theirs, { discoverable: true, classifications: ['supplier'], version: (await catalogue.profile(supplier)).version });
        await contacts.publish(supplier, fx.ownerUser, { version: 0, telephone: { publish: true, value: '+442071234567' }, email: { publish: false }, whatsapp: { publish: false }, website: { publish: false }, address: { publish: false } });
        // The signed-up owner: opt in, then listings in every moderation state (published, pending, rejected, draft).
        await catalogue.updateProfile(mine, { discoverable: true, classifications: ['buyer'], version: (await catalogue.profile(business)).version });
        const make = (name: string) => catalogue.create(mine, { kind: 'service_offered', name: `Uxpop ${fx.run} ${name}`, ...listing });
        const a = await make('published service');
        const b = await make('pending service');
        const c = await make('rejected service');
        await make('draft service');
        const aPending = await catalogue.change(mine, a.id, a.version, 'submit');
        await catalogue.moderate(fx.moderator, a.id, aPending.version, 'approve', 'Synthetic review passed');
        await catalogue.change(mine, b.id, b.version, 'submit');
        const cPending = await catalogue.change(mine, c.id, c.version, 'submit');
        await catalogue.moderate(fx.moderator, c.id, cPending.version, 'reject', 'Synthetic rejection for acceptance');
        // A real inquiry thread, answered by the supplier (who accepts inquiries); the owner accepts them too.
        await inquiries.setPreference(theirs, true);
        await inquiries.setPreference(mine, true);
        const opened = await inquiries.open(mine, (await fx.q<{ profile_handle: string }>('SELECT profile_handle FROM business_public_profiles WHERE business_id = $1', [supplier]))[0]!.profile_handle, sup.id, `ux-${fx.run}`, 'Synthetic question about bulk pricing');
        await inquiries.reply(theirs, opened.id, 'Synthetic answer with the price list');
      }
    } finally { await fx.admin.end(); } // deliberately not fx.close(): the browser run needs the data and the active terms
  });
});
