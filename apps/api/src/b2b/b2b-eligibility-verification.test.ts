import { describe, expect, it, vi } from 'vitest';
import type { Database } from '../db/client';
import { B2bParticipationService } from './b2b-participation.service';
import {
  B2B_RESEARCH_INVITATION_CONSENT_VERSION,
  B2B_RESEARCH_RESPONSE_CONSENT_VERSION,
  B2bResearchService,
} from './b2b-research.service';

function unavailableDatabase() {
  return {
    transaction: vi.fn(),
    select: vi.fn(),
  } as unknown as Database;
}

describe('B2B eligibility verification gates', () => {
  it('blocks platform enrollment before opening a transaction', async () => {
    const db = unavailableDatabase();
    const service = new B2bParticipationService(db);

    await expect(
      service.enroll({
        businessId: 'business-a',
        consentingUserId: 'business-owner',
        platformAdminId: 'platform-admin',
        termsVersion: 'terms-v1',
        acceptanceRef: 'receipt-a',
      }),
    ).rejects.toMatchObject({ status: 503, code: 'B2B_VERIFICATION_UNAVAILABLE' });
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it('blocks research opt-in before opening a transaction', async () => {
    const db = unavailableDatabase();
    const service = new B2bResearchService(db);

    await expect(
      service.setPreference({
        businessId: 'business-a',
        actorUserId: 'business-owner',
        optedIn: true,
        consentVersion: B2B_RESEARCH_INVITATION_CONSENT_VERSION,
      }),
    ).rejects.toMatchObject({ status: 503, code: 'B2B_VERIFICATION_UNAVAILABLE' });
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it('blocks research request reads before querying survey or response data', async () => {
    const db = unavailableDatabase();
    const service = new B2bResearchService(db);

    await expect(service.listAvailableRequests({ businessId: 'business-a' })).rejects.toMatchObject({
      status: 503,
      code: 'B2B_VERIFICATION_UNAVAILABLE',
    });
    expect(db.select).not.toHaveBeenCalled();
  });

  it('blocks research response submission before opening a transaction', async () => {
    const db = unavailableDatabase();
    const service = new B2bResearchService(db);

    await expect(
      service.submitResponse({
        requestId: 'request-a',
        businessId: 'business-a',
        actorUserId: 'business-owner',
        consentVersion: B2B_RESEARCH_RESPONSE_CONSENT_VERSION,
        answers: {},
      }),
    ).rejects.toMatchObject({ status: 503, code: 'B2B_VERIFICATION_UNAVAILABLE' });
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it('blocks aggregate research report release before opening a transaction', async () => {
    const db = unavailableDatabase();
    const service = new B2bResearchService(db);

    await expect(
      service.releaseReport({
        requestId: 'request-a',
        actorUserId: 'platform-admin',
        env: {
          B2B_RESEARCH_PUBLICATION_ENABLED: 'true',
          B2B_RESEARCH_MIN_GROUP_SIZE: '10',
          B2B_RESEARCH_DISCLOSURE_POLICY_VERSION: 'privacy-v1',
        },
      }),
    ).rejects.toMatchObject({ status: 503, code: 'B2B_VERIFICATION_UNAVAILABLE' });
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it('keeps response withdrawal reachable for consent and answer erasure', async () => {
    const db = unavailableDatabase();
    vi.mocked(db.transaction).mockResolvedValue({ withdrawn: true } as never);
    const service = new B2bResearchService(db);

    await expect(
      service.withdrawResponse({
        requestId: 'request-a',
        businessId: 'business-a',
        actorUserId: 'business-owner',
      }),
    ).resolves.toEqual({ withdrawn: true });
    expect(db.transaction).toHaveBeenCalledOnce();
  });
});
