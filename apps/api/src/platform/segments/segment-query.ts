import { sql, type SQL } from 'drizzle-orm';
import type { PlatformSegmentAudience, PlatformSegmentRule } from '@echo-grid-feedback/shared-types';

/** Only these tokens are ever interpolated as SQL text; every rule value is a bound parameter. */
const OPERATORS = { gte: sql.raw('>='), lte: sql.raw('<='), eq: sql.raw('=') } as const;

/** One WHERE fragment per rule, over the aliases `b` (businesses) or `c` (customers). Rules were validated by `platformSegmentInputSchema`; an unknown field still fails closed here. */
export function ruleCondition(audience: PlatformSegmentAudience, rule: PlatformSegmentRule): SQL {
  const op = OPERATORS[rule.op];
  const text = String(rule.value);
  const n = Number(rule.value);
  if (audience === 'business') {
    switch (rule.field) {
      case 'status': return sql`b.status = ${text}`;
      case 'industry': return sql`lower(b.industry) = lower(${text})`;
      case 'country': return sql`EXISTS (SELECT 1 FROM branches br WHERE br.business_id = b.id AND br.deleted_at IS NULL AND br.country_code = ${text})`;
      case 'planKey': return sql`EXISTS (SELECT 1 FROM business_subscriptions s JOIN subscription_plans p ON p.id = s.plan_id WHERE s.business_id = b.id AND s.status IN ('active','trialing','past_due') AND p.key = ${text})`;
      case 'createdWithinDays': return sql`b.created_at >= now() - make_interval(days => ${n})`;
      case 'activeMembers': return sql`(SELECT count(*) FROM business_customer_memberships m WHERE m.business_id = b.id AND m.status = 'active') ${op} ${n}`;
    }
  } else {
    switch (rule.field) {
      case 'status': return sql`c.status = ${text}`;
      case 'locale': return sql`c.preferred_locale = ${text}`;
      case 'createdWithinDays': return sql`c.created_at >= now() - make_interval(days => ${n})`;
      case 'membershipCount': return sql`(SELECT count(*) FROM business_customer_memberships m WHERE m.customer_id = c.id AND m.status = 'active') ${op} ${n}`;
    }
  }
  throw new Error('SEGMENT_FIELD_NOT_ALLOWED');
}

/** `SELECT count(*)` for the population. Soft-deleted rows are never counted. */
export function countQuery(audience: PlatformSegmentAudience, rules: PlatformSegmentRule[]): SQL {
  const conditions = rules.map((rule) => ruleCondition(audience, rule));
  const where = conditions.reduce<SQL>((acc, cond) => sql`${acc} AND ${cond}`, sql`TRUE`);
  return audience === 'business'
    ? sql`SELECT count(*)::int AS n FROM businesses b WHERE b.deleted_at IS NULL AND ${where}`
    : sql`SELECT count(*)::int AS n FROM customers c WHERE c.deleted_at IS NULL AND ${where}`;
}
