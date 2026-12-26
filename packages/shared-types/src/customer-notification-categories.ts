import { z } from 'zod';

/** GCLAP-01E. The ten optional notification categories (customer's global switch, default OFF) and the four required ones (always delivered, never switchable). */
export const CUSTOMER_NOTIFICATION_CATEGORY_KEYS = [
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
export type CustomerNotificationCategoryKey = (typeof CUSTOMER_NOTIFICATION_CATEGORY_KEYS)[number];

export const REQUIRED_NOTIFICATION_CATEGORY_KEYS = [
  'security_alerts',
  'account_access_requests',
  'transaction_confirmations',
  'essential_service_notices',
] as const;
export type RequiredNotificationCategoryKey = (typeof REQUIRED_NOTIFICATION_CATEGORY_KEYS)[number];

export interface CustomerNotificationCategoriesDto {
  required: readonly RequiredNotificationCategoryKey[];
  optional: Array<{ category: CustomerNotificationCategoryKey; enabled: boolean }>;
}

/** Body of PUT: a partial map of optional categories. Unknown keys (including the required ones) are rejected. */
export const updateCustomerNotificationCategoriesSchema = z
  .object({
    categories: z
      .record(z.string(), z.boolean())
      .refine((m) => Object.keys(m).length > 0 && Object.keys(m).length <= CUSTOMER_NOTIFICATION_CATEGORY_KEYS.length, 'categories must hold 1 to 10 entries')
      .refine((m) => Object.keys(m).every((k) => (CUSTOMER_NOTIFICATION_CATEGORY_KEYS as readonly string[]).includes(k)), 'unknown notification category'),
  })
  .strict();
export type UpdateCustomerNotificationCategoriesInput = z.infer<typeof updateCustomerNotificationCategoriesSchema>;

/** GCLAP-01: one active sign-in of the signed-in customer (Account > Devices and sessions). Read-only. */
export interface CustomerDeviceSessionDto {
  id: string;
  deviceLabel: string | null;
  authMethod: 'otp' | 'password' | 'recovery';
  createdAt: string;
  lastUsedAt: string;
}
