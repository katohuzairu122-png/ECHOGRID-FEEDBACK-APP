import { describe, expect, it } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import { platformSegmentInputSchema, reportableCount, SEGMENT_MIN_REPORTABLE_COUNT } from '@echo-grid-feedback/shared-types';
import { countQuery } from './segment-query';

const dialect = new PgDialect();
const parse = (input: unknown) => platformSegmentInputSchema.safeParse(input);

describe('platform segment rules (NGMP-02)', () => {
  it('accepts allowlisted filters per population', () => {
    expect(parse({ audience: 'business', name: 'x', rules: [{ field: 'industry', op: 'eq', value: 'cafe' }, { field: 'activeMembers', op: 'gte', value: 10 }] }).success).toBe(true);
    expect(parse({ audience: 'customer', name: 'x', rules: [{ field: 'membershipCount', op: 'gte', value: 2 }] }).success).toBe(true);
  });
  it('refuses a field from the other population, unknown fields, repeats, wrong operators and bad values', () => {
    expect(parse({ audience: 'customer', name: 'x', rules: [{ field: 'industry', op: 'eq', value: 'cafe' }] }).success).toBe(false);
    expect(parse({ audience: 'business', name: 'x', rules: [{ field: 'passwordHash', op: 'eq', value: 'a' }] }).success).toBe(false);
    expect(parse({ audience: 'business', name: 'x', rules: [{ field: 'status', op: 'eq', value: 'active' }, { field: 'status', op: 'eq', value: 'suspended' }] }).success).toBe(false);
    expect(parse({ audience: 'business', name: 'x', rules: [{ field: 'industry', op: 'gte', value: 'cafe' }] }).success).toBe(false);
    expect(parse({ audience: 'business', name: 'x', rules: [{ field: 'country', op: 'eq', value: 'uk' }] }).success).toBe(false);
    expect(parse({ audience: 'business', name: 'x', rules: [{ field: 'createdWithinDays', op: 'gte', value: 5 }] }).success).toBe(false);
    expect(parse({ audience: 'business', name: 'x', rules: [{ field: 'activeMembers', op: 'gte', value: -1 }] }).success).toBe(false);
    expect(parse({ audience: 'business', name: 'x', rules: [] }).success).toBe(false);
    expect(parse({ audience: 'business', name: 'x', rules: [{ field: 'status', op: 'eq', value: 'active', extra: 1 }] }).success).toBe(false);
  });
  it('binds every value as a parameter, never into the SQL text', () => {
    const hostile = "x'; DROP TABLE businesses; --";
    const { sql, params } = dialect.sqlToQuery(countQuery('business', [{ field: 'industry', op: 'eq', value: hostile }]));
    expect(sql).not.toContain('DROP TABLE');
    expect(params).toContain(hostile);
    expect(sql).toContain('b.deleted_at IS NULL');
  });
  it('never selects member identifiers: the query is a count', () => {
    for (const audience of ['business', 'customer'] as const) {
      const { sql } = dialect.sqlToQuery(countQuery(audience, [{ field: 'status', op: 'eq', value: 'active' }]));
      expect(sql.startsWith('SELECT count(*)')).toBe(true);
    }
  });
  it('suppresses counts below the reporting threshold', () => {
    const now = new Date('2026-12-23T10:00:00Z');
    expect(reportableCount(SEGMENT_MIN_REPORTABLE_COUNT - 1, now)).toEqual({ count: null, suppressed: true, evaluatedAt: now.toISOString() });
    expect(reportableCount(SEGMENT_MIN_REPORTABLE_COUNT, now).count).toBe(SEGMENT_MIN_REPORTABLE_COUNT);
  });
});
