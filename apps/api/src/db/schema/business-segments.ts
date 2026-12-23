import { pgTable, uuid, text, integer, jsonb, timestamp, index, uniqueIndex, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { businesses } from './businesses';

/**
 * NGMP-04: business-owned saved segments (rules over the business's own members). Tenant-owned: every row carries `business_id` and every query filters by it.
 * Distinct from `platform_segments` (platform scope) and from RFM configuration. Edits bump `version`; a campaign stores only the segment id.
 */
export const businessSegments = pgTable(
  'business_segments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    status: text('status').notNull().default('active'),
    version: integer('version').notNull().default(1),
    rules: jsonb('rules').notNull(),
    createdBy: uuid('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('business_segments_status_check', sql`${t.status} IN ('active','archived')`),
    uniqueIndex('business_segments_active_name_uq').on(t.businessId, sql`lower(${t.name})`).where(sql`${t.status} = 'active'`),
    index('business_segments_business_idx').on(t.businessId, t.status),
  ],
);
