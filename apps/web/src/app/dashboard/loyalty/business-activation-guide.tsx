import type { ReactNode } from 'react';
import type { BranchDto, LoyaltyRewardDto } from '@echo-grid-feedback/shared-types';
import { apiFetch } from '@/lib/api-client';
import { canConfigureProgramme, getMyAccess } from '@/lib/permissions';
import { getCurrentUser } from '@/lib/platform';
import { isImpersonating } from '@/lib/session';
import { ActivationStatus } from '@/components/guidance/activation-status';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { BusinessActivation } from '@/components/guidance/business-activation';
import { guidanceScope } from '@/lib/guidance/scope';
import type { ProgrammesOverviewDto } from '@/lib/loyalty-programmes';

/**
 * UGS-01B: the step-by-step activation guide, shared by the places that land a business owner in Loyalty (the programme page and the accounts list).
 * Optional: it never makes an existing loyalty workspace unavailable. Its state is read from the backend here.
 */
export async function loadBusinessActivationGuide(business: NonNullable<Awaited<ReturnType<typeof import('@/lib/business').getActiveBusiness>>>, existingOverview?: ProgrammesOverviewDto): Promise<ReactNode> {
  let guide: ReactNode = null;
  if (canConfigureProgramme(await getMyAccess()) && !(await isImpersonating())) {
    try {
      const user = await getCurrentUser();
      const overview = existingOverview ?? await apiFetch<ProgrammesOverviewDto>('/loyalty/programmes', { businessId: business.id });
      if (user) {
        const active = overview.programmes.some((p) => p.status === 'active');
        const scope = await guidanceScope('business', user.id, business.id);
        const [rewards, branches] = active ? [[], []] : await Promise.all([
          apiFetch<LoyaltyRewardDto[]>('/loyalty/rewards', { businessId: business.id }),
          apiFetch<BranchDto[]>('/branches', { businessId: business.id }),
        ]);
        guide = (
          <>
            <ActivationStatus scope={scope} complete={active} />
            {/* Always mounted: it hides itself once a programme is active, but must survive the refresh that follows its own activation so the
                owner sees "Your loyalty programme is ready." (UGS-02). */}
            <BusinessActivation scope={scope} businessId={business.id} currency={business.defaultCurrency} overview={overview} rewards={rewards} branches={branches.filter((b) => b.status === 'active')} />
          </>
        );
      }
    } catch (error) { rethrowControlFlow(error); /* Existing workspace remains usable if the optional guide cannot load. */ }
  }

  return guide;
}
