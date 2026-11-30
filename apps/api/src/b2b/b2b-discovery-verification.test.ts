import { describe, expect, it, vi } from 'vitest';
import type { Database } from '../db/client';
import { B2bDiscoveryService } from './b2b-discovery.service';
import { B2bActivitiesService } from './b2b-activities.service';
import { B2bNetworkService } from './b2b-network.service';

describe('B2B directory verification boundary', () => {
  it('blocks directory search before reading profiles when verification is unavailable', async () => {
    const select = vi.fn();
    const service = new B2bDiscoveryService({ select } as unknown as Database);

    await expect(
      service.search({ businessId: 'business-a', limit: 25, offset: 0 }),
    ).rejects.toMatchObject({ status: 503, code: 'B2B_VERIFICATION_UNAVAILABLE' });
    expect(select).not.toHaveBeenCalled();
  });

  it('blocks profile reads before resolving a handle when verification is unavailable', async () => {
    const select = vi.fn();
    const service = new B2bDiscoveryService({ select } as unknown as Database);

    await expect(
      service.profile({ businessId: 'business-a', handle: 'target-business' }),
    ).rejects.toMatchObject({ status: 503, code: 'B2B_VERIFICATION_UNAVAILABLE' });
    expect(select).not.toHaveBeenCalled();
  });

  it('blocks request-list reads before opening a transaction when verification is unavailable', async () => {
    const transaction = vi.fn();
    const service = new B2bNetworkService({ transaction } as unknown as Database);

    await expect(
      service.listRequests('business-a', 'incoming', { limit: 25, offset: 0 }),
    ).rejects.toMatchObject({ status: 503, code: 'B2B_VERIFICATION_UNAVAILABLE' });
    expect(transaction).not.toHaveBeenCalled();
  });

  it('blocks partnership-list reads before opening a transaction when verification is unavailable', async () => {
    const transaction = vi.fn();
    const service = new B2bNetworkService({ transaction } as unknown as Database);

    await expect(
      service.listPartnerships('business-a', { limit: 25, offset: 0 }),
    ).rejects.toMatchObject({ status: 503, code: 'B2B_VERIFICATION_UNAVAILABLE' });
    expect(transaction).not.toHaveBeenCalled();
  });

  it('blocks unread partnership activity counts before opening a transaction', async () => {
    const transaction = vi.fn();
    const service = new B2bActivitiesService({ transaction } as unknown as Database);

    await expect(service.unreadMessageCounts('business-a', 'user-a')).rejects.toMatchObject({
      status: 503,
      code: 'B2B_VERIFICATION_UNAVAILABLE',
    });
    expect(transaction).not.toHaveBeenCalled();
  });

  it('blocks partnership notifications before querying business activity', async () => {
    const select = vi.fn();
    const service = new B2bActivitiesService({ select } as unknown as Database);

    await expect(service.listNotifications('business-a', 'user-a', 25)).rejects.toMatchObject({
      status: 503,
      code: 'B2B_VERIFICATION_UNAVAILABLE',
    });
    expect(select).not.toHaveBeenCalled();
  });
});
