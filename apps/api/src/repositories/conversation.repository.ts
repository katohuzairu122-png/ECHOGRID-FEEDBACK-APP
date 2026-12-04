import { eq, and, sql, desc, gte } from 'drizzle-orm';
import { conversations, messages } from '../db/schema';
import type { Customer } from './customer.repository';
import type { Business } from './business.repository';
import { BaseRepository } from './base.repository';
import type { ContactFacts } from '../messaging/contact-policy';

export type Conversation = typeof conversations.$inferSelect;
export type NewConversation = typeof conversations.$inferInsert;

export type ConversationWithCustomer = Conversation & {
  customer: Pick<Customer, 'id' | 'phone' | 'fullName'>;
  unreadCount: number;
};

export type ConversationWithBusiness = Conversation & {
  business: Pick<Business, 'id' | 'name'>;
  unreadCount: number;
};

/** Subquery counting unread messages FROM the given sender type -- shared by
 * both list methods below since "unread" always means "unread by the viewer,
 * i.e. sent by the OTHER party." */
function unreadCountFrom(fromSenderType: 'staff' | 'customer') {
  return sql<number>`(
    SELECT count(*)::int FROM ${messages}
    WHERE ${messages.conversationId} = ${conversations.id}
      AND ${messages.senderType} = ${fromSenderType}
      AND ${messages.readAt} IS NULL
  )`;
}

export class ConversationRepository extends BaseRepository {
  async findById(id: string, businessId: string): Promise<Conversation | undefined> {
    return this.db.query.conversations.findFirst({
      where: and(
        eq(conversations.id, id),
        eq(conversations.businessId, businessId),
        eq(conversations.isDeleted, false),
      ),
    });
  }

  /** Single-row counterpart to listForBusiness's join -- the thread page
   * needs the customer's name/phone for its header, not just the message
   * list. */
  async findByIdWithCustomer(id: string, businessId: string): Promise<ConversationWithCustomer | undefined> {
    const [row] = await this.db
      .select({
        conversation: conversations,
        customer: { id: sql<string>`customers.id`, phone: sql<string>`customers.phone`, fullName: sql<string | null>`customers.full_name` },
        unreadCount: unreadCountFrom('customer'),
      })
      .from(conversations)
      .innerJoin(sql`customers`, sql`customers.id = ${conversations.customerId}`)
      .where(and(eq(conversations.id, id), eq(conversations.businessId, businessId), eq(conversations.isDeleted, false)))
      .limit(1);

    return row ? { ...row.conversation, customer: row.customer, unreadCount: row.unreadCount } : undefined;
  }

  async findByCustomerAndBusiness(
    customerId: string,
    businessId: string,
  ): Promise<Conversation | undefined> {
    return this.db.query.conversations.findFirst({
      where: and(
        eq(conversations.customerId, customerId),
        eq(conversations.businessId, businessId),
        eq(conversations.isDeleted, false),
      ),
    });
  }

  /** Staff-facing list -- unread means unread messages sent BY the customer. */
  async listForBusiness(
    businessId: string,
    options: { limit?: number | undefined; offset?: number | undefined } = {},
  ): Promise<ConversationWithCustomer[]> {
    const rows = await this.db
      .select({
        conversation: conversations,
        customer: { id: sql<string>`customers.id`, phone: sql<string>`customers.phone`, fullName: sql<string | null>`customers.full_name` },
        unreadCount: unreadCountFrom('customer'),
      })
      .from(conversations)
      .innerJoin(sql`customers`, sql`customers.id = ${conversations.customerId}`)
      .where(and(eq(conversations.businessId, businessId), eq(conversations.isDeleted, false)))
      .orderBy(sql`${conversations.lastMessageAt} desc`)
      .limit(options.limit ?? 1000)
      .offset(options.offset ?? 0);

    return rows.map((r) => ({ ...r.conversation, customer: r.customer, unreadCount: r.unreadCount }));
  }

