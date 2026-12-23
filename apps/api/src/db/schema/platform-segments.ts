import { pgTable, uuid, text, integer, jsonb, timestamp, index, primaryKey, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

/**
 * NGMP-02: platform-owned segments over businesses or customers. Deliberately separate from business-owned (RFM) segmentation: no business id, no tenant
 * data, rules only (the platform never stores a member list). Edits append a version; `rules` always mirrors the latest version.
 */
export const platformSegments = pgTable(
  'platform_segments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    audience: text('audience').notNull(),
    name: text('name').notNull(),
    status: text('status').notNull().default('active'),
    version: integer('version').notNull().default(1),
    rules: jsonb('rules').notNull(),
    createdBy: uuid('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('platform_segments_audience_check', sql`${t.audience} IN ('business','customer')`),
    check('platform_segments_status_check', sql`${t.status} IN ('active','archived')`),
    index('platform_segments_audience_status_idx').on(t.audience, t.status),
  ],
);

export const platformSegmentVersions = pgTable(
  'platform_segment_versions',
  {
    segmentId: uuid('segment_id').notNull().references(() => platformSegments.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    name: text('name').notNull(),
    rules: jsonb('rules').notNull(),
    changedBy: uuid('changed_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.segmentId, t.version] })],
);
