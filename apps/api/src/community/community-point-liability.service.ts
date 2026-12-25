import { sql } from 'drizzle-orm';
import type { Database } from '../db/client';

/**
 * HFR-12G liability reconciliation (READ ONLY). Network (Community) Points are a withdrawn, platform-issued model. New issuance is permanently closed, but
 * recorded balances are historical records and potential obligations: nothing here changes, extinguishes, expires or adjusts a balance, a ledger row or an
 * award decision. The report is AGGREGATE ONLY (counts and sums): no customer identifier, name, phone or email ever appears in it. Deciding what to do about
 * outstanding balances is an Owner decision and a separate, authorised financial act.
 */
export interface CommunityPointLiabilityReport {
  generatedAt: string;
  issuanceOpen: false;
  accounts: { total: number; byStatus: Record<string, number>; withPositiveBalance: number; withNegativeBalance: number };
  balances: { outstandingPositivePoints: number; negativePoints: number; netPoints: number };
  ledger: { rows: number; netPoints: number; byType: Record<string, { rows: number; points: number }>; lastEarnAt: string | null; lastActivityAt: string | null };
  /** Accounts whose recorded balance differs from the sum of their own ledger rows (a reconciliation break, never auto-corrected). */
  drift: { accounts: number; absolutePoints: number };
  awardDecisions: { byStatus: Record<string, { decisions: number; points: number }> };
  /** Pending awards were never executed and, with issuance closed, never will be: they are NOT balances and are reported separately. */
  pendingNotExecuted: { decisions: number; points: number };
  classification: 'no_recorded_obligation' | 'recorded_balances_outstanding';
  notes: string[];
}

type Row = Record<string, unknown>;
const rowsOf = (r: unknown): Row[] => ((r as { rows?: Row[] }).rows ?? []);
const n = (v: unknown): number => Number(v ?? 0);

export class CommunityPointLiabilityService {
  constructor(private readonly db: Database) {}

  async report(now: Date = new Date()): Promise<CommunityPointLiabilityReport> {
    const acct = rowsOf(await this.db.execute(sql`select status, count(*)::int as n, count(*) filter (where points_balance > 0)::int as pos, count(*) filter (where points_balance < 0)::int as neg,
      coalesce(sum(points_balance) filter (where points_balance > 0), 0)::bigint as pos_sum, coalesce(sum(points_balance) filter (where points_balance < 0), 0)::bigint as neg_sum from community_point_accounts group by status`));
    const ledger = rowsOf(await this.db.execute(sql`select type, count(*)::int as n, coalesce(sum(points), 0)::bigint as pts, max(created_at) as last_at from community_point_transactions group by type`));
    const drift = rowsOf(await this.db.execute(sql`select count(*)::int as n, coalesce(sum(abs(a.points_balance - coalesce(t.s, 0))), 0)::bigint as abs_pts
      from community_point_accounts a left join (select account_id, sum(points) as s from community_point_transactions group by account_id) t on t.account_id = a.id
      where a.points_balance <> coalesce(t.s, 0)`));
    const decisions = rowsOf(await this.db.execute(sql`select status, count(*)::int as n, coalesce(sum(points), 0)::bigint as pts from community_point_award_decisions group by status`));

    const byStatus: Record<string, number> = {};
    let total = 0; let pos = 0; let neg = 0; let posSum = 0; let negSum = 0;
    for (const r of acct) { byStatus[String(r.status)] = n(r.n); total += n(r.n); pos += n(r.pos); neg += n(r.neg); posSum += n(r.pos_sum); negSum += n(r.neg_sum); }
    const byType: Record<string, { rows: number; points: number }> = {};
    let rows = 0; let net = 0; let lastEarn: string | null = null; let lastAny: string | null = null;
    for (const r of ledger) {
      byType[String(r.type)] = { rows: n(r.n), points: n(r.pts) }; rows += n(r.n); net += n(r.pts);
      const at = r.last_at ? new Date(r.last_at as string).toISOString() : null;
      if (at && (!lastAny || at > lastAny)) lastAny = at;
      if (r.type === 'earn') lastEarn = at;
    }
    const decisionBy: Record<string, { decisions: number; points: number }> = {};
    for (const r of decisions) decisionBy[String(r.status)] = { decisions: n(r.n), points: n(r.pts) };
    const pending = decisionBy.pending_membership ?? { decisions: 0, points: 0 };
    const d = drift[0] ?? {};

    return {
      generatedAt: now.toISOString(), issuanceOpen: false,
      accounts: { total, byStatus, withPositiveBalance: pos, withNegativeBalance: neg },
      balances: { outstandingPositivePoints: posSum, negativePoints: negSum, netPoints: posSum + negSum },
      ledger: { rows, netPoints: net, byType, lastEarnAt: lastEarn, lastActivityAt: lastAny },
      drift: { accounts: n(d.n), absolutePoints: n(d.abs_pts) },
      awardDecisions: { byStatus: decisionBy },
      pendingNotExecuted: pending,
      classification: posSum > 0 ? 'recorded_balances_outstanding' : 'no_recorded_obligation',
      notes: [
        'Aggregate figures only; no customer is identified.',
        'New issuance is permanently closed in every deployed environment; existing balances, ledger rows and decisions are unchanged by this report.',
        'Whether an outstanding balance is an obligation, how it is valued and whether it is honoured, converted or extinguished are Owner decisions; nothing here acts on them.',
        'Pending awards were never executed and are not balances.',
      ],
    };
  }
}
