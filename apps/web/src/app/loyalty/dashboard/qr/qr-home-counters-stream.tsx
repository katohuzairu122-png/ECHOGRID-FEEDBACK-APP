import type { CustomerRewardWalletDto } from '@echo-grid-feedback/shared-types';
import { customerApiFetch } from '@/lib/customer-api-client';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { QrHomeCounters } from './qr-home-counters';
import { qrHomeCounts, type QrHomeCounts } from './qr-home-counts';

/**
 * PERF-01: Stream wallet counters independently of the primary QR credential.
 * Slow loyalty aggregation must not hold back rendering the customer QR.
 * This remains per-customer, uncached, and uses the authoritative wallet.
 */
export async function QrHomeCountersStream() {
  const counts: QrHomeCounts | null = await customerApiFetch<CustomerRewardWalletDto>(
    '/loyalty/me/reward-wallet?offset=0',
    { cache: 'no-store' },
  )
    .then(qrHomeCounts)
    .catch((error: unknown) => {
      rethrowControlFlow(error);
      return null;
    });

  return <QrHomeCounters counts={counts} />;
}
