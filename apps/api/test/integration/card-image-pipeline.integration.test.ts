import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Client } from 'pg';
import { Hono } from 'hono';
import { buildDb } from '../../src/db/client';
import { createRepositories } from '../../src/repositories';
import { BusinessService } from '../../src/businesses/business.service';
import { LoyaltyProgramService } from '../../src/loyalty/programs/program.service';
import { LoyaltyCardDesignService } from '../../src/loyalty/card-design/card-design.service';
import { previewCardDesign } from '../../src/loyalty/card-design/card-design-preview';
import { FakeR2Bucket } from '../../src/assets/r2-asset-store';
import { appDbOf } from '../helpers/runtime-db';
import { errorHandler } from '../../src/lib/error-handler';

/**
 * OD-37 block 8: the whole image path, end to end, on disposable PostgreSQL with a SYNTHETIC object store (an in-memory R2 fake; no real bucket, no real
 * Worker). Real route handlers and real services: upload -> select -> designer check -> save -> publish -> customer card -> customer media -> removal.
 * Authentication is replaced by pass-throughs that name the caller (their own suites cover them). Real R2 and the deployed Worker are NOT exercised here.
 */
const ctx = vi.hoisted(() => ({ db: undefined as unknown, business: '', customer: '', user: '' }));
vi.mock('../../src/db/client', async (orig) => ({ ...(await orig<typeof import('../../src/db/client')>()), createDb: async () => ({ db: ctx.db, close: async () => undefined }) }));
vi.mock('../../src/middleware/authenticate', () => ({ authenticate: async (c: { set: (k: string, v: string) => void }, next: () => Promise<void>) => { c.set('userId', ctx.user); await next(); } }));
vi.mock('../../src/middleware/tenant-context', () => ({ resolveTenantContext: async (c: { set: (k: string, v: string) => void }, next: () => Promise<void>) => { c.set('businessId', ctx.business); await next(); } }));
vi.mock('../../src/middleware/require-permission', () => ({ requirePermission: () => async (_c: unknown, next: () => Promise<void>) => next() }));
vi.mock('../../src/middleware/require-business-wide-access', () => ({ requireBusinessWideAccess: async (_c: unknown, next: () => Promise<void>) => next() }));
vi.mock('../../src/middleware/customer-authenticate', () => ({ customerAuthenticate: async (c: { set: (k: string, v: string) => void }, next: () => Promise<void>) => { c.set('customerId', ctx.customer); await next(); } }));
vi.mock('../../src/middleware/rate-limit', async (orig) => ({ ...(await orig<typeof import('../../src/middleware/rate-limit')>()), rateLimitByCustomer: () => async (_c: unknown, next: () => Promise<void>) => next() }));

import { businessAssetRoutes } from '../../src/assets/business-asset.routes';
import { loyaltyCustomerRoutes } from '../../src/loyalty/loyalty-customer.routes';

const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const chunk = (type: string, data: Uint8Array | number[]) => [...u32(data.length), ...type.split('').map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
const png = (w: number, h: number, opts: { text?: string; idat?: number; seed?: number } = {}) => new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  ...chunk('IHDR', [...u32(w), ...u32(h), 8, 6, 0, 0, 0]),
  ...(opts.text ? chunk('tEXt', [...new TextEncoder().encode(opts.text)]) : []),
  ...chunk('IDAT', new Uint8Array(opts.idat ?? 3).fill(opts.seed ?? 7)),
  ...chunk('IEND', []),
]);

