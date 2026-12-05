import { pgTable, uuid, timestamp, index, primaryKey, uniqueIndex } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { customers } from './customers';
import { communityCustomerPosts } from './community-customer-posts';

/**
 * COM-LIVE-07/20: an in-app reshare of an ORIGINAL customer post (never of another reshare, enforced by referencing the post table only).
 * A reshare adds no text, so there is nothing new to moderate; it is shown only while the original is visible to the viewer and the sharer is
 * a visible author, so it can never expose hidden, blocked or removed content. One per customer and post. There is no recipient column:
 * a reshare is public to the Community and can never be a private share. Deleted with the sharer or the original post.
 */
export const communityCustomerReshares = pgTable(
  'community_customer_reshares',
  {
    id: uuid('id').notNull().default(sql`gen_random_uuid()`),
    sharerCustomerId: uuid('sharer_customer_id').notNull().references(() => customers.id, { onDelete: 'cascade' }),
    postId: uuid('post_id').notNull().references(() => communityCustomerPosts.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.sharerCustomerId, t.postId] }),
    uniqueIndex('community_customer_reshares_id_uq').on(t.id),
    index('community_customer_reshares_feed_idx').on(t.createdAt, t.id),
    index('community_customer_reshares_post_idx').on(t.postId),
  ],
);
