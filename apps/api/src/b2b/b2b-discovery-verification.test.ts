import { describe, expect, it, vi } from 'vitest';
import { B2bDiscoveryService } from './b2b-discovery.service';
import { B2bNetworkService } from './b2b-network.service';
import { verificationDb } from './b2b-verification.test';

const REFUSED = { status: 403, code: 'B2B_VERIFICATION_REQUIRED' };

describe('B2B directory verification boundary (new activity needs verification)', () => {
  it('blocks directory search for an unverified caller before reading any profile', async () => {
    const db = verificationDb('pending');
    await expect(new B2bDiscoveryService(db).search({ businessId: 'business-a', limit: 25, offset: 0 })).rejects.toMatchObject(REFUSED);
    expect(db.select).toHaveBeenCalledTimes(1);
  });

  it('blocks profile reads for an unverified caller before resolving a handle', async () => {
    const db = verificationDb('rejected');
    await expect(new B2bDiscoveryService(db).profile({ businessId: 'business-a', handle: 'target-business' })).rejects.toMatchObject(REFUSED);
    expect(db.select).toHaveBeenCalledTimes(1);
  });

  it('blocks a new partnership request when either side is not verified', async () => {
    const requester = verificationDb('revoked');
    await expect(new B2bNetworkService(requester).createRequest({ requesterBusinessId: 'a', targetBusinessId: 'b', actorUserId: 'u', idempotencyKey: 'k', reason: 'hello' })).rejects.toMatchObject(REFUSED);
    expect(requester.transaction).not.toHaveBeenCalled();
  });

  it('blocks accepting a partnership request for an unverified business, but not rejecting it', async () => {
    const db = verificationDb('restricted');
    await expect(new B2bNetworkService(db).respond({ businessId: 'a', actorUserId: 'u', requestId: 'r', outcome: 'accepted' })).rejects.toMatchObject(REFUSED);
    vi.mocked(db.transaction).mockResolvedValue({ request: { id: 'r' }, notify: [] } as never);
    await new B2bNetworkService(db).respond({ businessId: 'a', actorUserId: 'u', requestId: 'r', outcome: 'rejected' }).catch(() => undefined);
    expect(db.transaction).toHaveBeenCalled(); // the reject path reached the database: it is not gated
  });
});

describe('historical records stay readable after verification is lost', () => {
  it('does not consult verification for request and partnership lists', async () => {
    const db = verificationDb('revoked');
    vi.mocked(db.transaction).mockResolvedValue([] as never);
    const net = new B2bNetworkService(db);
    await net.listRequests('business-a', 'incoming', { limit: 25, offset: 0 });
    await net.listPartnerships('business-a', { limit: 25, offset: 0 });
    expect(db.select).not.toHaveBeenCalled(); // no verification lookup happened
    expect(db.transaction).toHaveBeenCalledTimes(2);
  });
});
