import { describe, expect, it } from 'vitest';
import { classifyCustomer, diffSegments, parseMinor, RfmConfigError, segmentDistribution, validateRfmConfig, type PurchaseFact, type RfmConfig } from './rfm';

const asOf = new Date('2026-12-01T00:00:00Z');
const daysAgo = (d: number) => new Date(asOf.getTime() - d * 86_400_000);
const buy = (d: number, amount = '1.000', paymentStatus: PurchaseFact['paymentStatus'] = 'confirmed'): PurchaseFact => ({ occurredAt: daysAgo(d), amount, paymentStatus });

/** A test configuration only: the engine ships with no thresholds of its own. */
const config: RfmConfig = {
  version: 1,
  recencyDayBounds: [30, 90, 180],
  frequencyBounds: [2, 5],
  monetaryBounds: ['10.000', '50.000'],
  rules: [
    { segment: 'champions', recency: { min: 4 }, frequency: { min: 3 }, monetary: { min: 3 } },
    { segment: 'new', firstPurchaseWithinDays: 30, frequency: { max: 1 } },
    { segment: 'loyal', recency: { min: 3 }, frequency: { min: 2 } },
    { segment: 'lost', recency: { max: 1 } },
    { segment: 'at_risk', recency: { max: 2 }, frequency: { min: 2 } },
  ],
};

describe('exact money', () => {
  it('parses to integer thousandths with no floating point', () => {
    expect(parseMinor('0.1')).toBe(100n);
    expect(parseMinor('12.345')).toBe(12345n);
    expect(parseMinor('7')).toBe(7000n);
    const total = ['0.1', '0.2'].reduce((a, b) => a + parseMinor(b), 0n);
    expect(total).toBe(300n);
  });
  it.each(['1.2345', '-1', '1e3', '', 'abc', '1,5'])('rejects %s', (bad) => expect(() => parseMinor(bad)).toThrow(RfmConfigError));
});

describe('configuration is explicit and validated', () => {
  it('accepts a complete configuration', () => expect(() => validateRfmConfig(config)).not.toThrow());
  it('has no default: empty bounds or rules are refused', () => {
    expect(() => validateRfmConfig({ ...config, recencyDayBounds: [] })).toThrow(RfmConfigError);
    expect(() => validateRfmConfig({ ...config, rules: [] })).toThrow(RfmConfigError);
  });
  it('requires strictly ascending bounds', () => {
    expect(() => validateRfmConfig({ ...config, recencyDayBounds: [30, 30] })).toThrow(/ascending/);
    expect(() => validateRfmConfig({ ...config, frequencyBounds: [5, 2] })).toThrow(/ascending/);
    expect(() => validateRfmConfig({ ...config, monetaryBounds: ['50.000', '10.000'] })).toThrow(/ascending/);
  });
  it('refuses a rule that would match everyone, an unknown segment, and scores outside the scale', () => {
    expect(() => validateRfmConfig({ ...config, rules: [{ segment: 'loyal' }] })).toThrow(/no condition/);
    expect(() => validateRfmConfig({ ...config, rules: [{ segment: 'vip' as never, recency: { min: 1 } }] })).toThrow(/unknown segment/);
    expect(() => validateRfmConfig({ ...config, rules: [{ segment: 'loyal', frequency: { min: 9 } }] })).toThrow(/between 1 and 3/);
    expect(() => validateRfmConfig({ ...config, rules: [{ segment: 'loyal', frequency: { min: 3, max: 2 } }] })).toThrow(/min above max/);
  });
  it('refuses "unclassified" as a rule target (it is the absence of a match)', () => {
    expect(() => validateRfmConfig({ ...config, rules: [{ segment: 'unclassified' as never, recency: { min: 1 } }] })).toThrow(/unknown segment/);
  });
});

