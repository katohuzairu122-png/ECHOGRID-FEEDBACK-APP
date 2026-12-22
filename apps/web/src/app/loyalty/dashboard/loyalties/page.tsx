import type { CustomerRewardWalletDto } from '@echo-grid-feedback/shared-types';
import { customerApiFetch } from '@/lib/customer-api-client';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { classifyWalletFailure } from '@/lib/loyalty-wallet';
import { ApiError } from '@/lib/api-error';
import { LoyaltyWalletUnavailable } from '../wallet-view';
import { GuidedActivation } from '@/components/guidance/guided-activation';
import { deriveCustomerActivation } from '@/lib/guidance/activation';
import { RewardWalletView, walletHref, walletTab } from './reward-wallet-view';

export const dynamic = 'force-dynamic';

export default async function CustomerLoyaltiesPage({
  searchParams,
}: { searchParams: Promise<{ filter?: string; offset?: string }> }) {
  const query = await searchParams;
  const tab = walletTab(query.filter);
  const offset = typeof query.offset === 'string' && /^\d{1,6}$/.test(query.offset) && Number(query.offset) <= 100_000
    ? Number(query.offset)
    : 0;

  try {
    const wallet = await customerApiFetch<CustomerRewardWalletDto>(
      `/loyalty/me/reward-wallet?offset=${offset}`, { cache: 'no-store' }, walletHref(tab, offset),
    );
    // UGS-01C: a customer with no membership yet is guided to find, join and open a card; a member is never asked to repeat it.
    const activation = deriveCustomerActivation(wallet.businesses.length);
    return (
      <>
        {activation.complete ? null : <GuidedActivation kind="customer" steps={activation.steps} complete={false} />}
        <RewardWalletView wallet={wallet} tab={tab} offset={offset} />
      </>
    );
  } catch (error) {
    rethrowControlFlow(error);
    // A rolling web/API upgrade must show a retry, not pretend the customer has no rewards.
    if ((error instanceof ApiError && error.status === 404) || classifyWalletFailure(error) === 'unavailable') {
      return <LoyaltyWalletUnavailable />;
    }
    throw error;
  }
}
