import { pgTable, uuid, text, integer, timestamp, uniqueIndex, index, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { customers } from './customers';
import { users } from './users';
import { communityCustomerPosts } from './community-customer-posts';
import { NETWORK_REASON_CODES } from './network-posts';

export const CUSTOMER_MEDIA_STATES = ['pending', 'approved', 'rejected', 'removed'] as const;
const list = (xs: readonly string[]) => sql.raw(xs.map((x) => `'${x}'`).join(','));

/**
 * COM-LIVE-09 (AMD-COM-07): the metadata of ONE customer-owned image attached to a customer post. The BYTES live in object storage under a customer-scoped
 * key (never the business asset namespace); this row records what was stored after the existing image validator and metadata stripper accepted it. Owned by
 * the customer (deleted with the account; the service also deletes the bytes). Pre-moderated like the post: pending until a platform moderator approves, and
 * only approved media is shown to others. At most one live (pending or approved) image per post. No byte content, no public URL, no EXIF and no location is
 * stored. Content columns never change after insert (trigger, migration 0147): replacing an image removes the old row and creates a new one.
 */
export const communityCustomerMedia = pgTable(
  'community_customer_media',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    handle: text('handle').notNull(),
    ownerCustomerId: uuid('owner_customer_id').notNull().references(() => customers.id, { onDelete: 'cascade' }),
    postId: uuid('post_id').notNull().references(() => communityCustomerPosts.id, { onDelete: 'cascade' }),
    storageKey: text('storage_key').notNull(),
    contentType: text('content_type').notNull(),
    byteSize: integer('byte_size').notNull(),
    sha256: text('sha256').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    state: text('state').notNull().default('pending'),
    reasonCode: text('reason_code'),
    decidedBy: uuid('decided_by').references(() => users.id, { onDelete: 'set null' }),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('community_customer_media_handle_uq').on(t.handle),
    uniqueIndex('community_customer_media_storage_uq').on(t.storageKey),
    uniqueIndex('community_customer_media_live_post_uq').on(t.postId).where(sql`${t.state} IN ('pending','approved')`),
    index('community_customer_media_owner_idx').on(t.ownerCustomerId),
    index('community_customer_media_queue_idx').on(t.state, t.createdAt),
    check('community_customer_media_handle_format', sql`${t.handle} ~ '^[A-Za-z0-9_-]{22}$'`),
    check('community_customer_media_state_valid', sql`${t.state} IN (${list(CUSTOMER_MEDIA_STATES)})`),
    check('community_customer_media_type_valid', sql`${t.contentType} IN ('image/png','image/jpeg','image/webp')`),
    check('community_customer_media_size_valid', sql`${t.byteSize} > 0 AND ${t.width} > 0 AND ${t.height} > 0`),
    check('community_customer_media_sha256_format', sql`${t.sha256} ~ '^[0-9a-f]{64}$'`),
    check('community_customer_media_reason_valid', sql`${t.reasonCode} IS NULL OR ${t.reasonCode} IN (${list(NETWORK_REASON_CODES)})`),
  ],
);
