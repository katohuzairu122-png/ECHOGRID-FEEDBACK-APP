import { describe, expect, it, vi } from 'vitest';
import type { Database } from '../db/client';
import { CommunityPointAdminAdjustmentService } from './community-point-admin-adjustment.service';
import { CommunityPointAwardService } from './community-point-award.service';
import { isCommunityPointIssuanceEnabled } from './community-point-issuance';

/** HFR-11-R03: with issuance closed, nothing reaches the database (no decision, no ledger row, no pending award executed). */
const untouchedDb = () => {
  const transaction = vi.fn(() => { throw new Error('the database must not be touched while issuance is closed'); });
  const execute = vi.fn();
  return { db: { transaction, execute, query: new Proxy({}, { get: () => { throw new Error('query must not be used'); } }) } as unknown as Database, transaction, execute };
};

describe('Community Point issuance control', () => {
  it('is closed unless the exact string "true"', () => {
    expect(isCommunityPointIssuanceEnabled(undefined)).toBe(false);
    expect(isCommunityPointIssuanceEnabled({})).toBe(false);
    for (const v of ['TRUE', '1', 'yes', ' true', 'false']) expect(isCommunityPointIssuanceEnabled({ COMMUNITY_POINT_ISSUANCE_ENABLED: v })).toBe(false);
    expect(isCommunityPointIssuanceEnabled({ COMMUNITY_POINT_ISSUANCE_ENABLED: 'true' })).toBe(true);
  });

  it('HFR-12G: permanently closed in every deployed environment, whatever the control says', () => {
    for (const environment of ['staging', 'production', 'preview', 'anything-else', '']) {
      expect(isCommunityPointIssuanceEnabled({ COMMUNITY_POINT_ISSUANCE_ENABLED: 'true', ENVIRONMENT: environment })).toBe(false);
    }
    // Only an unset environment (tests of the mechanism) or local development honours the control.
    expect(isCommunityPointIssuanceEnabled({ COMMUNITY_POINT_ISSUANCE_ENABLED: 'true', ENVIRONMENT: 'development' })).toBe(true);
    expect(isCommunityPointIssuanceEnabled({ ENVIRONMENT: 'development' })).toBe(false);
  });

  it('a survey completion issues nothing and records nothing', async () => {
    const { db, transaction } = untouchedDb();
    await expect(new CommunityPointAwardService(db).evaluateSurveyCompletion('completion-1')).rejects.toMatchObject({ code: 'COMMUNITY_POINT_ISSUANCE_CLOSED', status: 409 });
    expect(transaction).not.toHaveBeenCalled();
  });

  it('pending awards are not executed and are left exactly as they are', async () => {
    const { db, transaction, execute } = untouchedDb();
    await expect(new CommunityPointAwardService(db, { COMMUNITY_POINT_ISSUANCE_ENABLED: 'false' }).reevaluatePendingMembership('customer-1')).resolves.toEqual([]);
    expect(transaction).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
  });

  it('a positive adjustment is refused; a negative one (reconciliation) is allowed past the gate', async () => {
    const { db, transaction } = untouchedDb();
    const audit = { actorUserId: 'u', ipAddress: null, userAgent: null };
    const input = { points: 5, reason: 'x', idempotencyKey: 'k' } as never;
    await expect(new CommunityPointAdminAdjustmentService(db).adjust('c', input, audit)).rejects.toMatchObject({ code: 'COMMUNITY_POINT_ISSUANCE_CLOSED' });
    expect(transaction).not.toHaveBeenCalled();
    // A negative adjustment passes the gate and proceeds into the ledger transaction (which this stub then refuses).
    await expect(new CommunityPointAdminAdjustmentService(db).adjust('c', { points: -5, reason: 'x', idempotencyKey: 'k' } as never, audit)).rejects.toThrow('the database must not be touched');
    expect(transaction).toHaveBeenCalledTimes(1);
  });
});
