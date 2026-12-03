import { pgTable, uuid, text, timestamp, uniqueIndex, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { businesses } from './businesses';

/**
 * CONT-17 integration connections (migration 0129, NOT applied anywhere). One row per (business, provider) holding the connection STATE and a credential REFERENCE NAME
 * only: never a secret, token or key (the pure registry also refuses secret-shaped references). Rows are never deleted: disconnecting returns the state to
 * 'not_connected'. Transitions are decided by the pure registry (`integrations-centre/integration-registry.ts`); this table only persists the result.
 */
export const integrationConnections = pgTable(
  'integration_connections',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'restrict' }),
    providerId: text('provider_id').notNull(),
    state: text('state').notNull().default('not_connected'),
    credentialRef: text('credential_ref'),
    updatedBy: uuid('updated_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('integration_connections_business_provider_uq').on(t.businessId, t.providerId),
    check('integration_connections_state_check', sql`${t.state} IN ('not_connected', 'sandbox', 'pending_owner_activation', 'active', 'disabled')`),
    check('integration_connections_provider_check', sql`${t.providerId} ~ '^[a-z][a-z0-9_]{1,39}$'`),
    check('integration_connections_ref_check', sql`${t.credentialRef} IS NULL OR ${t.credentialRef} ~ '^[a-z][a-z0-9_.-]{2,63}$'`),
    check('integration_connections_ref_state_check', sql`(${t.state} IN ('pending_owner_activation', 'active', 'disabled')) = (${t.credentialRef} IS NOT NULL) OR ${t.state} = 'disabled'`),
  ],
);
