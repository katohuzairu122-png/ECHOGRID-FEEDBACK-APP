import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { businessAssets, loyaltyCardDesigns } from '../db/schema';
import { AppError } from '../lib/errors';
import { ASSET_KINDS, type AssetKind, type ImageVerdict } from './image-validation';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
export type BusinessAssetRow = typeof businessAssets.$inferSelect;

/** Which asset kind each card-design image slot accepts. */
export const SLOT_KIND: Readonly<Record<string, AssetKind>> = {
  logoAssetId: 'card_logo',
  earnedStampAssetId: 'card_stamp',
  unearnedStampAssetId: 'card_stamp',
  backgroundAssetId: 'card_background',
  productAssetId: 'reward_image',
};

/**
 * The asset ids a design may reference: the business's own `ready` assets whose kind matches the slot they are used in. An id used in a slot of
 * the wrong kind is left out, so the publish gate refuses it. Pure; rows must already be filtered to the caller's business.
 */
export function ownedAssetIdsForDesign(design: Record<string, unknown>, readyRows: readonly Pick<BusinessAssetRow, 'id' | 'kind'>[]): Set<string> {
  const kindById = new Map(readyRows.map((r) => [r.id, r.kind]));
  const owned = new Set<string>();
  const bad = new Set<string>();
  for (const [slot, kind] of Object.entries(SLOT_KIND)) {
    const id = design[slot];
    if (typeof id !== 'string') continue;
    if (kindById.get(id) === kind) owned.add(id); else bad.add(id);
  }
  for (const id of bad) owned.delete(id);
  return owned;
}

const notFound = () => new AppError('Asset not found.', 404, 'ASSET_NOT_FOUND');

/**
 * CCP-04 asset registry over `business_assets` (migration 0124). Metadata only: bytes are validated by the pure image validator BEFORE a row is
 * registered, and the storage of the bytes is a separate concern (no object storage is bound yet). Every query is scoped to the caller's business.
 */
export class BusinessAssetService {
  constructor(private readonly db: Database) {}

  async registerPending(businessId: string, actorUserId: string, input: { kind: string; sha256: string; verdict: ImageVerdict }): Promise<BusinessAssetRow> {
    if (!(ASSET_KINDS as readonly string[]).includes(input.kind)) throw new AppError('Unknown asset kind.', 422, 'ASSET_KIND_INVALID');
    if (!input.verdict.ok) throw new AppError('This image cannot be accepted.', 422, 'ASSET_INVALID', { problem: input.verdict.problem });
    const id = crypto.randomUUID();
    const [row] = await this.db.insert(businessAssets).values({
      id, businessId, kind: input.kind, storageKey: `business-assets/${businessId}/${id}`, contentType: input.verdict.contentType,
      byteSize: input.verdict.byteSize, sha256: input.sha256, width: input.verdict.width, height: input.verdict.height, status: 'pending', createdBy: actorUserId,
    }).returning();
    return row!;
  }

  async get(businessId: string, id: string): Promise<BusinessAssetRow> {
    const [row] = await this.db.select().from(businessAssets).where(and(eq(businessAssets.id, id), eq(businessAssets.businessId, businessId))).limit(1);
    if (!row) throw notFound();
    return row;
  }

  async list(businessId: string, kind?: AssetKind): Promise<BusinessAssetRow[]> {
    const where = kind ? and(eq(businessAssets.businessId, businessId), eq(businessAssets.kind, kind)) : eq(businessAssets.businessId, businessId);
    return this.db.select().from(businessAssets).where(where).orderBy(desc(businessAssets.createdAt));
  }

  /** Called once the bytes are safely stored. Only a pending asset can become ready. */
  async markReady(businessId: string, id: string): Promise<BusinessAssetRow> {
    const [row] = await this.db.update(businessAssets).set({ status: 'ready', readyAt: new Date() })
      .where(and(eq(businessAssets.id, id), eq(businessAssets.businessId, businessId), eq(businessAssets.status, 'pending'))).returning();
    if (!row) { await this.get(businessId, id); throw new AppError('Only a pending asset can be marked ready.', 409, 'ASSET_NOT_PENDING'); }
    return row;
  }

  /** An asset that a draft or published card design still references cannot be removed. */
  async remove(businessId: string, id: string): Promise<BusinessAssetRow> {
    return this.db.transaction(async (tx: Tx) => {
      const [asset] = await tx.select().from(businessAssets).where(and(eq(businessAssets.id, id), eq(businessAssets.businessId, businessId))).for('update').limit(1);
      if (!asset) throw notFound();
      if (asset.status === 'removed') throw new AppError('This asset is already removed.', 409, 'ASSET_REMOVED');
      const [used] = await tx.select({ id: loyaltyCardDesigns.id }).from(loyaltyCardDesigns).where(and(
        eq(loyaltyCardDesigns.businessId, businessId), inArray(loyaltyCardDesigns.status, ['draft', 'published']),
        or(...Object.keys(SLOT_KIND).map((slot) => sql`${loyaltyCardDesigns.design} ->> ${slot} = ${id}`)),
      )).limit(1);
      if (used) throw new AppError('This asset is used by a card design.', 409, 'ASSET_IN_USE');
      const [removed] = await tx.update(businessAssets).set({ status: 'removed', removedAt: new Date() }).where(eq(businessAssets.id, id)).returning();
      return removed!;
    });
  }

  /** Ready assets of this business among `ids` (used by the card-design publish gate). */
  static async readyAmong(tx: Tx | Database, businessId: string, ids: readonly string[]): Promise<Pick<BusinessAssetRow, 'id' | 'kind'>[]> {
    if (ids.length === 0) return [];
    return tx.select({ id: businessAssets.id, kind: businessAssets.kind }).from(businessAssets)
      .where(and(eq(businessAssets.businessId, businessId), eq(businessAssets.status, 'ready'), inArray(businessAssets.id, [...ids])));
  }
}
