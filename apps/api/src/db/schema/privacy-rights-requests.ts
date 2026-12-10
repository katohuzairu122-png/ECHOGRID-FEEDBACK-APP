import { pgTable, uuid, text, timestamp, index, uniqueIndex, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { customers } from './customers';

/**
 * LEGAL-CENTER-01H: customer-initiated privacy-rights requests that need MANUAL handling (access, correction, portability, objection,
 * restriction). Intake only: nothing here performs or implies completion; a request is `completed` only when the platform records it.
 * Erasure keeps its own, existing lifecycle (`customer_deletion_requests`, `privacy_requests`) and consent withdrawal is done through the
 * consent controls, so neither is modelled here. One open request per customer and kind prevents duplicates. Rows are evidence: the
 * application never deletes them (a customer can only cancel one that has not been picked up).
 */
export const PRIVACY_RIGHTS_KINDS = ['access', 'correction', 'portability', 'objection', 'restriction'] as const;
export type PrivacyRightsKind = (typeof PRIVACY_RIGHTS_KINDS)[number];
export const PRIVACY_RIGHTS_STATES = ['received', 'in_progress', 'completed', 'declined', 'cancelled'] as const;
export type PrivacyRightsState = (typeof PRIVACY_RIGHTS_STATES)[number];

const kinds = sql.raw(PRIVACY_RIGHTS_KINDS.map((k) => `'${k}'`).join(','));
const states = sql.raw(PRIVACY_RIGHTS_STATES.map((k) => `'${k}'`).join(','));

export const privacyRightsRequests = pgTable('privacy_rights_requests', {
  id: uuid('id').primaryKey().defaultRandom(),
  requestRef: text('request_ref').notNull(),
  customerId: uuid('customer_id').notNull().references(() => customers.id, { onDelete: 'restrict' }),
  kind: text('kind').$type<PrivacyRightsKind>().notNull(),
  state: text('state').$type<PrivacyRightsState>().notNull().default('received'),
  details: text('details'),
  locale: text('locale').notNull().default('en'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  closedAt: timestamp('closed_at', { withTimezone: true }),
}, (t) => [
  uniqueIndex('privacy_rights_requests_ref_uq').on(t.requestRef),
  uniqueIndex('privacy_rights_requests_one_open_uq').on(t.customerId, t.kind).where(sql`${t.state} IN ('received','in_progress')`),
  index('privacy_rights_requests_customer_idx').on(t.customerId, t.createdAt),
  check('privacy_rights_requests_kind_valid', sql`${t.kind} IN (${kinds})`),
  check('privacy_rights_requests_state_valid', sql`${t.state} IN (${states})`),
  check('privacy_rights_requests_ref_valid', sql`${t.requestRef} ~ '^PRV-[A-Z0-9]{12}$'`),
  check('privacy_rights_requests_details_len', sql`${t.details} IS NULL OR char_length(${t.details}) <= 2000`),
  check('privacy_rights_requests_closed_shape', sql`(${t.state} IN ('received','in_progress')) = (${t.closedAt} IS NULL)`),
]);
