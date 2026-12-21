import type { CustomerRewardWalletDto } from '@echo-grid-feedback/shared-types';
import { customerApiFetch } from '@/lib/customer-api-client';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { classifyWalletFailure } from '@/lib/loyalty-wallet';
import { ApiError } from '@/lib/api-error';
import { LoyaltyWalletUnavailable } from '../wallet-view';
import { ActivationStatus } from '@/components/guidance/activation-status';
import { CustomerActivation } from '@/components/guidance/customer-activation';
import { getCustomerToken } from '@/lib/customer-session';
import { customerSubject, guidanceScope } from '@/lib/guidance/scope';
import { RewardWalletView, walletHref, walletTab } from './reward-wallet-view';
import { businessQrTarget } from '@/lib/business-qr-target';

export const dynamic = 'force-dynamic';

export default async function CustomerLoyaltiesPage({
  searchParams,
}: { searchParams: Promise<{ filter?: string; offset?: string; join?: string }> }) {
  const query = await searchParams;
  const tab = walletTab(query.filter);
  const offset = typeof query.offset === 'string' && /^\d{1,6}$/.test(query.offset) && Number(query.offset) <= 100_000
    ? Number(query.offset)
    : 0;
  // UGS-02: a business's join link (?join=<token>) opens the guide with that business found. Only a well-formed business token is
  // passed on; the API verifies it like a scanned code, and joining still needs the customer's explicit consent.
  const joinTarget = typeof query.join === 'string' ? businessQrTarget(query.join) : null;
  const joinToken = joinTarget ? decodeURIComponent(joinTarget.slice('/loyalty/'.length)) : undefined;
  const loginNext = joinToken ? '/loyalty/dashboard/loyalties?join=' + encodeURIComponent(joinToken) : walletHref(tab, offset);

  try {
    const wallet = await customerApiFetch<CustomerRewardWalletDto>(
      `/loyalty/me/reward-wallet?offset=${offset}`, { cache: 'no-store' }, loginNext,
    );
    // An API error never produces an onboarding prompt. Only an empty wallet
    // opens automatically; returning customers can choose to join another business.
    const subject = customerSubject(await getCustomerToken());
    const scope = subject ? await guidanceScope('customer', subject) : undefined;
    const member = wallet.businesses.length > 0 || wallet.hasMore || offset > 0;
    return (
      <>
        {scope && offset === 0 && <ActivationStatus scope={scope} complete={member} />}
        {scope && offset === 0 && <CustomerActivation scope={scope} automatic={!member} joinToken={joinToken} />}
        <div data-guide="loyalty-wallet"><RewardWalletView wallet={wallet} tab={tab} offset={offset} /></div>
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
