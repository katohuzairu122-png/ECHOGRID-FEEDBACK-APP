import { describe, expect, it } from 'vitest';
import { accountReportSchema, reviewAccountReportSchema } from './account-report.service';

const valid = { requestId: '11111111-1111-4111-8111-111111111111', reasonCode: 'fraud_or_scam', reason: 'Review the recorded purchase.' };
describe('LOY-CAM-01DE report contract', () => {
  it('accepts a documented reason and an optional typed evidence reference', () => {
    expect(accountReportSchema.safeParse(valid).success).toBe(true);
    expect(accountReportSchema.safeParse({ ...valid, purchaseEventId: valid.requestId }).success).toBe(true);
  });
  it.each([{ reason: ' ' }, { reason: 'x'.repeat(301) }, { reasonCode: 'unknown' }, { purchaseEventId: 'arbitrary URL' }, { businessId: valid.requestId }, { customerId: valid.requestId }, { status: 'banned' }, { action: 'suspend' }])('rejects invalid or privileged fields: %j', patch => {
    expect(accountReportSchema.safeParse({ ...valid, ...patch }).success).toBe(false);
  });
  it('allows only evidence review outcomes, not sanctions, and requires a reason', () => {
    expect(reviewAccountReportSchema.safeParse({ outcome: 'reviewed', reason: 'Evidence examined' }).success).toBe(true);
    expect(reviewAccountReportSchema.safeParse({ outcome: 'dismissed', reason: 'Insufficient evidence' }).success).toBe(true);
    expect(reviewAccountReportSchema.safeParse({ outcome: 'ban', reason: 'Evidence examined' }).success).toBe(false);
    expect(reviewAccountReportSchema.safeParse({ outcome: 'reviewed', reason: '' }).success).toBe(false);
    expect(reviewAccountReportSchema.safeParse({ outcome: 'reviewed', reason: 'ok', customerId: valid.requestId }).success).toBe(false);
  });
});
