import { sql } from 'drizzle-orm';
import { boolean, check, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { customers } from './customers';

/**
 * GCLAP-01E (design: docs/architecture/builds/TENTASHIP/GCLAP_01E_CUSTOMER_NOTIFICATION_PREFERENCES_DESIGN.md).
 * The customer's GLOBAL switch per optional notification category. It can only restrict: a send still needs the existing per-business consent or
 * preference. Absence of a row means OFF. Required notifications (security alerts, account access requests, transaction confirmations, essential
 * service notices) are constants in the policy module and never have rows. Keys are neutral; labels come from the locale files.
 */
export const CUSTOMER_NOTIFICATION_CATEGORIES = [
  'tentaship_announcements',
  'advertisements',
  'business_campaigns',
  'business_promotions',
  'surveys',
  'shuffle',
  'drops',
  'badges',
  'reward_reminders',
  'community_activity',
] as const;
export type CustomerNotificationCategory = (typeof CUSTOMER_NOTIFICATION_CATEGORIES)[number];

export const customerNotificationCategories = pgTable(
  'customer_notification_categories',
  {
    customerId: uuid('customer_id').notNull().references(() => customers.id, { onDelete: 'cascade' }),
    category: text('category').$type<CustomerNotificationCategory>().notNull(),
    enabled: boolean('enabled').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.customerId, t.category] }),
    check(
      'customer_notification_categories_category_check',
      sql`${t.category} in ('tentaship_announcements','advertisements','business_campaigns','business_promotions','surveys','shuffle','drops','badges','reward_reminders','community_activity')`,
    ),
  ],
);
