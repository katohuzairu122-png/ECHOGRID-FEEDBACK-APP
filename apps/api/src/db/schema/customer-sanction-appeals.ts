import { pgTable, uuid, text, timestamp, uniqueIndex, index, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { customers } from './customers';
import { customerSanctions } from './customer-sanctions';
import { users } from './users';

export const CUSTOMER_SANCTION_APPEAL_STATUSES = ['submitted', 'upheld', 'overturned'] as const;
export type CustomerSanctionAppealStatus = (typeof CUSTOMER_SANCTION_APPEAL_STATUSES)[number];

/**
 * MASTER-02c: a customer's appeal against one platform sanction on their own account. One appeal per sanction. The appeal is evidence and a
 * decision record: the sanction history itself stays append-only. An overturn is applied through a normal 'lift' entry in `customer_sanctions`
 * (its id is kept in `lift_id`), so the tamper-evident hash chain covers it.
 */
export const customerSanctionAppeals = pgTable(
  'customer_sanction_appeals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    customerId: uuid('customer_id').notNull().references(() => customers.id, { onDelete: 'restrict' }),
    sanctionId: uuid('sanction_id').notNull().references(() => customerSanctions.id, { onDelete: 'restrict' }),
    statement: text('statement').notNull(),
    status: text('status').$type<CustomerSanctionAppealStatus>().notNull().default('submitted'),
    submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    reviewReason: text('review_reason'),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    liftId: uuid('lift_id').references(() => customerSanctions.id, { onDelete: 'restrict' }),
  },
  (t) => [
    uniqueIndex('customer_sanction_appeals_sanction_uq').on(t.sanctionId),
    index('customer_sanction_appeals_customer_idx').on(t.customerId, t.submittedAt),
    index('customer_sanction_appeals_queue_idx').on(t.status, t.submittedAt, t.id),
    check('customer_sanction_appeals_status_check', sql`${t.status} IN ('submitted','upheld','overturned')`),
    check('customer_sanction_appeals_statement_check', sql`char_length(btrim(${t.statement})) BETWEEN 10 AND 1000`),
    check('customer_sanction_appeals_review_shape_check', sql`(${t.status} = 'submitted') = (${t.reviewedAt} IS NULL)`),
    check('customer_sanction_appeals_review_reason_check', sql`${t.reviewReason} IS NULL OR char_length(btrim(${t.reviewReason})) BETWEEN 1 AND 500`),
    check('customer_sanction_appeals_lift_check', sql`${t.liftId} IS NULL OR ${t.status} = 'overturned'`),
  ],
);
