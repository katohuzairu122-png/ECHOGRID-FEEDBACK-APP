import { pgTable, uuid, text, integer, timestamp, uniqueIndex, index, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { businesses } from './businesses';

/**
 * CCP-04 asset registry (migration 0124, NOT applied anywhere). Metadata for business-owned images used on loyalty cards. The BYTES live in object
 * storage (none is bound yet); this table records what was stored and whether it passed validation, so a card design can only reference an asset
 * its own business owns and that is `ready`. Content columns are immutable (trigger): an asset never changes, it is removed and re-uploaded.
 * A removed asset is never revived; rows are never deleted or truncated. No byte content and no public URL is stored here.
 */
export const BUSINESS_ASSET_KINDS = ['card_logo', 'card_stamp', 'card_background', 'profile_logo', 'profile_cover'] as const;
export const BUSINESS_ASSET_STATUSES = ['pending', 'ready', 'removed'] as const;

export const businessAssets = pgTable(
  'business_assets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
    kind: text('kind').notNull(),
    storageKey: text('storage_key').notNull(),
    contentType: text('content_type').notNull(),
    byteSize: integer('byte_size').notNull(),
    sha256: text('sha256').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    status: text('status').notNull().default('pending'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    readyAt: timestamp('ready_at', { withTimezone: true }),
    removedAt: timestamp('removed_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('business_assets_storage_key_uq').on(t.storageKey),
    uniqueIndex('business_assets_business_hash_kind_uq').on(t.businessId, t.sha256, t.kind).where(sql`${t.status} <> 'removed'`),
    index('business_assets_business_idx').on(t.businessId),
    check('business_assets_kind_check', sql`${t.kind} IN ('card_logo', 'card_stamp', 'card_background', 'profile_logo', 'profile_cover', 'reward_image', 'illustration', 'post_image')`),
    check('business_assets_status_check', sql`${t.status} IN ('pending', 'ready', 'removed')`),
    check('business_assets_type_check', sql`${t.contentType} IN ('image/png', 'image/jpeg', 'image/webp')`),
    check('business_assets_size_check', sql`${t.byteSize} BETWEEN 1 AND 5242880`),
    check('business_assets_dimensions_check', sql`${t.width} BETWEEN 1 AND 4096 AND ${t.height} BETWEEN 1 AND 4096`),
    check('business_assets_sha256_check', sql`${t.sha256} ~ '^[0-9a-f]{64}$'`),
    check('business_assets_ready_stamp', sql`(${t.status} = 'ready') = (${t.readyAt} IS NOT NULL) OR ${t.status} = 'removed'`),
  ],
);
