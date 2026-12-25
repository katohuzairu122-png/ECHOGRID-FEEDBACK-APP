import { and, eq, inArray } from 'drizzle-orm';
import type { Db } from '../db/client';
import {
  CUSTOMER_NOTIFICATION_CATEGORIES,
  customerNotificationCategories,
  type CustomerNotificationCategory,
} from '../db/schema/customer-notification-categories';

/** Required notifications: always delivered, never switchable, never stored (GCLAP-01E principle 2). */
export const REQUIRED_NOTIFICATION_CATEGORIES = [
  'security_alerts',
  'account_access_requests',
  'transaction_confirmations',
  'essential_service_notices',
] as const;
export type RequiredNotificationCategory = (typeof REQUIRED_NOTIFICATION_CATEGORIES)[number];
export type NotificationCategory = CustomerNotificationCategory | RequiredNotificationCategory;

export function isRequiredCategory(category: string): category is RequiredNotificationCategory {
  return (REQUIRED_NOTIFICATION_CATEGORIES as readonly string[]).includes(category);
}
export function isOptionalCategory(category: string): category is CustomerNotificationCategory {
  return (CUSTOMER_NOTIFICATION_CATEGORIES as readonly string[]).includes(category);
}

export interface EffectiveCategory { category: CustomerNotificationCategory; enabled: boolean }

/** Pure: stored rows -> one effective value per optional category. A missing row is OFF. */
export function effectiveCategories(rows: ReadonlyArray<{ category: string; enabled: boolean }>): EffectiveCategory[] {
  const stored = new Map(rows.map((r) => [r.category, r.enabled]));
  return CUSTOMER_NOTIFICATION_CATEGORIES.map((category) => ({ category, enabled: stored.get(category) === true }));
}

/**
 * The global category layer of every optional send. It can only restrict (it never grants a business consent), is decided at delivery time from the
 * current row, and treats any unknown category as blocked rather than allowed. Not yet called by any dispatch path (GCLAP-01E block E3).
 */
export class NotificationCategoryPolicy {
  constructor(private readonly db: Db) {}

  async list(customerId: string): Promise<EffectiveCategory[]> {
    const rows = await this.db
      .select({ category: customerNotificationCategories.category, enabled: customerNotificationCategories.enabled })
      .from(customerNotificationCategories)
      .where(eq(customerNotificationCategories.customerId, customerId));
    return effectiveCategories(rows);
  }

  async allows(customerId: string, category: string): Promise<boolean> {
    if (isRequiredCategory(category)) return true;
    if (!isOptionalCategory(category)) return false;
    const [row] = await this.db
      .select({ enabled: customerNotificationCategories.enabled })
      .from(customerNotificationCategories)
      .where(and(eq(customerNotificationCategories.customerId, customerId), eq(customerNotificationCategories.category, category)))
      .limit(1);
    return row?.enabled === true;
  }

  /** Batch form for fan-out: the subset of customers that allow the category. */
  async customersAllowing(customerIds: readonly string[], category: string): Promise<Set<string>> {
    if (customerIds.length === 0) return new Set();
    if (isRequiredCategory(category)) return new Set(customerIds);
    if (!isOptionalCategory(category)) return new Set();
    const rows = await this.db
      .select({ customerId: customerNotificationCategories.customerId })
      .from(customerNotificationCategories)
      .where(and(inArray(customerNotificationCategories.customerId, [...customerIds]), eq(customerNotificationCategories.category, category), eq(customerNotificationCategories.enabled, true)));
    return new Set(rows.map((r) => r.customerId));
  }
}
