import { pgTable, uuid, text, integer, jsonb, timestamp, index, primaryKey, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { businesses } from './businesses';
import { platformSegments } from './platform-segments';

/**
 * NGMP-03: platform announcements to businesses (operational notices, plain text). Separate from MEDIA-01 posts and from every business-owned
 * communication. Publishing pins the audience rules (`rules_snapshot`) and writes one recipient row per matching business in the same transaction, so a
 * later segment edit never changes who was told. Recipient rows are unique per (announcement, business), which makes publishing idempotent.
 */
export const platformAnnouncements = pgTable(
  'platform_announcements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    status: text('status').notNull().default('draft'),
    version: integer('version').notNull().default(1),
    segmentId: uuid('segment_id').references(() => platformSegments.id, { onDelete: 'restrict' }),
    segmentVersion: integer('segment_version'),
    rulesSnapshot: jsonb('rules_snapshot'),
    createdBy: uuid('created_by').notNull(),
    publishedBy: uuid('published_by'),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    withdrawnBy: uuid('withdrawn_by'),
    withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('platform_announcements_status_check', sql`${t.status} IN ('draft','published','withdrawn')`),
    check('platform_announcements_published_check', sql`(${t.status} = 'draft') OR (${t.publishedAt} IS NOT NULL AND ${t.publishedBy} IS NOT NULL)`),
    check('platform_announcements_withdrawn_check', sql`(${t.status} = 'withdrawn') = (${t.withdrawnAt} IS NOT NULL)`),
    check('platform_announcements_segment_pin_check', sql`(${t.segmentId} IS NULL AND ${t.segmentVersion} IS NULL AND ${t.rulesSnapshot} IS NULL) OR ${t.segmentId} IS NOT NULL`),
    index('platform_announcements_status_idx').on(t.status, t.updatedAt),
  ],
);

export const platformAnnouncementRecipients = pgTable(
  'platform_announcement_recipients',
  {
    announcementId: uuid('announcement_id').notNull().references(() => platformAnnouncements.id, { onDelete: 'cascade' }),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'cascade' }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }).notNull().defaultNow(),
    readAt: timestamp('read_at', { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.announcementId, t.businessId] }),
    index('platform_announcement_recipients_business_idx').on(t.businessId, t.deliveredAt),
  ],
);
