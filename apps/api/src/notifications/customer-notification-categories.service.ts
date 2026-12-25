import { sql } from 'drizzle-orm';
import {
  REQUIRED_NOTIFICATION_CATEGORY_KEYS,
  type CustomerNotificationCategoriesDto,
  type CustomerNotificationCategoryKey,
} from '@echo-grid-feedback/shared-types';
import type { Database } from '../db/client';
import { auditLog } from '../db/schema';
import { CUSTOMER_NOTIFICATION_CATEGORIES, customerNotificationCategories } from '../db/schema/customer-notification-categories';
import { NotificationCategoryPolicy } from './notification-category-policy';

export const CATEGORY_AUDIT_ACTION = 'customer.notification_category_changed';

/**
 * GCLAP-01E block E2. The signed-in customer's own global category switches: always scoped by the authenticated customer id (never a body or path id),
 * optional categories only, one transaction per write, one audit entry per category that actually changed. It never touches business consent
 * (`consent_grants`) or the per-business preferences: those stay the second layer of every send.
 */
export class CustomerNotificationCategoriesService {
  constructor(private readonly db: Database) {}

  async read(customerId: string): Promise<CustomerNotificationCategoriesDto> {
    const optional = await new NotificationCategoryPolicy(this.db).list(customerId);
    return { required: REQUIRED_NOTIFICATION_CATEGORY_KEYS, optional };
  }

  async update(customerId: string, changes: Partial<Record<CustomerNotificationCategoryKey, boolean>>): Promise<CustomerNotificationCategoriesDto> {
    const entries = Object.entries(changes).filter(([k, v]) => typeof v === 'boolean' && (CUSTOMER_NOTIFICATION_CATEGORIES as readonly string[]).includes(k)) as Array<[CustomerNotificationCategoryKey, boolean]>;
    if (entries.length > 0) {
      await this.db.transaction(async (tx) => {
        // Serialize concurrent writes of one customer so the before/after audit pair is exact.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${'cnc:' + customerId}, 0))`);
        const before = await new NotificationCategoryPolicy(tx).list(customerId);
        const was = new Map(before.map((b) => [b.category, b.enabled]));
        for (const [category, enabled] of entries) {
          await tx
            .insert(customerNotificationCategories)
            .values({ customerId, category, enabled })
            .onConflictDoUpdate({ target: [customerNotificationCategories.customerId, customerNotificationCategories.category], set: { enabled, updatedAt: new Date() } });
          if (was.get(category) !== enabled) {
            await tx.insert(auditLog).values({
              businessId: null,
              actorUserId: null,
              action: CATEGORY_AUDIT_ACTION,
              entityType: 'customer_notification_category',
              entityId: customerId,
              metadata: { category, from: was.get(category) ?? false, to: enabled, actor: 'customer' },
            });
          }
        }
      });
    }
    return this.read(customerId);
  }

  setAll(customerId: string, enabled: boolean): Promise<CustomerNotificationCategoriesDto> {
    return this.update(customerId, Object.fromEntries(CUSTOMER_NOTIFICATION_CATEGORIES.map((c) => [c, enabled])));
  }
}