  /** Customer's own view, across every business -- no businessId scoping on
   * purpose, same reasoning as LoyaltyAccountRepository.listForCustomer.
   * Unread means unread messages sent BY staff. */
  async listForCustomer(customerId: string, options: { limit?: number; offset?: number } = {}): Promise<ConversationWithBusiness[]> {
    const rows = await this.db
      .select({
        conversation: conversations,
        business: { id: sql<string>`businesses.id`, name: sql<string>`businesses.name` },
        unreadCount: unreadCountFrom('staff'),
      })
      .from(conversations)
      .innerJoin(sql`businesses`, sql`businesses.id = ${conversations.businessId}`)
      .where(and(eq(conversations.customerId, customerId), eq(conversations.isDeleted, false)))
      .orderBy(desc(conversations.lastMessageAt), desc(conversations.id))
      .limit(options.limit ?? 100)
      .offset(options.offset ?? 0);

    return rows.map((r) => ({ ...r.conversation, business: r.business, unreadCount: r.unreadCount }));
  }

  /** MSG-D01: the current facts the contact policy needs for one (business, customer) pair. */
  async getContactFacts(businessId: string, customerId: string): Promise<ContactFacts> {
    const result = await this.db.execute(sql`
      SELECT
        la.id IS NOT NULL AS enrolled,
        la.status AS loyalty_status,
        (SELECT m.status FROM business_customer_memberships m
          WHERE m.business_id = ${businessId} AND m.customer_id = ${customerId} LIMIT 1) AS membership_status,
        CASE
          WHEN EXISTS (SELECT 1 FROM consent_grants g WHERE g.business_id = ${businessId} AND g.customer_id = ${customerId}
            AND g.purpose = 'join_loyalty' AND g.status = 'active' AND (g.expires_at IS NULL OR g.expires_at > now())) THEN 'granted'
          WHEN EXISTS (SELECT 1 FROM consent_grants g WHERE g.business_id = ${businessId} AND g.customer_id = ${customerId}
            AND g.purpose = 'join_loyalty') THEN 'withdrawn'
          ELSE 'none'
        END AS consent,
        c.status AS customer_status
      FROM customers c
      LEFT JOIN loyalty_accounts la
        ON la.customer_id = c.id AND la.business_id = ${businessId} AND la.is_deleted = false
      WHERE c.id = ${customerId}
      LIMIT 1`);
    const row = (result.rows as Record<string, unknown>[])[0];
    if (!row) {
      return { enrolled: false, loyaltyStatus: null, membershipStatus: null, consent: 'none', customerStatus: null };
    }
    return {
      enrolled: row['enrolled'] === true,
      loyaltyStatus: (row['loyalty_status'] as ContactFacts['loyaltyStatus']) ?? null,
      membershipStatus: (row['membership_status'] as string | null) ?? null,
      consent: row['consent'] as ContactFacts['consent'],
      customerStatus: (row['customer_status'] as string | null) ?? null,
    };
  }

  /** MSG-A8: new conversations this STAFF IDENTITY (user id) started in the window across ALL businesses. Soft-deleted rows still count, so delete-and-recreate does not reset it. */
  async countStartedByUser(createdBy: string, since: Date): Promise<number> {
    const [row] = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(conversations)
      .where(and(eq(conversations.createdBy, createdBy), gte(conversations.createdAt, since)));
    return row?.n ?? 0;
  }

  /** MSG-A8: new conversations started by anyone in this business in the window (for the optional aggregate ceiling). */
  async countStartedInBusiness(businessId: string, since: Date): Promise<number> {
    const [row] = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(conversations)
      .where(and(eq(conversations.businessId, businessId), gte(conversations.createdAt, since)));
    return row?.n ?? 0;
  }

