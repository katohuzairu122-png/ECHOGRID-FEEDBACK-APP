import { pgTable, uuid, jsonb, integer, timestamp, primaryKey, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { users } from './users';
import { businesses } from './businesses';
import { customers } from './customers';

/**
 * UGS-02: guidance progress (paused setup guide, tutorial progress, suggestion preference) so it follows the account across devices.
 * Owner-only UI state: it holds tutorial ids, step numbers and flags, never personal data, and it is never evidence that an operational
 * requirement is met (activation is always read from the authoritative programme records). Staff progress is per user and business, so a
 * person who works for two businesses keeps separate progress; customer progress is per customer. `revision` increases on every write so a
 * stale device cannot silently overwrite newer progress.
 */
export const staffGuidanceProgress = pgTable('staff_guidance_progress', {
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'cascade' }),
  state: jsonb('state').notNull(),
  revision: integer('revision').notNull().default(1),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.userId, t.businessId] }),
  check('staff_guidance_progress_state_size', sql`octet_length(${t.state}::text) <= 16384`),
  check('staff_guidance_progress_revision_positive', sql`${t.revision} > 0`),
]);

export const customerGuidanceProgress = pgTable('customer_guidance_progress', {
  customerId: uuid('customer_id').primaryKey().references(() => customers.id, { onDelete: 'cascade' }),
  state: jsonb('state').notNull(),
  revision: integer('revision').notNull().default(1),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  check('customer_guidance_progress_state_size', sql`octet_length(${t.state}::text) <= 16384`),
  check('customer_guidance_progress_revision_positive', sql`${t.revision} > 0`),
]);
