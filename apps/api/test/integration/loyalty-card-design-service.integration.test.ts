import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { LoyaltyCardDesignService } from '../../src/loyalty/card-design/card-design.service';
import { BusinessAssetService } from '../../src/assets/business-asset.service';

/** CCP-04 service over the real table (migration 0123): tenant scoping, versioning, publish/archive rules. Needs DATABASE_URL; skipped otherwise. */
describe.skipIf(!process.env.DATABASE_URL)('loyalty card design service (integration)', () => {
  let client: Client;
  let service: LoyaltyCardDesignService;
  let bizA: string;
  let bizB: string;
  let programme: string;
  const tag = crypto.randomUUID().slice(0, 8);
  const design = { programmeName: 'Morning Brew', backgroundColor: '#1f2937', textColor: '#ffffff', accentColor: '#f59e0b', stampIcon: 'coffee', progressStyle: 'stamps_grid', showTier: true, showRewardAvailability: true, showQr: true, termsText: 'Valid at all branches.' };

  beforeAll(async () => {
    client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    service = new LoyaltyCardDesignService(buildDb(client));
    bizA = (await client.query(`insert into businesses (name, slug) values ('Svc A', $1) returning id`, [`svc-a-${tag}`])).rows[0].id;
    bizB = (await client.query(`insert into businesses (name, slug) values ('Svc B', $1) returning id`, [`svc-b-${tag}`])).rows[0].id;
    programme = (await client.query(`insert into loyalty_programs (business_id, type) values ($1, 'LP-01') returning id`, [bizA])).rows[0].id;
  });
  afterAll(async () => { await client.end(); });

  it('creates numbered drafts and refuses a non-visual or invalid body', async () => {
    const v1 = await service.createDraft(bizA, bizA, programme, design);
    const v2 = await service.createDraft(bizA, bizA, programme, { ...design, programmeName: 'Evening' });
    expect([v1.version, v2.version, v1.status]).toEqual([1, 2, 'draft']);
    await expect(service.createDraft(bizA, bizA, programme, { ...design, points: 5 })).rejects.toMatchObject({ code: 'CARD_DESIGN_INVALID', status: 422 });
    await expect(service.createDraft(bizA, bizA, programme, { ...design, textColor: '#1f2937' })).rejects.toMatchObject({ code: 'CARD_DESIGN_INVALID' });
  });

  it('is tenant-scoped: another business sees and changes nothing', async () => {
    const [first] = await service.list(bizA, programme);
    await expect(service.createDraft(bizB, bizB, programme, design)).rejects.toMatchObject({ code: 'PROGRAM_NOT_FOUND' });
    await expect(service.get(bizB, first!.id)).rejects.toMatchObject({ code: 'CARD_DESIGN_NOT_FOUND' });
    await expect(service.publish(bizB, first!.id)).rejects.toMatchObject({ code: 'CARD_DESIGN_NOT_FOUND' });
    expect(await service.list(bizB, programme)).toEqual([]);
  });

  it('edits only drafts; publishing archives the previous published version', async () => {
    const [v2, v1] = await service.list(bizA, programme);
    const edited = await service.updateDraft(bizA, v1!.id, { ...design, programmeName: 'Renamed' });
    expect((edited.design as { programmeName: string }).programmeName).toBe('Renamed');
    const p1 = await service.publish(bizA, v1!.id);
    expect(p1.status).toBe('published');
    await expect(service.updateDraft(bizA, v1!.id, design)).rejects.toMatchObject({ code: 'CARD_DESIGN_NOT_DRAFT' });
    await expect(service.publish(bizA, v1!.id)).rejects.toMatchObject({ code: 'CARD_DESIGN_NOT_DRAFT' });
    const p2 = await service.publish(bizA, v2!.id);
    expect(p2.status).toBe('published');
    expect((await service.get(bizA, v1!.id)).status).toBe('archived');
    const published = (await service.list(bizA, programme)).filter((r) => r.status === 'published');
    expect(published).toHaveLength(1);
  });

  it('publishes a design whose images are ready assets of this business with matching kinds', async () => {
    const assets = new BusinessAssetService(buildDb(client));
    const verdict = { ok: true as const, contentType: 'image/png' as const, byteSize: 900, width: 128, height: 128 };
    const make = async (kind: string, n: number) => {
      const row = await assets.registerPending(bizA, bizA, { kind, sha256: `${n}`.padStart(64, 'a'), verdict });
      return (await assets.markReady(bizA, row.id)).id;
    };
    const logo = await make('card_logo', 1);
    const stamp = await make('card_stamp', 2);
    const draft = await service.createDraft(bizA, bizA, programme, { ...design, logoAssetId: logo, earnedStampAssetId: stamp, unearnedStampAssetId: stamp });
    expect((await service.publish(bizA, draft.id)).status).toBe('published');
  });

  it('refuses to publish a design that references an unowned, pending, removed, wrong-kind or unknown asset', async () => {
    const assets = new BusinessAssetService(buildDb(client));
    const verdict = { ok: true as const, contentType: 'image/png' as const, byteSize: 900, width: 128, height: 128 };
    const register = (business: string, kind: string, n: number) => assets.registerPending(business, business, { kind, sha256: `${n}`.padStart(64, 'b'), verdict });
    const otherBusinessAsset = await register(bizB, 'card_logo', 10);
    await assets.markReady(bizB, otherBusinessAsset.id);
    const pending = await register(bizA, 'card_logo', 11);
    const removed = await register(bizA, 'card_logo', 12);
    await assets.markReady(bizA, removed.id);
    await assets.remove(bizA, removed.id);
    const wrongKind = await register(bizA, 'card_stamp', 13);
    await assets.markReady(bizA, wrongKind.id);
    for (const id of [otherBusinessAsset.id, pending.id, removed.id, wrongKind.id, crypto.randomUUID()]) {
      const draft = await service.createDraft(bizA, bizA, programme, { ...design, logoAssetId: id });
      await expect(service.publish(bizA, draft.id), id).rejects.toMatchObject({ code: 'CARD_DESIGN_NOT_PUBLISHABLE', status: 422 });
    }
  });

  it('refuses to publish for an inactive or retired programme', async () => {
    const other = (await client.query(`insert into loyalty_programs (business_id, type) values ($1, 'LP-01') returning id`, [bizA])).rows[0].id;
    await client.query(`insert into loyalty_program_versions (program_id, business_id, version, config, config_hash) values ($1, $2, 1, '{}', $3)`, [other, bizA, `hash-${tag}`]);
    for (const status of ['validated', 'active', 'inactive']) await client.query(`update loyalty_programs set status = $2 where id = $1`, [other, status]);
    const draft = await service.createDraft(bizA, bizA, other, design);
    await expect(service.publish(bizA, draft.id)).rejects.toMatchObject({ code: 'CARD_DESIGN_NOT_PUBLISHABLE' });
  });

  it('archives once and never revives', async () => {
    const draft = await service.createDraft(bizA, bizA, programme, design);
    const archived = await service.archive(bizA, draft.id);
    expect(archived.status).toBe('archived');
    await expect(service.archive(bizA, draft.id)).rejects.toMatchObject({ code: 'CARD_DESIGN_ARCHIVED' });
    await expect(service.publish(bizA, draft.id)).rejects.toMatchObject({ code: 'CARD_DESIGN_NOT_DRAFT' });
  });
  it('starts a draft from a starter of the programme\'s own type, with the business\'s visual overrides, and refuses anything else', async () => {
    const row = await service.createDraftFromStarter(bizA, bizA, programme, 'LP-01.bold', { programmeName: 'Our stamps', accentColor: '#ff8800' });
    expect(row.status).toBe('draft');
    expect(row.design).toMatchObject({ programmeName: 'Our stamps', accentColor: '#ff8800', backgroundColor: '#111827', progressStyle: 'stamps_grid' });
    await expect(service.createDraftFromStarter(bizA, bizA, programme, 'LP-05.bold', {})).rejects.toMatchObject({ code: 'CARD_STARTER_TYPE_MISMATCH' });
    await expect(service.createDraftFromStarter(bizA, bizA, programme, 'LP-01.nope', {})).rejects.toMatchObject({ code: 'CARD_STARTER_NOT_FOUND' });
    await expect(service.createDraftFromStarter(bizB, bizB, programme, 'LP-01.bold', {})).rejects.toMatchObject({ code: 'PROGRAM_NOT_FOUND' });
    await expect(service.createDraftFromStarter(bizA, bizA, programme, 'LP-01.bold', { points: 5 })).rejects.toMatchObject({ code: 'CARD_DESIGN_INVALID' });
    await expect(service.createDraftFromStarter(bizA, bizA, programme, 'LP-01.bold', { textColor: '#222222' })).rejects.toMatchObject({ code: 'CARD_DESIGN_INVALID' });
  });
});
