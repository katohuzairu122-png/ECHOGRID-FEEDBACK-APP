import { and, eq } from 'drizzle-orm';
import { identityLinks } from '../db/schema';
import { BaseRepository } from './base.repository';

export type IdentityLink = typeof identityLinks.$inferSelect;

/** CX-27: reads and writes the verified customer-to-business-user associations. Rows are never deleted (see the migration trigger). */
export class IdentityLinkRepository extends BaseRepository {
  findActiveForCustomer(customerId: string): Promise<IdentityLink | undefined> {
    return this.db.query.identityLinks.findFirst({ where: and(eq(identityLinks.customerId, customerId), eq(identityLinks.status, 'active')) });
  }

  findActiveForUser(userId: string): Promise<IdentityLink | undefined> {
    return this.db.query.identityLinks.findFirst({ where: and(eq(identityLinks.userId, userId), eq(identityLinks.status, 'active')) });
  }

  async create(input: { customerId: string; userId: string; linkedVia: 'customer_session' | 'staff_session' }): Promise<IdentityLink> {
    const [row] = await this.db.insert(identityLinks).values(input).returning();
    if (!row) throw new Error('Insert returned no row');
    return row;
  }

  /** Revokes only an ACTIVE link; returns false when nothing was active (already revoked or never linked). */
  async revoke(id: string, via: 'customer_session' | 'staff_session'): Promise<boolean> {
    const rows = await this.db
      .update(identityLinks)
      .set({ status: 'revoked', revokedAt: new Date(), revokedVia: via })
      .where(and(eq(identityLinks.id, id), eq(identityLinks.status, 'active')))
      .returning({ id: identityLinks.id });
    return rows.length > 0;
  }
}
