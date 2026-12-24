import { sql } from 'drizzle-orm';
import type { Database } from '../db/client';

/**
 * HFR-11-R04 identity reconciliation (READ ONLY). Finds customer records that may belong to the same person so a named operator can review them with the
 * existing recovery and multi-factor administration. It never merges, moves, deletes or rewrites anything: permanent identities, memberships, balances and
 * ledgers stay exactly as they are, and a merge (if the Owner ever approves one) is a separate, proof-gated act. Output carries masked identifiers and counts
 * only, never a full phone, email or name.
 */
export interface IdentityReconciliationGroup {
  basis: 'shared_phone' | 'shared_email';
  /** Masked shared identifier. */
  identifier: string;
  customerCount: number;
  /** Customer ids in the group (internal ids, for the reviewing operator's own tooling). */
  customerIds: string[];
  /** Customers in the group that hold a membership or a loyalty ledger, which makes an automatic merge unsafe. */
  withHistoryCount: number;
}

type Row = Record<string, unknown>;
const rowsOf = (r: unknown): Row[] => ((r as { rows?: Row[] }).rows ?? []);

const maskPhone = (p: string) => `${p.slice(0, 3)}${'•'.repeat(Math.max(0, p.length - 7))}${p.slice(-4)}`;
const maskEmail = (e: string) => {
  const [local = '', domain = ''] = e.split('@');
  return `${local.slice(0, 1)}•••@${domain}`;
};

export class IdentityReconciliationService {
  constructor(private readonly db: Database) {}

  async report(limit = 100): Promise<{ groups: IdentityReconciliationGroup[]; truncated: boolean }> {
    const bound = Math.min(Math.max(Math.trunc(limit), 1), 500);
    const phones = rowsOf(await this.db.execute(sql`
      select c.phone as ident, array_agg(c.id::text order by c.id) as ids,
             count(*) filter (where exists (select 1 from business_customer_memberships m where m.customer_id = c.id)) as with_history
      from customers c where c.deleted_at is null and c.phone is not null
      group by c.phone having count(*) > 1 order by count(*) desc, c.phone limit ${bound + 1}`));
    const emails = rowsOf(await this.db.execute(sql`
      select lower(c.email) as ident, array_agg(c.id::text order by c.id) as ids,
             count(*) filter (where exists (select 1 from business_customer_memberships m where m.customer_id = c.id)) as with_history
      from customers c where c.deleted_at is null and c.email is not null
      group by lower(c.email) having count(*) > 1 order by count(*) desc, lower(c.email) limit ${bound + 1}`));
    const toGroup = (basis: IdentityReconciliationGroup['basis'], mask: (v: string) => string) => (r: Row): IdentityReconciliationGroup => ({
      basis,
      identifier: mask(String(r.ident)),
      customerCount: (r.ids as string[]).length,
      customerIds: r.ids as string[],
      withHistoryCount: Number(r.with_history),
    });
    const all = [...phones.map(toGroup('shared_phone', maskPhone)), ...emails.map(toGroup('shared_email', maskEmail))];
    return { groups: all.slice(0, bound), truncated: all.length > bound };
  }

