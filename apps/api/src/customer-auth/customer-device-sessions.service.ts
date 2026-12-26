import { and, desc, eq, gt, isNull } from 'drizzle-orm';
import type { CustomerDeviceSessionDto } from '@echo-grid-feedback/shared-types';
import type { Database } from '../db/client';
import { customerSessions } from '../db/schema/customer-sessions';

/** GCLAP-01 (account list, "Devices and sessions"): the customer's OWN active sign-ins. Read-only; no raw user agent, network hint or token is ever returned. */
export async function listCustomerDeviceSessions(db: Database, customerId: string, now: Date = new Date()): Promise<CustomerDeviceSessionDto[]> {
  const rows = await db
    .select({ id: customerSessions.id, deviceLabel: customerSessions.deviceLabel, authMethod: customerSessions.authMethod, createdAt: customerSessions.createdAt, lastUsedAt: customerSessions.lastUsedAt })
    .from(customerSessions)
    .where(and(
      eq(customerSessions.customerId, customerId),
      isNull(customerSessions.revokedAt),
      gt(customerSessions.absoluteExpiresAt, now),
      gt(customerSessions.idleExpiresAt, now),
    ))
    .orderBy(desc(customerSessions.lastUsedAt))
    .limit(20);
  return rows.map((r) => ({ id: r.id, deviceLabel: r.deviceLabel, authMethod: r.authMethod, createdAt: r.createdAt.toISOString(), lastUsedAt: r.lastUsedAt.toISOString() }));
}