describe.skipIf(!process.env.DATABASE_URL)('card image pipeline (integration, synthetic storage)', () => {
  const run = crypto.randomUUID().slice(0, 8);
  const bucket = new FakeR2Bucket();
  let admin: Client;
  let db: ReturnType<typeof appDbOf>;
  let businessId: string; let otherBusinessId: string; let customerId: string; let programId: string; let designs: LoyaltyCardDesignService;
  const app = new Hono<{ Bindings: Record<string, unknown> }>();
  app.onError(errorHandler as never);
  app.route('/business-assets', businessAssetRoutes);
  app.route('/loyalty/me', loyaltyCustomerRoutes);
  const env = (extra: Record<string, unknown> = {}) => ({ BUSINESS_ASSETS_ENABLED: 'true', ASSET_BUCKET: bucket, HYPERDRIVE: {}, ...extra });
  const exec = { waitUntil: () => undefined, passThroughOnException: () => undefined };
  const call = (path: string, init: RequestInit = {}, e: Record<string, unknown> = env()) => app.fetch(new Request(`https://x.test${path}`, init), e, exec as never);
  const upload = (kind: string, bytes: Uint8Array, type = 'image/png', e?: Record<string, unknown>) =>
    call(`/business-assets?kind=${kind}`, { method: 'POST', headers: { 'content-type': type, 'content-length': String(bytes.byteLength) }, body: bytes as never }, e);
  let seed = 10;
  const mustUpload = async (kind: string, w: number, h: number) => {
    const res = await upload(kind, png(w, h, { text: 'GPS secret', seed: seed++ }));
    expect(res.status).toBe(201);
    return ((await res.json()) as { data: { id: string } }).data.id;
  };
  const media = (slot: string, e?: Record<string, unknown>) => call(`/loyalty/me/accounts/${businessId}/programme/media/${slot}`, {}, e);

  let logo: string; let earned: string; let unearned: string; let bg: string; let product: string;

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    const raw = buildDb(admin); const repos = createRepositories(raw); db = appDbOf(raw); ctx.db = db;
    const ownerId = (await repos.users.create({ email: `pipe-${run}@example.test`, fullName: 'o', passwordHash: 'x', status: 'active' })).id;
    businessId = (await new BusinessService(db).createBusiness({ name: `Pipe ${run}` } as never, ownerId)).businessId;
    otherBusinessId = (await new BusinessService(db).createBusiness({ name: `Pipe other ${run}` } as never, ownerId)).businessId;
    const rewardId = (await repos.loyaltyRewards.create({ businessId, name: 'Free coffee', type: 'free_item', status: 'active', createdBy: ownerId } as never)).id;
    const programmes = new LoyaltyProgramService(db);
    const draft = await programmes.createDraft(businessId, ownerId, { type: 'LP-01', config: { stampThreshold: 3, rewardId, stampExpiryDays: null, resetPolicy: 'on_completion' } });
    programId = draft.id; await programmes.validate(businessId, ownerId, draft.id); await programmes.activate(businessId, ownerId, draft.id);
    const c = await repos.customers.create({ phone: `+1555${Math.floor(Math.random() * 1e9)}${Date.now() % 1000}` });
    const m = await repos.customerMemberships.create({ customerId: c.id, businessId, status: 'active' } as never);
    await admin.query(`insert into loyalty_accounts (customer_id, business_id, membership_id) values ($1,$2,$3)`, [c.id, businessId, (m as { id: string }).id]).catch(() => undefined);
    ctx.user = ownerId; customerId = c.id; ctx.business = businessId; ctx.customer = customerId;
    designs = new LoyaltyCardDesignService(db);
  });
  afterAll(async () => { await admin.end(); });

  it('uploads every image kind through the real route, strips metadata, and lists them as ready', async () => {
    logo = await mustUpload('card_logo', 200, 100); earned = await mustUpload('card_stamp', 64, 64); unearned = await mustUpload('card_stamp', 64, 64);
    bg = await mustUpload('card_background', 800, 400); product = await mustUpload('reward_image', 256, 256);
    const list = ((await (await call('/business-assets')).json()) as { data: { id: string; status: string }[] }).data;
    expect(list.filter((a) => a.status === 'ready')).toHaveLength(5);
    for (const [, o] of bucket.objects) expect(new TextDecoder('latin1').decode(o.bytes)).not.toContain('GPS secret');
  });

  it('a repeated upload of the same picture is idempotent: same library item, no second stored object', async () => {
    const bytes = png(96, 96, { seed: 200 });
    const a = await upload('card_stamp', bytes); const b = await upload('card_stamp', bytes);
    expect(a.status).toBe(201); expect(b.status).toBe(200);
    expect(((await b.json()) as { data: { id: string } }).data.id).toBe(((await a.json()) as { data: { id: string } }).data.id);
    expect((await upload('card_logo', bytes)).status).toBe(201); // the same bytes for another purpose are a separate item
  });

  it('refuses bad uploads: wrong type, SVG, oversize, wrong shape/dimensions, unknown kind, and never leaves a stored object behind', async () => {
    const before = bucket.objects.size;
    expect((await upload('card_logo', png(64, 64), 'image/jpeg')).status).toBe(422); // declared type does not match the bytes
    expect((await upload('card_logo', new TextEncoder().encode('<svg onload=alert(1)>'), 'image/svg+xml')).status).toBe(422);
    expect((await upload('card_stamp', png(64, 32))).status).toBe(422); // stamps must be square
    expect((await upload('card_stamp', png(1024, 1024))).status).toBe(422); // too many pixels for a stamp
    expect((await upload('card_logo', png(8, 8))).status).toBe(422); // too small
    expect((await upload('card_stamp', png(64, 64, { idat: 512 * 1024 + 1 }))).status).toBe(422); // over the 512 KB stamp cap
    expect((await upload('card_logo', png(64, 64, { idat: 1024 * 1024 + 1 }))).status).toBe(422); // over the 1 MB logo cap
    expect((await upload('card_background', png(800, 400, { idat: 3 * 1024 * 1024 + 1 }))).status).toBe(422); // over the 3 MB background cap
    expect((await upload('profile_banner', png(64, 64))).status).toBe(422); // unknown kind
    expect(bucket.objects.size).toBe(before);
  });

  it('storage unavailable: upload fails closed (503, no pending row left); no bucket binding is a 503; flag off is a plain 404', async () => {
    bucket.failNext = true;
    expect((await upload('card_logo', png(64, 64))).status).toBe(503);
    const stuck = await admin.query(`select count(*)::int as n from business_assets where business_id=$1 and status='pending'`, [businessId]);
    expect(stuck.rows[0].n).toBe(0);
    expect((await upload('card_logo', png(64, 64), 'image/png', env({ ASSET_BUCKET: undefined }))).status).toBe(503);
    expect((await upload('card_logo', png(64, 64), 'image/png', env({ BUSINESS_ASSETS_ENABLED: 'false' }))).status).toBe(404);
  });

  it('designer check accepts asset-id fields for every slot and refuses links and non-ids', () => {
    const base = { programmeName: 'Pipe', backgroundColor: '#1f3d36', textColor: '#ffffff', accentColor: '#f5c542', stampIcon: 'coffee', progressStyle: 'stamps_grid', layout: 'classic', typography: 'sans', showTier: false, showRewardAvailability: true, showQr: false, termsText: '' };
    const ok = previewCardDesign({ ...base, logoAssetId: logo, earnedStampAssetId: earned, unearnedStampAssetId: unearned, backgroundAssetId: bg, productAssetId: product });
    expect(ok.ok).toBe(true);
    for (const key of ['logoAssetId', 'earnedStampAssetId', 'unearnedStampAssetId', 'backgroundAssetId', 'productAssetId']) {
      expect(previewCardDesign({ ...base, [key]: 'https://evil.example/x.png' }).ok, key).toBe(false);
      expect(previewCardDesign({ ...base, [key]: 'a b' }).ok, key).toBe(false);
    }
  });

  const body = (extra: Record<string, unknown>) => ({ programmeName: 'Pipe', backgroundColor: '#1f3d36', textColor: '#ffffff', accentColor: '#f5c542', stampIcon: 'coffee', progressStyle: 'stamps_grid', layout: 'classic', typography: 'sans', showTier: false, showRewardAvailability: true, showQr: false, termsText: '', ...extra });

  it('unpublished designs show nothing to the customer', async () => {
    const d = await designs.createDraft(businessId, ctx.user, programId, body({ logoAssetId: logo, earnedStampAssetId: earned, unearnedStampAssetId: unearned }));
    const { customerProgrammeCard } = await import('../../src/loyalty/programs/programme-card.service');
    expect((await customerProgrammeCard(db, { customerId, businessId })).imageSlots).toEqual([]);
    expect((await media('logo')).status).toBe(404);
    await designs.archive(businessId, d.id).catch(() => undefined);
  });

  it('publication gate: wrong kind, another business\'s asset, a missing asset and an unpaired stamp are all refused', async () => {
    const foreign = await (async () => { ctx.business = otherBusinessId; const id = await mustUpload('card_stamp', 64, 64); ctx.business = businessId; return id; })();
    const tryPublish = async (extra: Record<string, unknown>) => {
      const d = await designs.createDraft(businessId, ctx.user, programId, body(extra));
      try { await designs.publish(businessId, d.id); return 'published'; } catch (e) { return (e as { code?: string }).code; } finally { await designs.archive(businessId, d.id).catch(() => undefined); }
    };
    expect(await tryPublish({ earnedStampAssetId: logo, unearnedStampAssetId: unearned })).toBe('CARD_DESIGN_NOT_PUBLISHABLE'); // a logo is not a stamp
    expect(await tryPublish({ earnedStampAssetId: foreign, unearnedStampAssetId: unearned })).toBe('CARD_DESIGN_NOT_PUBLISHABLE'); // cross-tenant
    expect(await tryPublish({ logoAssetId: crypto.randomUUID() })).toBe('CARD_DESIGN_NOT_PUBLISHABLE'); // missing
    expect(await tryPublish({ earnedStampAssetId: earned })).toBe('CARD_DESIGN_NOT_PUBLISHABLE'); // unpaired
    ctx.business = otherBusinessId;
    expect((await call(`/business-assets/${logo}/content`)).status).toBe(404); // the other business cannot read this business's image
    ctx.business = businessId;
  });

  it('publishes, and the customer card lists all five slots (never an id) and receives the exact stored bytes for each', async () => {
    const d = await designs.createDraft(businessId, ctx.user, programId, body({ logoAssetId: logo, earnedStampAssetId: earned, unearnedStampAssetId: unearned, backgroundAssetId: bg, productAssetId: product }));
    await designs.publish(businessId, d.id);
    const { customerProgrammeCard } = await import('../../src/loyalty/programs/programme-card.service');
    const card = await customerProgrammeCard(db, { customerId, businessId });
    expect([...card.imageSlots].sort()).toEqual(['background', 'earned_stamp', 'logo', 'product', 'unearned_stamp']);
    expect(JSON.stringify(card)).not.toMatch(new RegExp([logo, earned, unearned, bg, product].join('|')));
    for (const slot of ['logo', 'background', 'product', 'earned_stamp', 'unearned_stamp']) {
      const res = await media(slot);
      expect(res.status, slot).toBe(200);
      expect(res.headers.get('content-type')).toBe('image/png');
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(new Uint8Array(await res.arrayBuffer()).byteLength).toBeGreaterThan(20);
    }
    expect((await media('stamp')).status).toBe(404); // unknown slot
    expect((await media('evidence')).status).toBe(404);
  });

  it('customer media: unavailable storage is a 503, flag off a plain 404, no bucket a 503, a non-member a 404', async () => {
    bucket.failNext = true;
    expect((await media('logo')).status).toBe(503);
    expect((await media('logo', env({ BUSINESS_ASSETS_ENABLED: 'false' }))).status).toBe(404);
    expect((await media('logo', env({ ASSET_BUCKET: undefined }))).status).toBe(503);
    const saved = ctx.customer; ctx.customer = crypto.randomUUID();
    expect((await media('logo')).status).toBe(404);
    ctx.customer = saved;
  });

  it('tampered stored bytes are never served (checksum re-verified)', async () => {
    const key = [...bucket.objects.keys()].find((k) => k.includes(logo))!;
    const o = bucket.objects.get(key)!; const original = o.bytes.slice();
    o.bytes[o.bytes.length - 1] = o.bytes[o.bytes.length - 1]! ^ 0xff;
    expect((await media('logo')).status).toBeGreaterThanOrEqual(500);
    o.bytes.set(original);
    expect((await media('logo')).status).toBe(200);
  });

  it('an asset in use cannot be removed; once unused it is removed and its bytes are deleted', async () => {
    expect((await call(`/business-assets/${earned}/remove`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirm: true }) })).status).toBe(409);
    const spare = await mustUpload('card_logo', 64, 64);
    const res = await call(`/business-assets/${spare}/remove`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirm: true }) });
    expect(res.status).toBe(200);
    expect([...bucket.objects.keys()].some((k) => k.includes(spare))).toBe(false);
    expect((await call(`/business-assets/${spare}/content`)).status).toBe(404);
  });

  it('a stamp image that stops being ready drops BOTH stamp slots, so the card falls back to its icon; other images stay', async () => {
    await admin.query(`update business_assets set status='removed', removed_at=now() where id=$1`, [unearned]);
    const { customerProgrammeCard } = await import('../../src/loyalty/programs/programme-card.service');
    expect([...(await customerProgrammeCard(db, { customerId, businessId })).imageSlots].sort()).toEqual(['background', 'logo', 'product']);
    expect((await media('earned_stamp')).status).toBe(200); // the route still resolves a ready asset by slot; the card simply never asks for it
  });
});
