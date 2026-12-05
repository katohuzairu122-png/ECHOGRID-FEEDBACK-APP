import { pgTable, uuid, timestamp, index, primaryKey } from 'drizzle-orm/pg-core';
import { customers } from './customers';
import { communityCustomerPosts } from './community-customer-posts';

/**
 * COM-LIVE-05/19: authoritative social reaction on a customer post. The primary key (customer, post) makes a second active like by the
 * same customer impossible, even under concurrent requests. Distinct from network_engagement_events (business link engagement), which is
 * never used for likes. The count is always derived from these rows. Deleted with either the customer or the post.
 */
export const communityCustomerPostLikes = pgTable(
  'community_customer_post_likes',
  {
    customerId: uuid('customer_id').notNull().references(() => customers.id, { onDelete: 'cascade' }),
    postId: uuid('post_id').notNull().references(() => communityCustomerPosts.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.customerId, t.postId] }),
    index('community_customer_post_likes_post_idx').on(t.postId),
  ],
);
