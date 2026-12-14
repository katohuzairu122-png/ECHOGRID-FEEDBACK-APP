import { describe, expect, it } from 'vitest';
import { createTraceId, unexpectedErrorEvidence } from '../lib/engineering-trace';
import { submitCase, advanceCase, canReadCase } from './case-policy';
import type { Actor } from './case-policy';
const customer: Actor = { id: 'c', role: 'customer' };
const support: Actor = { id: 's', role: 'support' };
const engineer: Actor = { id: 'e', role: 'engineering' };
describe('engineering support boundary', () => {
  it('creates unique server references and fixed evidence', () => {
    const id = createTraceId();
    expect(id).not.toBe(createTraceId());
    expect(unexpectedErrorEvidence(id)).toEqual({ event: 'api.unexpected_error', service: 'api', traceId: id, status: 500 });
  });
  it('routes technical cases through support and assigned engineering', () => {
    let c = submitCase(customer, 'technical', createTraceId());
    c = advanceCase(c, support, 'triaged', 0, engineer.id);
    c = advanceCase(c, engineer, 'investigating', 1);
    c = advanceCase(c, engineer, 'resolved', 2);
    c = advanceCase(c, support, 'closed', 3);
    expect(c.state).toBe('closed');
    expect(c.revision).toBe(4);
  });
  it('denies other tenants and stale revisions', () => {
    const c = submitCase(customer, 'business-complaint', null);
    const business: Actor = { id: 'b', role: 'business' };
    expect(canReadCase(c, business)).toBe(false);
    expect(() => advanceCase(c, business, 'closed', 0)).toThrow();
    expect(() => advanceCase(c, support, 'triaged', 1, 's')).toThrow();
  });
  it('isolates staff complaints and security from ordinary support', () => {
    for (const kind of ['staff-complaint','security'] as const) {
      const c = submitCase(customer, kind, null);
      expect(canReadCase(c, support)).toBe(false);
      expect(() => advanceCase(c, support, 'triaged', 0, 's')).toThrow();
    }
  });
  it('rejects unassigned engineering and invalid references', () => {
    const c = advanceCase(submitCase(customer, 'technical', null), support, 'triaged', 0, 'other');
    expect(canReadCase(c, engineer)).toBe(false);
    expect(() => advanceCase(c, engineer, 'investigating', 1)).toThrow();
    expect(() => submitCase(customer, 'technical', 'private-data')).toThrow();
  });
});
