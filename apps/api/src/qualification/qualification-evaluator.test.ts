import { describe, expect, it } from 'vitest';
import type { Db } from '../db/client';
import { evaluateRuleForCustomer, type RuleVersionRow } from './qualification-evaluator';
import { hashSpec, parseQualificationSpec } from './qualification-spec';

const spec = parseQualificationSpec({ combinator: 'ANY', pathways: [{ metric: 'referral_attributed', threshold: 1 }] });
const rule: RuleVersionRow = {
  id: '22222222-2222-4222-8222-222222222222', ruleKey: 'synthetic_qualification', version: 1,
  participantType: 'customer', approvalState: 'approved', spec, specHash: hashSpec(spec),
  approvedAt: new Date(), approvedByUserId: '33333333-3333-4333-8333-333333333333', retiredAt: null,
  createdByUserId: '33333333-3333-4333-8333-333333333333', createdAt: new Date(),
};
// No live database: invalid rule input cannot authorize evidence evaluation.
const db = { select: () => ({ from: () => ({ where: () => ({ limit: async () => [] }) }) }) } as unknown as Db;

describe('shared qualification rule authority', () => {
  it.each(['draft', 'retired'] as const)('rejects a %s rule even if its caller selected it', async approvalState => {
    expect(await evaluateRuleForCustomer(db, 'synthetic', { ...rule, approvalState }, { consumerKind: 'badge' })).toBeNull();
  });
  it('rejects a business rule passed to the customer evaluator', async () => {
    expect(await evaluateRuleForCustomer(db, 'synthetic', { ...rule, participantType: 'business' }, { consumerKind: 'campaign' })).toBeNull();
  });
  it('rejects a stored digest that does not identify the actual rule', async () => {
    expect(await evaluateRuleForCustomer(db, 'synthetic', { ...rule, specHash: '0'.repeat(64) }, { consumerKind: 'badge' })).toBeNull();
  });
});