  /** MSG-D01: loyal customers this business may start a conversation with (the same policy, in SQL), for the picker. */
  async listContactable(
    businessId: string,
    options: { search?: string | undefined; limit: number },
  ): Promise<{ customerId: string; fullName: string | null; phone: string | null; hasConversation: boolean }[]> {
    const like = options.search ? `%${options.search.replace(/[%_\\]/g, (m) => '\\' + m)}%` : null;
    const result = await this.db.execute(sql`
      SELECT c.id AS customer_id, c.full_name, c.phone,
             EXISTS (SELECT 1 FROM conversations v WHERE v.business_id = ${businessId} AND v.customer_id = c.id AND v.is_deleted = false) AS has_conversation
      FROM loyalty_accounts la
      JOIN customers c ON c.id = la.customer_id
      WHERE la.business_id = ${businessId} AND la.is_deleted = false AND la.status = 'active'
        AND c.status = 'active'
        AND EXISTS (SELECT 1 FROM business_customer_memberships m WHERE m.business_id = ${businessId} AND m.customer_id = c.id AND m.status = 'active')
        AND EXISTS (SELECT 1 FROM consent_grants g WHERE g.business_id = ${businessId} AND g.customer_id = c.id AND g.purpose = 'join_loyalty'
                    AND g.status = 'active' AND (g.expires_at IS NULL OR g.expires_at > now()))
        AND (${like}::text IS NULL OR c.full_name ILIKE ${like} OR c.phone ILIKE ${like})
      ORDER BY c.full_name NULLS LAST, c.id
      LIMIT ${options.limit}`);
    return (result.rows as Record<string, unknown>[]).map((r) => ({
      customerId: r['customer_id'] as string,
      fullName: (r['full_name'] as string | null) ?? null,
      phone: (r['phone'] as string | null) ?? null,
      hasConversation: r['has_conversation'] === true,
    }));
  }

  async create(input: NewConversation): Promise<Conversation> {
    const [row] = await this.db.insert(conversations).values(input).returning();
    if (!row) throw new Error('Insert returned no row');
    return row;
  }

  /** Denormalized preview fields, updated alongside every new message --
   * same tradeoff as LoyaltyAccountRepository.applyPointsDelta. */
  async touch(id: string, preview: string, at: Date): Promise<Conversation> {
    const [row] = await this.db
      .update(conversations)
      .set({ lastMessageAt: at, lastMessagePreview: preview, updatedAt: new Date() })
      .where(eq(conversations.id, id))
      .returning();
    if (!row) throw new Error('Insert returned no row');
    return row;
  }

  /** Unread customer messages across a business (the staff menu badge). One aggregate, backed by the
   * (conversation_id, sender_type, read_at) index; deleted conversations never count. */
  async unreadSummaryForBusiness(businessId: string): Promise<{ unreadMessages: number; unreadConversations: number }> {
    const [row] = await this.db
      .select({
        unreadMessages: sql<number>`count(${messages.id})::int`,
        unreadConversations: sql<number>`count(DISTINCT ${messages.conversationId})::int`,
      })
      .from(messages)
      .innerJoin(conversations, eq(conversations.id, messages.conversationId))
      .where(
        and(
          eq(conversations.businessId, businessId),
          eq(conversations.isDeleted, false),
          eq(messages.senderType, 'customer'),
          sql`${messages.readAt} IS NULL`,
        ),
      );
    return { unreadMessages: row?.unreadMessages ?? 0, unreadConversations: row?.unreadConversations ?? 0 };
  }

  /** Unread staff messages for one customer, per business (the customer badge and the wallet card marks). */
  async unreadSummaryForCustomer(
    customerId: string,
  ): Promise<{ businessId: string; unreadMessages: number }[]> {
    const rows = await this.db
      .select({
        businessId: conversations.businessId,
        unreadMessages: sql<number>`count(${messages.id})::int`,
      })
      .from(messages)
      .innerJoin(conversations, eq(conversations.id, messages.conversationId))
      .where(
        and(
          eq(conversations.customerId, customerId),
          eq(conversations.isDeleted, false),
          eq(messages.senderType, 'staff'),
          sql`${messages.readAt} IS NULL`,
        ),
      )
      .groupBy(conversations.businessId);
    return rows;
  }
}
