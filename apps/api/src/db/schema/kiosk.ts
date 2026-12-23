import { pgTable, uuid, text, timestamp, uniqueIndex, index, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { businesses } from './businesses';
import { branches } from './branches';
import { customers } from './customers';

/**
 * CONT-16 kiosk persistence (migration 0128, NOT applied anywhere). Option A of the Owner's CCP-D10 ruling.
 * - `kiosk_terminals`: a registered device bound to ONE business and ONE branch. Only a KEYED HASH of its credential is stored (the credential is shown once at
 *   registration and never again); a terminal is revoked, never deleted. It is not a user, a cashier or a customer.
 * - `kiosk_checkins`: append-only record of every check-in a terminal submitted (a VISIT record only: no points, no purchase). `(terminal_id, nonce)` is unique,
 *   which is the replay protection; the same customer cannot be recorded twice at a business inside the duplicate window (enforced by the service).
 */
export const kioskTerminals = pgTable(
  'kiosk_terminals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
    branchId: uuid('branch_id').notNull().references(() => branches.id, { onDelete: 'restrict' }),
    label: text('label').notNull(),
    credentialHash: text('credential_hash').notNull(),
    status: text('status').notNull().default('active'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokedBy: uuid('revoked_by'),
  },
  (t) => [
    index('kiosk_terminals_business_status_idx').on(t.businessId, t.status),
    check('kiosk_terminals_status_check', sql`${t.status} IN ('active', 'revoked')`),
    check('kiosk_terminals_label_check', sql`char_length(${t.label}) BETWEEN 1 AND 60`),
    check('kiosk_terminals_hash_check', sql`${t.credentialHash} ~ '^[0-9a-f]{64}$'`),
    check('kiosk_terminals_revoked_check', sql`(${t.status} = 'revoked') = (${t.revokedAt} IS NOT NULL)`),
  ],
);

export const kioskCheckins = pgTable(
  'kiosk_checkins',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    terminalId: uuid('terminal_id').notNull().references(() => kioskTerminals.id, { onDelete: 'restrict' }),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
    branchId: uuid('branch_id').notNull().references(() => branches.id, { onDelete: 'restrict' }),
    customerId: uuid('customer_id').notNull().references(() => customers.id, { onDelete: 'restrict' }),
    nonce: text('nonce').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('kiosk_checkins_terminal_nonce_uq').on(t.terminalId, t.nonce),
    index('kiosk_checkins_customer_idx').on(t.businessId, t.customerId, t.createdAt),
    // NGMP-09: the staff "Recent kiosk check-ins" read is bounded by (business, time window); without this it scans the whole append-only table.
    index('kiosk_checkins_business_created_idx').on(t.businessId, t.createdAt),
    check('kiosk_checkins_nonce_check', sql`${t.nonce} ~ '^[A-Za-z0-9_-]{16,64}$'`),
  ],
);
