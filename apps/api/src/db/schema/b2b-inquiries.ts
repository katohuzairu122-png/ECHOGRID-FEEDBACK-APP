import { sql } from 'drizzle-orm';
import { check, index, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { b2bCommercialListings, b2bCommercialProfiles } from './b2b-commercial-catalogue';
import { businesses } from './businesses';
import { users } from './users';

export const b2bInquiryPreferences = pgTable('b2b_inquiry_preferences', {
  businessId: uuid('business_id').primaryKey().references(() => b2bCommercialProfiles.businessId, { onDelete: 'restrict' }),
  // Absence is a refusal. This row is inserted for opt-in and removed on withdrawal;
  // the immutable audit log keeps both consent decisions.
  updatedBy: uuid('updated_by').notNull().references(() => users.id, { onDelete: 'restrict' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const b2bInquiries = pgTable('b2b_inquiries', {
  id: uuid('id').primaryKey().defaultRandom(),
  requesterBusinessId: uuid('requester_business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
  recipientBusinessId: uuid('recipient_business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
  listingId: uuid('listing_id').references(() => b2bCommercialListings.id, { onDelete: 'restrict' }),
  openedBy: uuid('opened_by').notNull().references(() => users.id, { onDelete: 'restrict' }),
  idempotencyKey: text('idempotency_key').notNull(),
  status: text('status').$type<'open' | 'closed'>().notNull().default('open'),
  closedBy: uuid('closed_by').references(() => users.id, { onDelete: 'restrict' }),
  closedAt: timestamp('closed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('b2b_inquiries_request_retry_uq').on(t.requesterBusinessId, t.idempotencyKey),
  uniqueIndex('b2b_inquiries_one_open_pair_uq')
    .on(sql`LEAST(${t.requesterBusinessId}, ${t.recipientBusinessId})`, sql`GREATEST(${t.requesterBusinessId}, ${t.recipientBusinessId})`)
    .where(sql`${t.status} = 'open'`),
  index('b2b_inquiries_requester_created_idx').on(t.requesterBusinessId, t.createdAt),
  index('b2b_inquiries_recipient_created_idx').on(t.recipientBusinessId, t.createdAt),
  check('b2b_inquiries_distinct_check', sql`${t.requesterBusinessId} <> ${t.recipientBusinessId}`),
  check('b2b_inquiries_status_check', sql`${t.status} IN ('open', 'closed')`),
  check('b2b_inquiries_close_check', sql`(${t.status} = 'closed' AND ${t.closedAt} IS NOT NULL AND ${t.closedBy} IS NOT NULL) OR (${t.status} = 'open' AND ${t.closedAt} IS NULL AND ${t.closedBy} IS NULL)`),
  check('b2b_inquiries_retry_key_check', sql`${t.idempotencyKey} ~ '^[A-Za-z0-9._:-]{8,128}$'`),
]);

export const b2bCommercialBlocks = pgTable('b2b_commercial_blocks', {
  blockerBusinessId: uuid('blocker_business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
  blockedBusinessId: uuid('blocked_business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.blockerBusinessId, t.blockedBusinessId] }),
  index('b2b_commercial_blocks_reverse_idx').on(t.blockedBusinessId, t.blockerBusinessId),
  check('b2b_commercial_blocks_distinct_check', sql`${t.blockerBusinessId} <> ${t.blockedBusinessId}`),
]);
