import { pgTable, uuid, text, timestamp, index, unique, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { businesses } from './businesses';
import { loyaltyAccounts } from './loyalty-accounts';
import { loyaltyPurchaseEvents } from './loyalty-purchase-events';
import { users } from './users';

/** Restricted case evidence. Not a customer sanction or general-purpose audit message. */
export const loyaltyAccountReports = pgTable('loyalty_account_reports', {
  id: uuid('id').primaryKey().defaultRandom(),
  businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
  accountId: uuid('account_id').notNull().references(() => loyaltyAccounts.id, { onDelete: 'restrict' }),
  reporterUserId: uuid('reporter_user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  requestId: uuid('request_id').notNull(),
  reasonCode: text('reason_code').notNull(),
  reason: text('reason').notNull(),
  purchaseEventId: uuid('purchase_event_id').references(() => loyaltyPurchaseEvents.id, { onDelete: 'restrict' }),
  status: text('status').notNull().default('open'),
  reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'restrict' }),
  reviewReason: text('review_reason'),
  reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [
  unique('loyalty_account_reports_business_id_request_id_key').on(t.businessId, t.requestId),
  index('loyalty_account_reports_account_idx').on(t.businessId, t.accountId, t.createdAt.desc(), t.id),
  index('loyalty_account_reports_queue_idx').on(t.status, t.createdAt, t.id),
  check('loyalty_account_reports_reason_code_check', sql`${t.reasonCode} IN ('fraud_or_scam','hate_or_harassment','threats','impersonation','personal_data','spam_or_duplicate')`),
  check('loyalty_account_reports_reason_check', sql`char_length(btrim(${t.reason})) BETWEEN 1 AND 300`),
  check('loyalty_account_reports_status_check', sql`${t.status} IN ('open','dismissed','reviewed')`),
  check('loyalty_account_reports_review_reason_check', sql`${t.reviewReason} IS NULL OR char_length(btrim(${t.reviewReason})) BETWEEN 1 AND 300`),
  check('loyalty_account_reports_check', sql`(${t.status}='open' AND ${t.reviewedBy} IS NULL AND ${t.reviewReason} IS NULL AND ${t.reviewedAt} IS NULL) OR (${t.status}<>'open' AND ${t.reviewedBy} IS NOT NULL AND ${t.reviewReason} IS NOT NULL AND ${t.reviewedAt} IS NOT NULL AND ${t.reviewedBy}<>${t.reporterUserId})`),
]);