  /**
   * HFR-11-R05 DRY-RUN merge plan for ONE ordered pair (survivor, retired). READ ONLY: it never moves, merges, deletes or rewrites anything and there is no
   * execution path in this build. It tells a named operator what a merge WOULD touch and which blockers and proofs stand in the way, so the Owner can decide
   * on the operator-assisted flow (see IDENTITY_RECONCILIATION_OPERATOR_FLOW.md). `executionAvailable` is always false. No identifier is returned; only ids
   * the operator already holds, counts and the platform-issued Community Point balance (which needs the separate Owner-approved financial reconciliation).
   */
  async plan(survivorId: string, retiredId: string): Promise<IdentityMergePlan> {
    const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
    if (!uuid.test(survivorId) || !uuid.test(retiredId) || survivorId.toLowerCase() === retiredId.toLowerCase()) throw new Error('INVALID_PAIR');
    const one = async (id: string) => rowsOf(await this.db.execute(sql`select id, status, deleted_at is not null as deleted from customers where id = ${id}::uuid`))[0];
    const [s, r] = [await one(survivorId), await one(retiredId)];
    if (!s || !r) throw new Error('CUSTOMER_NOT_FOUND');
    const count = async (id: string, query: ReturnType<typeof sql>) => Number(rowsOf(await this.db.execute(query))[0]?.n ?? 0);
    const impact = async (id: string) => ({
      memberships: await count(id, sql`select count(*) as n from business_customer_memberships where customer_id = ${id}::uuid and deleted_at is null`),
      loyaltyAccounts: await count(id, sql`select count(*) as n from loyalty_accounts where customer_id = ${id}::uuid and is_deleted = false`),
      loyaltyPoints: await count(id, sql`select coalesce(sum(points), 0) as n from loyalty_accounts where customer_id = ${id}::uuid and is_deleted = false`),
      purchases: await count(id, sql`select count(*) as n from loyalty_purchase_events where customer_id = ${id}::uuid`),
      communityPointBalance: await count(id, sql`select coalesce(sum(points_balance), 0) as n from community_point_accounts where customer_id = ${id}::uuid`),
      openTickets: await count(id, sql`select count(*) as n from tcsa_tickets where customer_id = ${id}::uuid and state in ('claimed','active')`),
      hasCredentials: (await count(id, sql`select count(*) as n from customer_credentials where customer_id = ${id}::uuid`)) > 0,
      activeSessions: await count(id, sql`select count(*) as n from customer_sessions where customer_id = ${id}::uuid`),
    });
    const [si, ri] = [await impact(survivorId), await impact(retiredId)];
    const sharedBusinesses = await count(survivorId, sql`
      select count(*) as n from business_customer_memberships a join business_customer_memberships b on b.business_id = a.business_id
       where a.customer_id = ${survivorId}::uuid and b.customer_id = ${retiredId}::uuid and a.deleted_at is null and b.deleted_at is null`);
    const blockers: string[] = [];
    for (const [who, row, id] of [['survivor', s, survivorId], ['retired', r, retiredId]] as const) {
      if (row.deleted) blockers.push(`${who}_deleted`);
      if (String(row.status) !== 'active') blockers.push(`${who}_not_active`);
      if (await count(id, sql`select count(*) as n from legal_holds where customer_id = ${id}::uuid and released_at is null`)) blockers.push(`${who}_legal_hold`);
      if (await count(id, sql`select count(*) as n from customer_deletion_requests where customer_id = ${id}::uuid and status in ('pending','scheduled') and cancelled_at is null`)) blockers.push(`${who}_deletion_pending`);
    }
    if (si.hasCredentials && ri.hasCredentials) blockers.push('both_have_credentials');
    if (sharedBusinesses > 0) blockers.push('shared_business_memberships_need_explicit_balance_decision');
    if (ri.communityPointBalance > 0 || si.communityPointBalance > 0) blockers.push('platform_issued_balance_needs_financial_reconciliation');
    if (ri.openTickets > 0) blockers.push('open_tickets_need_review');
    return {
      survivor: { id: survivorId, ...si }, retired: { id: retiredId, ...ri }, sharedBusinesses, blockers,
      requiredBeforeExecution: [
        'one-time ownership proof from the holder of EACH identity (not only the operator)',
        'operator multi-factor re-verification (step-up) inside its time window',
        'second named approver (operator and approver differ)',
        'append-only audit record with both ids, proofs, approver and reason',
        'rollback snapshot of every affected row set, held until the rollback window ends',
        'written Owner authorization of the operator-assisted flow and of the financial treatment of platform-issued balances',
      ],
      executionAvailable: false,
    };
  }
}

export interface IdentityMergeSide {
  id: string; memberships: number; loyaltyAccounts: number; loyaltyPoints: number; purchases: number;
  communityPointBalance: number; openTickets: number; hasCredentials: boolean; activeSessions: number;
}
export interface IdentityMergePlan {
  survivor: IdentityMergeSide; retired: IdentityMergeSide; sharedBusinesses: number; blockers: string[];
  requiredBeforeExecution: string[]; executionAvailable: false;
}
