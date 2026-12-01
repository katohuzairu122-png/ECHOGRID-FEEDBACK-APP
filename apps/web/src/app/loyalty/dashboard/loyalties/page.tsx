import type { BusinessPublicDto, LoyaltyAccountDto } from '@echo-grid-feedback/shared-types';
import { customerApiFetch } from '@/lib/customer-api-client';
import { publicApiFetch } from '@/lib/public-api-client';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { classifyWalletFailure, resolveWalletEntries } from '@/lib/loyalty-wallet';
import { LoyaltyWalletUnavailable, LoyaltyWalletView } from '../wallet-view';

export const dynamic = 'force-dynamic';

/** Customer-owned membership wallet. Each business remains a separate account. */
export default async function CustomerLoyaltiesPage() {
  let accounts: LoyaltyAccountDto[];
  try {
    accounts = await customerApiFetch<LoyaltyAccountDto[]>('/loyalty/me/accounts', {
      cache: 'no-store',
    });
  } catch (error) {
    rethrowControlFlow(error);
    if (classifyWalletFailure(error) === 'unavailable') return <LoyaltyWalletUnavailable />;
    throw error;
  }

  const entries = await resolveWalletEntries(accounts, async (businessId) => {
    const business = await publicApiFetch<BusinessPublicDto>(
      `/businesses/${encodeURIComponent(businessId)}/public`,
    );
    return business.name;
  });

  return <LoyaltyWalletView entries={entries} />;
}
