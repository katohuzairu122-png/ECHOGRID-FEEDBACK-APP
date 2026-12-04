import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Client } from 'pg';
import { buildDb } from '../../src/db/client';
import { BusinessAssetService } from '../../src/assets/business-asset.service';

/** CCP-04 asset registry (migration 0124): DB guards and service rules on the real table. Needs DATABASE_URL; skipped otherwise. */
describe.skipIf(!process.env.DATABASE_URL)('business assets (integration)', () => {
  let client: Client;
  let service: BusinessAssetService;
  let bizA: string;
  let bizB: string;
  const tag = crypto.randomUUID().slice(0, 8);
  const verdict = { ok: true as const, contentType: 'image/png' as const, byteSize: 1234, width: 128, height: 128 };
  const hash = (n: number) => n.toString(16).padStart(64, '0');

  beforeAll(async () => {
    client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    service = new BusinessAssetService(buildDb(client));
    bizA = (await client.query(`insert into businesses (name, slug) values ('Asset A', $1) returning id`, [`asset-a-${tag}`])).rows[0].id;
    bizB = (await client.query(`insert into businesses (name, slug) values ('Asset B', $1) returning id`, [`asset-b-${tag}`])).rows[0].id;
  });
  afterAll(async () => { await client.end(); });

  it('registers a pending asset with an opaque, business-scoped storage key', async () => {
    const row = await service.registerPending(bizA, bizA, { kind: 'card_logo', sha256: hash(1), verdict });
    expect(row).toMatchObject({ status: 'pending', kind: 'card_logo', byteSize: 1234 });
    expect(row.storageKey).toBe(`business-assets/${bizA}/${row.id}`);
    expect(row.readyAt).toBeNull();
  });

  it('refuses an invalid verdict or unknown kind before touching the database', async () => {
    await expect(service.registerPending(bizA, bizA, { kind: 'card_logo', sha256: hash(2), verdict: { ok: false, problem: 'unsupported_type' } })).rejects.toMatchObject({ code: 'ASSET_INVALID', status: 422 });
    await expect(service.registerPending(bizA, bizA, { kind: 'avatar', sha256: hash(2), verdict })).rejects.toMatchObject({ code: 'ASSET_KIND_INVALID' });
  });

  it('refuses a malformed hash and a duplicate live upload of the same content', async () => {
    await expect(service.registerPending(bizA, bizA, { kind: 'card_logo', sha256: 'XYZ', verdict })).rejects.toMatchObject({ cause: { constraint: 'business_assets_sha256_check' } });
    await expect(service.registerPending(bizA, bizA, { kind: 'card_logo', sha256: hash(1), verdict })).rejects.toMatchObject({ code: 'ASSET_DUPLICATE', status: 409 }); // the unique index still guards; the caller gets a clear conflict, not a 500
    expect(await service.registerPending(bizB, bizB, { kind: 'card_logo', sha256: hash(1), verdict })).toMatchObject({ status: 'pending' });
  });

  it('is tenant-scoped', async () => {
    const [mine] = await service.list(bizA);
    await expect(service.get(bizB, mine!.id)).rejects.toMatchObject({ code: 'ASSET_NOT_FOUND' });
    await expect(service.markReady(bizB, mine!.id)).rejects.toMatchObject({ code: 'ASSET_NOT_FOUND' });
    await expect(service.remove(bizB, mine!.id)).rejects.toMatchObject({ code: 'ASSET_NOT_FOUND' });
    expect(await BusinessAssetService.readyAmong(buildDb(client), bizB, [mine!.id])).toEqual([]);
  });

  it('marks a pending asset ready once, and reports it as ready for its own business only', async () => {
    const asset = await service.registerPending(bizA, bizA, { kind: 'card_stamp', sha256: hash(3), verdict });
    expect(await BusinessAssetService.readyAmong(buildDb(client), bizA, [asset.id])).toEqual([]);
    const ready = await service.markReady(bizA, asset.id);
    expect(ready.status).toBe('ready');
    expect(ready.readyAt).not.toBeNull();
    await expect(service.markReady(bizA, asset.id)).rejects.toMatchObject({ code: 'ASSET_NOT_PENDING' });
    expect(await BusinessAssetService.readyAmong(buildDb(client), bizA, [asset.id])).toEqual([{ id: asset.id, kind: 'card_stamp' }]);
    expect(await BusinessAssetService.readyAmong(buildDb(client), bizB, [asset.id])).toEqual([]);
  });

  it('removes an asset once, never revives it, and keeps it out of the ready set', async () => {
    const asset = await service.registerPending(bizA, bizA, { kind: 'card_background', sha256: hash(4), verdict: { ...verdict, width: 800, height: 400 } });
    await service.markReady(bizA, asset.id);
    const removed = await service.remove(bizA, asset.id);
    expect(removed.status).toBe('removed');
    await expect(service.remove(bizA, asset.id)).rejects.toMatchObject({ code: 'ASSET_REMOVED' });
    expect(await BusinessAssetService.readyAmong(buildDb(client), bizA, [asset.id])).toEqual([]);
    await expect(client.query(`update business_assets set status = 'ready', ready_at = now() where id = $1`, [asset.id])).rejects.toThrow(/cannot be revived/);
    // a removed asset frees its content hash for a fresh upload
    expect(await service.registerPending(bizA, bizA, { kind: 'card_background', sha256: hash(4), verdict: { ...verdict, width: 800, height: 400 } })).toMatchObject({ status: 'pending' });
  });

  it('refuses to remove an asset that a draft or published card design references', async () => {
    const programme = (await client.query(`insert into loyalty_programs (business_id, type) values ($1, 'LP-01') returning id`, [bizA])).rows[0].id;
    const asset = await service.registerPending(bizA, bizA, { kind: 'card_logo', sha256: hash(5), verdict });
    await service.markReady(bizA, asset.id);
    await client.query(`insert into loyalty_card_designs (business_id, program_id, version, design) values ($1, $2, 1, $3::jsonb)`, [bizA, programme, JSON.stringify({ logoAssetId: asset.id })]);
    await expect(service.remove(bizA, asset.id)).rejects.toMatchObject({ code: 'ASSET_IN_USE', status: 409 });
    await client.query(`update loyalty_card_designs set status = 'archived', archived_at = now() where program_id = $1`, [programme]);
    expect((await service.remove(bizA, asset.id)).status).toBe('removed');
  });

  it('keeps content immutable and never deletes or truncates', async () => {
    const [row] = await service.list(bizA, 'card_stamp');
    for (const col of ['sha256', 'storage_key', 'kind', 'byte_size', 'width', 'content_type']) {
      const value = col === 'sha256' ? `'${hash(99)}'` : col === 'storage_key' ? `'x'` : col === 'kind' ? `'card_logo'` : col === 'content_type' ? `'image/jpeg'` : '7';
      await expect(client.query(`update business_assets set ${col} = ${value} where id = $1`, [row!.id])).rejects.toThrow(/immutable/);
    }
    await expect(client.query(`update business_assets set status = 'pending', ready_at = null where id = $1`, [row!.id])).rejects.toThrow(/cannot return to pending/);
    await expect(client.query(`delete from business_assets where id = $1`, [row!.id])).rejects.toThrow(/never deleted or truncated/);
    await expect(client.query(`truncate business_assets`)).rejects.toThrow(/never deleted or truncated|cannot truncate a table referenced/);
  });
});
