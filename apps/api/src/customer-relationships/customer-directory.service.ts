/**
 * CCP-03 (CONT-03): the business's customer directory. A READ MODEL over Tentaship's own membership, customer, loyalty-account and purchase
 * data -- no external CRM and no second store. Every query is scoped to one business through its membership rows, so a business sees only
 * its own members. Purchase statistics count CONFIRMED purchases only (a refunded or reversed purchase is excluded, and a QR scan is not a
 * purchase). Only the fields a business is already allowed to see are returned: no email, no phone, no credentials, no other business's data.
 */
import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { businessCustomerMemberships, BUSINESS_CUSTOMER_MEMBERSHIP_STATUSES, type BusinessCustomerMembershipStatus } from '../db/schema/business-customer-memberships';
import { customers } from '../db/schema/customers';
import { loyaltyAccounts } from '../db/schema/loyalty-accounts';
import { loyaltyPurchaseEvents } from '../db/schema/loyalty-purchase-events';
import { AppError } from '../lib/errors';

export const DIRECTORY_PAGE_MAX = 100;
export const DIRECTORY_SEARCH_MAX = 60;

export interface DirectoryEntry {
  membershipId: string;
  customerId: string;
  /** Display name the customer chose, else the name on file. May be null. */
  name: string | null;
  avatarKey: string | null;
  status: BusinessCustomerMembershipStatus;
  joinedAt: Date;
  loyalty: { accountId: string; points: number; tierId: string | null; lastVisitAt: Date | null } | null;
  purchases: { count: number; total: string; firstAt: Date | null; lastAt: Date | null };
}

export interface DirectoryQuery {
  status?: BusinessCustomerMembershipStatus | undefined;
  search?: string | undefined;
  limit?: number | undefined;
  offset?: number | undefined;
}

/** Escapes LIKE wildcards so a search term is matched literally. */
export function likePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}

/** Clamps paging input to safe bounds. */
export function pageOf(limit: number | undefined, offset: number | undefined): { limit: number; offset: number } {
  const l = Number.isInteger(limit) && (limit as number) > 0 ? Math.min(limit as number, DIRECTORY_PAGE_MAX) : 25;
  const o = Number.isInteger(offset) && (offset as number) > 0 ? (offset as number) : 0;
  return { limit: l, offset: o };
}

export class CustomerDirectoryService {
  constructor(private readonly db: Db) {}

  private purchaseAgg(businessId: string) {
    return this.db
      .select({
        membershipId: loyaltyPurchaseEvents.membershipId,
        count: sql<number>`count(*)::int`.as('p_count'),
        total: sql<string>`coalesce(sum(${loyaltyPurchaseEvents.qualifyingAmount}), 0)::text`.as('p_total'),
        firstAt: sql<Date | null>`min(${loyaltyPurchaseEvents.occurredAt})`.as('p_first'),
        lastAt: sql<Date | null>`max(${loyaltyPurchaseEvents.occurredAt})`.as('p_last'),
      })
      .from(loyaltyPurchaseEvents)
      .where(and(eq(loyaltyPurchaseEvents.businessId, businessId), eq(loyaltyPurchaseEvents.paymentStatus, 'confirmed')))
      .groupBy(loyaltyPurchaseEvents.membershipId)
      .as('pa');
  }

  private base(businessId: string) {
    const pa = this.purchaseAgg(businessId);
    const select = this.db
      .select({
        membershipId: businessCustomerMemberships.id,
        customerId: customers.id,
        fullName: customers.fullName,
        displayName: customers.displayName,
        avatarKey: customers.avatarKey,
        status: businessCustomerMemberships.status,
        joinedAt: businessCustomerMemberships.joinedAt,
        accountId: loyaltyAccounts.id,
        points: loyaltyAccounts.points,
        tierId: loyaltyAccounts.tierId,
        lastVisitAt: loyaltyAccounts.lastVisitAt,
        pCount: pa.count,
        pTotal: pa.total,
        pFirst: pa.firstAt,
        pLast: pa.lastAt,
      })
      .from(businessCustomerMemberships)
      .innerJoin(customers, eq(customers.id, businessCustomerMemberships.customerId))
      .leftJoin(loyaltyAccounts, and(eq(loyaltyAccounts.membershipId, businessCustomerMemberships.id), eq(loyaltyAccounts.businessId, businessId), eq(loyaltyAccounts.isDeleted, false)))
      .leftJoin(pa, eq(pa.membershipId, businessCustomerMemberships.id));
    return select;
  }

  async list(businessId: string, query: DirectoryQuery = {}): Promise<DirectoryEntry[]> {
    const { limit, offset } = pageOf(query.limit, query.offset);
    const conditions = [eq(businessCustomerMemberships.businessId, businessId), eq(businessCustomerMemberships.isDeleted, false), eq(customers.isDeleted, false)];
    if (query.status) {
      if (!(BUSINESS_CUSTOMER_MEMBERSHIP_STATUSES as readonly string[]).includes(query.status)) throw new AppError('Unknown membership status.', 400, 'DIRECTORY_STATUS_INVALID');
      conditions.push(eq(businessCustomerMemberships.status, query.status));
    }
    const term = query.search?.trim();
    if (term) {
      if (term.length > DIRECTORY_SEARCH_MAX) throw new AppError('Search text is too long.', 400, 'DIRECTORY_SEARCH_INVALID');
      const pattern = likePattern(term);
      conditions.push(or(ilike(customers.displayName, pattern), ilike(customers.fullName, pattern))!);
    }
    const rows = await this.base(businessId)
      .where(and(...conditions))
      .orderBy(desc(businessCustomerMemberships.joinedAt), businessCustomerMemberships.id)
      .limit(limit)
      .offset(offset);
    return rows.map(toEntry);
  }

  /** One member of THIS business. A membership that belongs to another business is indistinguishable from a missing one. */
  async get(businessId: string, membershipId: string): Promise<DirectoryEntry> {
    const rows = await this.base(businessId)
      .where(and(eq(businessCustomerMemberships.id, membershipId), eq(businessCustomerMemberships.businessId, businessId), eq(businessCustomerMemberships.isDeleted, false)))
      .limit(1);
    const row = rows[0];
    if (!row) throw new AppError('Customer not found.', 404, 'NOT_FOUND');
    return toEntry(row);
  }
}

interface Row {
  membershipId: string; customerId: string; fullName: string | null; displayName: string | null; avatarKey: string | null;
  status: BusinessCustomerMembershipStatus; joinedAt: Date; accountId: string | null; points: number | null; tierId: string | null; lastVisitAt: Date | null;
  pCount: number | null; pTotal: string | null; pFirst: Date | null; pLast: Date | null;
}

export function toEntry(r: Row): DirectoryEntry {
  return {
    membershipId: r.membershipId,
    customerId: r.customerId,
    name: r.displayName ?? r.fullName,
    avatarKey: r.avatarKey,
    status: r.status,
    joinedAt: r.joinedAt,
    loyalty: r.accountId ? { accountId: r.accountId, points: r.points ?? 0, tierId: r.tierId, lastVisitAt: r.lastVisitAt } : null,
    purchases: { count: r.pCount ?? 0, total: r.pTotal ?? '0', firstAt: r.pFirst ? new Date(r.pFirst) : null, lastAt: r.pLast ? new Date(r.pLast) : null },
  };
}
