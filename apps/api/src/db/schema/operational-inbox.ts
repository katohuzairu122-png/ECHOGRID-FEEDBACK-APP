import { pgTable, uuid, text, timestamp, boolean, primaryKey, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { users } from './users';

/** Recipient-owned state only. Source facts remain in the authoritative domain tables.
 * No customer names, contact details, verification evidence or delivery payloads are copied. */
export const operationalInboxReads = pgTable('operational_inbox_reads', {
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  scopeKey: text('scope_key').notNull(),
  kind: text('kind').notNull(),
  sourceId: uuid('source_id').notNull(),
  readAt: timestamp('read_at', { withTimezone: true }),
}, (t) => [
  primaryKey({ columns: [t.userId, t.scopeKey, t.kind, t.sourceId] }),
  check('operational_inbox_reads_scope_check', sql`(${t.scopeKey} = 'platform' AND ${t.kind} IN ('business_registered','verification_submitted','report_submitted','incident_reported','appeal_submitted')) OR (${t.scopeKey} ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' AND ${t.kind} = 'member_joined')`),
]);

export const operationalInboxPreferences = pgTable('operational_inbox_preferences', {
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  scopeKey: text('scope_key').notNull(),
  kind: text('kind').notNull(),
  enabled: boolean('enabled').notNull().default(true),
}, (t) => [
  primaryKey({ columns: [t.userId, t.scopeKey, t.kind] }),
  check('operational_inbox_preferences_scope_check', sql`(${t.scopeKey} = 'platform' AND ${t.kind} IN ('business_registered','verification_submitted','report_submitted','incident_reported','appeal_submitted')) OR (${t.scopeKey} ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' AND ${t.kind} = 'member_joined')`),
]);
