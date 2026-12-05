import { pgTable, uuid, text, timestamp, index, uniqueIndex, unique, check, foreignKey } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { customers } from './customers';
import { communityCustomerPosts } from './community-customer-posts';

export const COMMENT_STATES = ['published', 'withdrawn', 'removed'] as const;
export const COMMENT_MAX_BODY = 500;

/**
 * COM-LIVE-06 (AMD-COM-05): public comments and one-level replies attached to a customer post. There is no private thread: every row
 * belongs to exactly one post, and a reply must belong to the SAME post as its parent (composite foreign key) and its parent must itself
 * be a top-level comment (trigger in the migration). Published immediately and post-moderated (report, takedown). Deleted with the post
 * or the author's account.
 */
export const communityCustomerPostComments = pgTable(
  'community_customer_post_comments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    handle: text('handle').notNull(),
    postId: uuid('post_id').notNull().references(() => communityCustomerPosts.id, { onDelete: 'cascade' }),
    parentCommentId: uuid('parent_comment_id'),
    authorCustomerId: uuid('author_customer_id').notNull().references(() => customers.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    state: text('state').notNull().default('published'),
    editedAt: timestamp('edited_at', { withTimezone: true }),
    stateChangedAt: timestamp('state_changed_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('community_post_comments_handle_uq').on(t.handle),
    // A real constraint (not an index) so the composite parent foreign key below can reference it in the same CREATE TABLE.
    unique('community_post_comments_id_post_uq').on(t.id, t.postId),
    foreignKey({ columns: [t.parentCommentId, t.postId], foreignColumns: [t.id, t.postId], name: 'community_post_comments_parent_same_post_fk' }).onDelete('cascade'),
    index('community_post_comments_post_idx').on(t.postId, t.parentCommentId, t.createdAt, t.id),
    index('community_post_comments_author_idx').on(t.authorCustomerId),
    check('community_post_comments_handle_format', sql`${t.handle} ~ '^[A-Za-z0-9_-]{22}$'`),
    check('community_post_comments_state_valid', sql`${t.state} IN ('published','withdrawn','removed')`),
    check('community_post_comments_body_length', sql`char_length(btrim(${t.body})) BETWEEN 1 AND ${sql.raw(String(COMMENT_MAX_BODY))}`),
    check('community_post_comments_body_plain_text', sql`${t.body} !~ '[<>]' AND ${t.body} !~ '[\\x00-\\x08\\x0B\\x0C\\x0E-\\x1F\\x7F]'`),
  ],
);
