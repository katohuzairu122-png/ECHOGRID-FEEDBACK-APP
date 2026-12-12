import { foreignKey, jsonb, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';
import { loyaltyPrograms } from './loyalty-programs';

export const loyaltyRedemptionSchedules = pgTable('loyalty_redemption_schedules', {
  programId: uuid('program_id').primaryKey(),
  businessId: uuid('business_id').notNull(),
  configuration: jsonb('configuration').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
}, (table) => [
  foreignKey({
    columns: [table.programId, table.businessId],
    foreignColumns: [loyaltyPrograms.id, loyaltyPrograms.businessId],
    name: 'loyalty_redemption_schedule_program_business_fk',
  }).onDelete('restrict'),
]);
