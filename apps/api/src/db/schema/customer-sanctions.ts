import { pgTable, uuid, text, timestamp, index, check, bigint, uniqueIndex } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { customers } from './customers';
import { users } from './users';

/**
 * Append-only history of platform moderation actions against a customer
 * (warning, suspension, ban, lift). Never updated or deleted: the current
 * state lives on `customers.status`, this table is the evidence of how it got
 * there and is what lets a suspension be required to follow a warning.
 *
 * PCC-18 (migration 0175): tamper-evident. A database trigger refuses UPDATE, DELETE and TRUNCATE (the only exception is PostgreSQL's own
 * ON DELETE SET NULL on actor_user_id), and fills `chain_seq`, `prev_hash` and `entry_hash` on insert so that every customer's history is a
 * SHA-256 hash chain. The values below are database-owned: application code never supplies them (the defaults exist only so inserts type-check;
 * the trigger overwrites them). actor_user_id is deliberately outside the hash because the user foreign key may null it.
 */
export const customerSanctions = pgTable(
  'customer_sanctions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'restrict' }),
    action: text('action').notNull(), // warning | limit | suspend | ban | lift
    reason: text('reason').notNull(),
    // End of a limit or suspension; NULL for warning, ban and lift.
    suspendedUntil: timestamp('suspended_until', { withTimezone: true }),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    // Database-owned (trigger): position in the customer's chain, hash of the previous entry (NULL for the first) and this entry's hash.
    chainSeq: bigint('chain_seq', { mode: 'number' }).notNull().default(0),
    prevHash: text('prev_hash'),
    entryHash: text('entry_hash').notNull().default(''),
  },
  (table) => [
    index('customer_sanctions_customer_idx').on(table.customerId, table.createdAt),
    uniqueIndex('customer_sanctions_chain_uq').on(table.customerId, table.chainSeq),
    check(
      'customer_sanctions_action_check',
      sql`${table.action} IN ('warning', 'limit', 'suspend', 'ban', 'lift')`,
    ),
    check('customer_sanctions_reason_check', sql`length(btrim(${table.reason})) > 0`),
  ],
);
