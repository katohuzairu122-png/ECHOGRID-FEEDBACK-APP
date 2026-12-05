import { pgTable, uuid, text, boolean, timestamp, index, uniqueIndex, primaryKey, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { customers } from './customers';

/** COM-LIVE-24 social notification kinds. In-app only: this table is an inbox, not a delivery log, and nothing here sends email, SMS or push. */
export const COMMUNITY_NOTIFICATION_KINDS = ['new_follower', 'post_like', 'post_comment', 'comment_reply', 'review_response', 'moderation_outcome'] as const;
export type CommunityNotificationKind = (typeof COMMUNITY_NOTIFICATION_KINDS)[number];

/**
 * Customer in-app social notifications. `dedupe_key` is unique per recipient, so a like/unlike/like or follow/unfollow/follow can never notify twice.
 * The actor is nulled (not the notification) when the actor's account is deleted. Content is never copied here: only public handles.
 */
export const communityNotifications = pgTable(
  'community_notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    recipientId: uuid('recipient_id').notNull().references(() => customers.id, { onDelete: 'cascade' }),
    actorId: uuid('actor_id').references(() => customers.id, { onDelete: 'set null' }),
    kind: text('kind').notNull(),
    subjectKind: text('subject_kind'),
    subjectHandle: text('subject_handle'),
    outcome: text('outcome'),
    dedupeKey: text('dedupe_key').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    readAt: timestamp('read_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('community_notifications_recipient_dedupe_key').on(t.recipientId, t.dedupeKey),
    index('community_notifications_recipient_created_idx').on(t.recipientId, t.createdAt, t.id),
    check('community_notifications_kind_check', sql`${t.kind} in ('new_follower','post_like','post_comment','comment_reply','review_response','moderation_outcome')`),
    check('community_notifications_subject_kind_check', sql`${t.subjectKind} is null or ${t.subjectKind} in ('post','comment','review','media')`),
    check('community_notifications_no_self_check', sql`${t.actorId} is null or ${t.actorId} <> ${t.recipientId}`),
    check('community_notifications_outcome_check', sql`(${t.kind} = 'moderation_outcome' and ${t.outcome} in ('approved','rejected','removed') and ${t.actorId} is null) or (${t.kind} <> 'moderation_outcome' and ${t.outcome} is null)`),
  ],
);

/** Per-kind opt-out (default on). Moderation outcomes about the customer's own content cannot be switched off. */
export const communityNotificationPreferences = pgTable(
  'community_notification_preferences',
  {
    customerId: uuid('customer_id').notNull().references(() => customers.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    enabled: boolean('enabled').notNull().default(true),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.customerId, t.kind] }),
    check('community_notification_preferences_kind_check', sql`${t.kind} in ('new_follower','post_like','post_comment','comment_reply','review_response')`),
  ],
);
