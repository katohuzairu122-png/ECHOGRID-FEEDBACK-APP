import { sql, type SQL } from 'drizzle-orm';
import type { BusinessSegmentRule } from '@echo-grid-feedback/shared-types';

const OPERATORS = { gte: sql.raw('>='), lte: sql.raw('<=') } as const;

/** One WHERE fragment per rule over the aliases `a` (loyalty_accounts) and `m` (memberships). Values are bound parameters; an unknown field fails closed. */
export function memberRuleCondition(rule: BusinessSegmentRule, now: Date): SQL {
  const op = OPERATORS[rule.op];
  switch (rule.field) {
    case 'pointsBalance': return sql`a.points ${op} ${rule.value}`;
    case 'visitCount': return sql`a.visit_count ${op} ${rule.value}`;
    case 'daysSinceLastVisit': return sql`(a.last_visit_at IS NOT NULL AND floor(extract(epoch FROM (${now}::timestamptz - a.last_visit_at)) / 86400)::int ${op} ${rule.value})`;
    case 'memberForDays': return sql`floor(extract(epoch FROM (${now}::timestamptz - m.joined_at)) / 86400)::int ${op} ${rule.value}`;
  }
  throw new Error('SEGMENT_FIELD_NOT_ALLOWED');
}

/** Customers of ONE business that match every rule. The tenant is a bound parameter supplied by the caller's session; only active members of an active account are ever returned. */
export function memberQuery(businessId: string, rules: BusinessSegmentRule[], now: Date, select: 'ids' | 'count'): SQL {
  const where = rules.reduce<SQL>((acc, rule) => sql`${acc} AND ${memberRuleCondition(rule, now)}`, sql`TRUE`);
  const from = sql`FROM business_customer_memberships m
    JOIN loyalty_accounts a ON a.membership_id = m.id AND a.business_id = m.business_id AND a.customer_id = m.customer_id
    JOIN customers c ON c.id = m.customer_id
    WHERE m.business_id = ${businessId}::uuid AND m.status = 'active' AND NOT m.is_deleted
      AND a.status = 'active' AND NOT a.is_deleted AND c.status = 'active' AND c.deleted_at IS NULL AND c.anonymized_at IS NULL AND ${where}`;
  return select === 'count' ? sql`SELECT count(*)::int AS n ${from}` : sql`SELECT DISTINCT m.customer_id AS id ${from} ORDER BY m.customer_id`;
}
