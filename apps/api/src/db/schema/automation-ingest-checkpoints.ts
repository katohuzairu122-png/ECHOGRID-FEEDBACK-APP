import { pgTable, uuid, text, timestamp, integer, bigint, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { businesses } from './businesses';

/**
 * CCP-FINAL-01 durable ingest checkpoint (migration 0130, NOT applied anywhere). One row per business. The cursor is the (created_at, id) of the last purchase
 * event whose automation events were fully recorded, so a backlog of any size drains over successive batches and nothing is skipped. `lease_*` gives one worker
 * exclusive processing of a business at a time (an expired lease can be taken over), and the failure columns carry retry backoff and monitoring evidence.
 * Holds no customer data: only a cursor, counters and a bounded error summary.
 */
export const automationIngestCheckpoints = pgTable(
  'automation_ingest_checkpoints',
  {
    businessId: uuid('business_id').primaryKey().references(() => businesses.id, { onDelete: 'restrict' }),
    cursorCreatedAt: timestamp('cursor_created_at', { withTimezone: true }),
    cursorEventId: uuid('cursor_event_id'),
    leaseOwner: text('lease_owner'),
    leaseUntil: timestamp('lease_until', { withTimezone: true }),
    processedTotal: bigint('processed_total', { mode: 'number' }).notNull().default(0),
    consecutiveFailures: integer('consecutive_failures').notNull().default(0),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }),
    lastError: text('last_error'),
    lastSuccessAt: timestamp('last_success_at', { withTimezone: true }),
    lastBatchAt: timestamp('last_batch_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('automation_ingest_checkpoints_cursor_pair_check', sql`(${t.cursorCreatedAt} IS NULL) = (${t.cursorEventId} IS NULL)`),
    check('automation_ingest_checkpoints_counters_check', sql`${t.processedTotal} >= 0 AND ${t.consecutiveFailures} >= 0`),
    check('automation_ingest_checkpoints_error_len_check', sql`${t.lastError} IS NULL OR char_length(${t.lastError}) <= 300`),
  ],
);
