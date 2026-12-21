import type { CustomerRewardWalletDto } from '@echo-grid-feedback/shared-types';
import { customerApiFetch } from '@/lib/customer-api-client';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { classifyWalletFailure } from '@/lib/loyalty-wallet';
import { ApiError } from '@/lib/api-error';
import { LoyaltyWalletUnavailable } from '../wallet-view';
import { PageTutorial } from '@/components/guidance/page-tutorial';
import { CustomerActivation } from '@/components/guidance/customer-activation';
import { getCustomerToken } from '@/lib/customer-session';
import { guidanceScope } from '@/lib/guidance/scope';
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
    // An API error never produces an onboarding prompt. Only an empty wallet
    // opens automatically; returning customers can choose to join another business.
    const token = await getCustomerToken();
    const scope = token ? await guidanceScope('customer-session', token) : undefined;
    return <>{scope && offset === 0 && <CustomerActivation key={scope} scope={scope} automatic={wallet.businesses.length === 0 && !wallet.hasMore} />}{scope && <PageTutorial key={scope} topic="customerLoyalty" scope={scope} />}<div data-ugs-topic="customerLoyalty"><RewardWalletView wallet={wallet} tab={tab} offset={offset} /></div></>;
  } catch (error) {
    rethrowControlFlow(error);
    // A rolling web/API upgrade must show a retry, not pretend the customer has no rewards.
    if ((error instanceof ApiError && error.status === 404) || classifyWalletFailure(error) === 'unavailable') {
      return <LoyaltyWalletUnavailable />;
    }
    throw error;
  }
}
