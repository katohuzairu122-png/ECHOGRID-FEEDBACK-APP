import { pgTable, uuid, text, integer, jsonb, timestamp, uniqueIndex, index, check, foreignKey } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { businesses } from './businesses';
import { loyaltyPrograms } from './loyalty-programs';

/**
 * CCP-04 persistence (migration 0123, NOT applied anywhere). Visual design versions for a programme's loyalty card. The body is validated by
 * the pure card-design module (allowlisted visual keys, contrast, asset ids) BEFORE it is stored; the database holds NO rule, balance or
 * money field. Each version is append-only content: a draft may be edited, a published or archived version never changes (trigger), so a
 * customer's card history stays reproducible. At most one published version per programme. Tenant tie: the programme must belong to the
 * same business (composite foreign key), so a design can never be attached to another business's programme.
 */
export const CARD_DESIGN_STATUSES = ['draft', 'published', 'archived'] as const;

export const loyaltyCardDesigns = pgTable(
  'loyalty_card_designs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
    programId: uuid('program_id').notNull(),
    version: integer('version').notNull(),
    status: text('status').notNull().default('draft'),
    design: jsonb('design').notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
  },
  (t) => [
    foreignKey({ columns: [t.programId, t.businessId], foreignColumns: [loyaltyPrograms.id, loyaltyPrograms.businessId], name: 'loyalty_card_designs_programme_business_fk' }).onDelete('restrict'),
    uniqueIndex('loyalty_card_designs_programme_version_uq').on(t.programId, t.version),
    uniqueIndex('loyalty_card_designs_one_published_uq').on(t.programId).where(sql`${t.status} = 'published'`),
    index('loyalty_card_designs_business_idx').on(t.businessId),
    check('loyalty_card_designs_status_check', sql`${t.status} IN ('draft', 'published', 'archived')`),
    check('loyalty_card_designs_version_check', sql`${t.version} >= 1`),
    check('loyalty_card_designs_published_stamp', sql`(${t.status} = 'published') = (${t.publishedAt} IS NOT NULL) OR ${t.status} = 'archived'`),
  ],
);