describe('what counts as a purchase', () => {
  it('excludes reversed and refunded purchases', () => {
    const r = classifyCustomer([buy(5, '20.000', 'reversed'), buy(6, '20.000', 'refunded')], asOf, config);
    expect(r.frequency).toBe(0);
    expect(r.segment).toBe('unclassified');
    expect(r.scores).toBeNull();
  });
  it('counts only confirmed purchases when mixed', () => {
    const r = classifyCustomer([buy(5, '4.000'), buy(6, '9.000', 'reversed')], asOf, config);
    expect(r.frequency).toBe(1);
    expect(r.monetaryMinor).toBe(4000n);
  });
  it('a customer with no purchases (for example only QR scans) is unclassified, never a segment', () => {
    expect(classifyCustomer([], asOf, config)).toMatchObject({ segment: 'unclassified', recencyDays: null, frequency: 0, ruleIndex: null });
  });
  it('ignores purchases after the evaluation time and, when set, outside the look-back window', () => {
    expect(classifyCustomer([buy(-3)], asOf, config).frequency).toBe(0);
    expect(classifyCustomer([buy(200), buy(10)], asOf, { ...config, lookbackDays: 100 }).frequency).toBe(1);
  });
});

describe('scoring and segment rules', () => {
  const many = (n: number, d: number, amount: string) => Array.from({ length: n }, (_, i) => buy(d + i, amount));
  it('scores recency from the explicit day bounds', () => {
    const score = (d: number) => classifyCustomer([buy(d)], asOf, config).scores!.recency;
    expect([score(0), score(30), score(31), score(90), score(91), score(180), score(181)]).toEqual([4, 4, 3, 3, 2, 2, 1]);
  });
  it('scores frequency and monetary value from the explicit lower bounds', () => {
    expect(classifyCustomer(many(1, 1, '1.000'), asOf, config).scores).toMatchObject({ frequency: 1, monetary: 1 });
    expect(classifyCustomer(many(2, 1, '5.000'), asOf, config).scores).toMatchObject({ frequency: 2, monetary: 2 });
    expect(classifyCustomer(many(5, 1, '10.000'), asOf, config).scores).toMatchObject({ frequency: 3, monetary: 3 });
  });
  it('monetary scoring is exact at the boundary', () => {
    expect(classifyCustomer([buy(1, '9.999')], asOf, config).scores!.monetary).toBe(1);
    expect(classifyCustomer([buy(1, '10.000')], asOf, config).scores!.monetary).toBe(2);
  });
  it('uses the first matching rule and reports which one', () => {
    const champion = classifyCustomer(many(5, 1, '12.000'), asOf, config);
    expect(champion).toMatchObject({ segment: 'champions', ruleIndex: 0 });
    const fresh = classifyCustomer([buy(3, '2.000')], asOf, config);
    expect(fresh).toMatchObject({ segment: 'new', ruleIndex: 1 });
  });
  it('classifies lapsed customers by the configured rules, and unmatched ones as unclassified', () => {
    expect(classifyCustomer(many(3, 300, '2.000'), asOf, config).segment).toBe('lost');
    expect(classifyCustomer([buy(100, '2.000')], asOf, config).segment).toBe('unclassified');
  });
  it('is deterministic for the same facts', () => {
    const facts = many(4, 20, '7.500');
    expect(classifyCustomer(facts, asOf, config)).toEqual(classifyCustomer([...facts].reverse(), asOf, config));
  });
});

describe('preview, recalculation and history', () => {
  const customers = [
    { customerId: 'a', purchases: Array.from({ length: 5 }, (_, i) => buy(1 + i, '12.000')) },
    { customerId: 'b', purchases: [buy(3, '2.000')] },
    { customerId: 'c', purchases: [] },
    { customerId: 'd', purchases: [buy(400, '2.000'), buy(401, '2.000')] },
  ];
  it('distributes every customer into exactly one segment', () => {
    const dist = segmentDistribution(customers, asOf, config);
    expect(dist).toMatchObject({ champions: 1, new: 1, unclassified: 1, lost: 1 });
    expect(Object.values(dist).reduce((a, b) => a + b, 0)).toBe(customers.length);
  });
  it('refuses to preview with an invalid configuration', () => {
    expect(() => segmentDistribution(customers, asOf, { ...config, rules: [] })).toThrow(RfmConfigError);
  });
  it('reports only real segment changes, treating a new customer as coming from unclassified', () => {
    const prev = new Map([['a', 'loyal' as const], ['b', 'new' as const]]);
    const next = new Map([['a', 'champions' as const], ['b', 'new' as const], ['c', 'unclassified' as const], ['e', 'new' as const]]);
    expect(diffSegments(prev, next)).toEqual([
      { customerId: 'a', from: 'loyal', to: 'champions' },
      { customerId: 'e', from: 'unclassified', to: 'new' },
    ]);
  });
});
