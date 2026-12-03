import { pgTable, uuid, text, integer, jsonb, timestamp, uniqueIndex, index, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { businesses } from './businesses';

/**
 * CCP-07/CONT-04 RFM configuration store (migration 0125, NOT applied anywhere). A business's explicit, versioned segmentation rules. A version's
 * content is immutable (trigger); only its status moves draft -> active -> archived, one active version per business (partial unique index). Rows are
 * never deleted or truncated. No built-in thresholds exist anywhere: a business with no active configuration has no segmentation.
 */
export const BUSINESS_RFM_CONFIG_STATUSES = ['draft', 'active', 'archived'] as const;

export const businessRfmConfigs = pgTable(
  'business_rfm_configs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
    version: integer('version').notNull(),
    config: jsonb('config').$type<Record<string, unknown>>().notNull(),
    configHash: text('config_hash').notNull(),
    status: text('status').notNull().default('draft'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    activatedAt: timestamp('activated_at', { withTimezone: true }),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('business_rfm_configs_business_version_uq').on(t.businessId, t.version),
    uniqueIndex('business_rfm_configs_one_active_uq').on(t.businessId).where(sql`${t.status} = 'active'`),
    index('business_rfm_configs_business_idx').on(t.businessId),
    check('business_rfm_configs_status_check', sql`${t.status} IN ('draft', 'active', 'archived')`),
    check('business_rfm_configs_version_check', sql`${t.version} >= 1`),
    check('business_rfm_configs_hash_check', sql`${t.configHash} ~ '^[0-9a-f]{64}$'`),
    check('business_rfm_configs_stamps', sql`(${t.status} <> 'draft') = (${t.activatedAt} IS NOT NULL OR ${t.archivedAt} IS NOT NULL)`),
  ],
);
