import { describe, expect, it, vi } from 'vitest';
import { verificationDb } from './b2b-verification.test';
import { B2bParticipationService } from './b2b-participation.service';
import {
  B2B_RESEARCH_INVITATION_CONSENT_VERSION,
  B2B_RESEARCH_RESPONSE_CONSENT_VERSION,
  B2bResearchService,
} from './b2b-research.service';

const REFUSED = { status: 403, code: 'B2B_VERIFICATION_REQUIRED' };

describe('B2B eligibility verification gates', () => {
  it('blocks platform enrollment of an unverified business before opening a transaction', async () => {
    const db = verificationDb('pending');
    await expect(
      new B2bParticipationService(db).enroll({ businessId: 'business-a', consentingUserId: 'business-owner', platformAdminId: 'platform-admin', termsVersion: 'terms-v1', acceptanceRef: 'receipt-a' }),
    ).rejects.toMatchObject(REFUSED);
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it('blocks research opt-in before opening a transaction', async () => {
    const db = verificationDb('revoked');
    await expect(
      new B2bResearchService(db).setPreference({ businessId: 'business-a', actorUserId: 'business-owner', optedIn: true, consentVersion: B2B_RESEARCH_INVITATION_CONSENT_VERSION }),
    ).rejects.toMatchObject(REFUSED);
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it('blocks research request reads before querying survey or response data', async () => {
    const db = verificationDb('restricted');
    await expect(new B2bResearchService(db).listAvailableRequests({ businessId: 'business-a' })).rejects.toMatchObject(REFUSED);
    expect(db.select).toHaveBeenCalledTimes(1); // only the verification lookup ran
  });

  it('blocks research response submission before opening a transaction', async () => {
    const db = verificationDb('under_review');
    await expect(
      new B2bResearchService(db).submitResponse({ requestId: 'request-a', businessId: 'business-a', actorUserId: 'business-owner', consentVersion: B2B_RESEARCH_RESPONSE_CONSENT_VERSION, answers: {} }),
    ).rejects.toMatchObject(REFUSED);
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it('keeps the 503 unavailable answer where the verification tables are missing', async () => {
    const db = verificationDb('missing-table');
    await expect(
      new B2bParticipationService(db).enroll({ businessId: 'business-a', consentingUserId: 'u', platformAdminId: 'p', termsVersion: 't', acceptanceRef: 'r' }),
    ).rejects.toMatchObject({ status: 503, code: 'B2B_VERIFICATION_UNAVAILABLE' });
  });

  it('keeps response withdrawal reachable for consent and answer erasure', async () => {
    const db = verificationDb('revoked');
    vi.mocked(db.transaction).mockResolvedValue({ withdrawn: true } as never);
    await expect(new B2bResearchService(db).withdrawResponse({ requestId: 'request-a', businessId: 'business-a', actorUserId: 'business-owner' })).resolves.toEqual({ withdrawn: true });
    expect(db.transaction).toHaveBeenCalledOnce();
  });
});
