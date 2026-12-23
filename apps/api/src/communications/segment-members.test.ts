import { describe, it, expect } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import { businessSegmentInputSchema } from '@echo-grid-feedback/shared-types';
import { memberQuery } from './segment-members';
import { parseAudience, CampaignInputError } from './campaign';

const dialect = new PgDialect();
const NOW = new Date('2026-12-01T10:00:00Z');
const BIZ = '11111111-1111-4111-8111-111111111111';

describe('business saved segments (NGMP-04)', () => {
  it('accepts only allowlisted fields, in range, once per field and operator', () => {
    const ok = businessSegmentInputSchema.safeParse({ name: 'Regulars', rules: [{ field: 'visitCount', op: 'gte', value: 5 }, { field: 'daysSinceLastVisit', op: 'lte', value: 30 }] });
    expect(ok.success).toBe(true);
    for (const bad of [
      [{ field: 'passwordHash', op: 'gte', value: 1 }], [{ field: 'visitCount', op: 'eq', value: 1 }], [{ field: 'visitCount', op: 'gte', value: -1 }],
      [{ field: 'visitCount', op: 'gte', value: 1 }, { field: 'visitCount', op: 'gte', value: 2 }], [{ field: 'visitCount', op: 'gte', value: 1.5 }], [],
    ]) expect(businessSegmentInputSchema.safeParse({ name: 'x', rules: bad }).success).toBe(false);
    expect(businessSegmentInputSchema.safeParse({ name: 'x', businessId: BIZ, rules: [{ field: 'visitCount', op: 'gte', value: 1 }] }).success).toBe(false);
  });

  it('binds the tenant and every value as parameters, never as text, and reads only active members', () => {
    const { sql, params } = dialect.sqlToQuery(memberQuery(BIZ, [{ field: 'pointsBalance', op: 'gte', value: 100 }, { field: 'memberForDays', op: 'lte', value: 90 }], NOW, 'ids'));
    expect(params).toContain(BIZ);
    expect(params).toEqual(expect.arrayContaining([100, 90]));
    expect(sql).not.toContain(BIZ);
    expect(sql).toMatch(/m\.business_id = \$\d+::uuid/);
    expect(sql).toMatch(/m\.status = 'active'/);
    expect(sql).toMatch(/a\.status = 'active'/);
    expect(sql).toMatch(/c\.status = 'active'/);
  });

  it('refuses an unknown field even if the schema were bypassed, and the ids query returns only ids', () => {
    expect(() => memberQuery(BIZ, [{ field: 'email', op: 'gte', value: 1 }], NOW, 'count')).toThrow('SEGMENT_FIELD_NOT_ALLOWED');
    const { sql } = dialect.sqlToQuery(memberQuery(BIZ, [{ field: 'visitCount', op: 'gte', value: 1 }], NOW, 'ids'));
    expect(sql).toMatch(/^SELECT DISTINCT m\.customer_id AS id/);
    expect(sql).not.toMatch(/phone|email|full_name/i);
  });

  it('a campaign audience may name a saved segment by id only', () => {
    const id = '22222222-2222-4222-8222-222222222222';
    expect(parseAudience({ kind: 'saved_segment', segmentId: id })).toEqual({ kind: 'saved_segment', segmentId: id });
    for (const bad of [{ kind: 'saved_segment' }, { kind: 'saved_segment', segmentId: 'x' }, { kind: 'saved_segment', segmentId: id, rules: [] }]) expect(() => parseAudience(bad)).toThrow(CampaignInputError);
    expect(parseAudience({ kind: 'all_members' })).toEqual({ kind: 'all_members' });
  });
});
