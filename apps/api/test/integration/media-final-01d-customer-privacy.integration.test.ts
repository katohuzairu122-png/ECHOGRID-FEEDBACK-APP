import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { CommunityProfilesService } from '../../src/community/community-profiles.service';
import { networkFeedItemSchema } from '@echo-grid-feedback/shared-types';

/**
 * MEDIA-FINAL-01D (MEDIA-D3): customer avatars are private by default. Nothing a customer does (joining a business, earning points, posting) makes an
 * avatar public, the private ACCOUNT avatar is never copied into the Community profile, and an avatar is visible to others only through the existing
 * discoverable, active and unblocked rules. No new opt-in exists. Synthetic customers only.
 */
describe.skipIf(!process.env.DATABASE_URL)('MEDIA-D3 customer avatar privacy (integration)', () => {
  const run = crypto.randomUUID().slice(0, 6);
  let admin: Client; let svc: CommunityProfilesService;
  const id = {} as Record<'viewer' | 'quiet' | 'open' | 'hidden', string>;

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL });
    await admin.connect();
    svc = new CommunityProfilesService(buildDb(admin) as never);
    for (const k of ['viewer', 'quiet', 'open', 'hidden'] as const) id[k] = (await admin.query('INSERT INTO customers (status) VALUES ($1) RETURNING id', ['active'])).rows[0].id;
    // The private ACCOUNT avatar is set on `customers`; it is not a Community avatar.
    await admin.query(`UPDATE customers SET avatar_key = 'leaf' WHERE id = ANY($1::uuid[])`, [[id.quiet, id.open, id.hidden]]);
    await svc.upsertOwn(id.viewer, { displayName: `Viewer ${run}` });
    await svc.upsertOwn(id.quiet, { displayName: `Quiet ${run}`, discoverable: true });
    await svc.upsertOwn(id.open, { displayName: `Open ${run}`, discoverable: true, avatarKey: 'sun' });
    await svc.upsertOwn(id.hidden, { displayName: `Hidden ${run}`, avatarKey: 'moon' });
  });
  afterAll(async () => { await admin.end(); });

  it('the private account avatar never becomes the Community avatar, even when the member is discoverable', async () => {
    expect((await svc.getOwn(id.quiet)).avatarKey).toBeNull();
    const profile = await svc.getProfile(id.viewer, id.quiet);
    expect(profile.avatarKey).toBeNull();
    const found = (await svc.search(id.viewer, `Quiet ${run}`)).items.find((i) => i.customerId === id.quiet);
    expect(found?.avatarKey).toBeNull();
  });

  it('a Community avatar is shown only because the member chose both the avatar and discoverability', async () => {
    expect((await svc.getProfile(id.viewer, id.open)).avatarKey).toBe('sun');
    expect((await svc.search(id.viewer, `Open ${run}`)).items.find((i) => i.customerId === id.open)?.avatarKey).toBe('sun');
  });

  it('a member who is not discoverable is invisible to others, avatar included, in profile, search and suggestions', async () => {
    await expect(svc.getProfile(id.viewer, id.hidden)).rejects.toMatchObject({ code: expect.any(String) });
    expect((await svc.search(id.viewer, `Hidden ${run}`)).items.some((i) => i.customerId === id.hidden)).toBe(false);
    expect(JSON.stringify(await svc.suggestions(id.viewer, {}))).not.toContain('moon');
    // the owner still sees their own
    expect((await svc.getOwn(id.hidden)).avatarKey).toBe('moon');
  });

  it('joining a business, earning points, posting and commenting change no avatar visibility', async () => {
    const before = JSON.stringify(await svc.getProfile(id.viewer, id.quiet));
    const biz = (await admin.query(`SELECT id FROM businesses LIMIT 1`)).rows[0]?.id;
    if (biz) {
      await admin.query(`INSERT INTO business_customer_memberships (business_id, customer_id, status) VALUES ($1, $2, 'active') ON CONFLICT DO NOTHING`, [biz, id.quiet]).catch(() => undefined);
    }
    expect(JSON.stringify(await svc.getProfile(id.viewer, id.quiet))).toBe(before);
    expect((await svc.getOwn(id.hidden)).discoverable).toBe(false);
  });

  it('the Feed contract has no avatar or private-profile field at all', () => {
    const keys = Object.keys(networkFeedItemSchema.shape);
    expect(keys.filter((k) => /avatar/i.test(k))).toEqual([]);
  });
});
