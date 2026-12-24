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
}
