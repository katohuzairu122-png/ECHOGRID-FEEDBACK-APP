import { getTranslations, getFormatter } from 'next-intl/server';
import { apiFetch, ApiError } from '@/lib/api-client';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';

interface Assessment {
  businessId: string;
  processing: 'blocked';
  verifiedExit: false;
  continuityEnabled: false;
  obligations: Record<string, number>;
  latestRequest: {status:string;requestedAt:string}|null;
}

/** Admin-only current closure obligation inventory. No action here can
 * change the business's status, approve an exit, or create a cohort. */
export async function ExitAssessment({ businessId }: {businessId:string}) {
  const [t,format] = await Promise.all([getTranslations('dashboard.closure'),getFormatter()]);
  let assessment:Assessment|null=null;
  try {
    const response=await apiFetch<Assessment>(`/platform/business-closure/business/${businessId}/assessment`,{cache:'no-store'});
    if(response.businessId===businessId&&response.processing==='blocked'&&response.verifiedExit===false&&response.continuityEnabled===false) assessment=response;
  } catch(error) {
    rethrowControlFlow(error);
    if(!(error instanceof ApiError))throw error;
  }
  const keys=['pendingRedemptions','customerPointBalances','customerPointsOutstanding','activeMemberships','openOrphanRewardClaims','activeSubscriptions','activeCashierSessions','staffMembers','publishedCommunityPosts','communityFollowers','activeSponsorships','unitsAwaitingCollection','openGovernanceCases'];
  return <Card data-testid="exit-assessment">
    <CardHeader>
      <CardTitle>{t('obligationsTitle')}</CardTitle>
      <CardDescription>{t('blockedTitle')}</CardDescription>
    </CardHeader>
    <CardContent className="space-y-4">
      {!assessment ? <p role="status">{t('loadFailed')}</p> : <>
        <p className="text-sm text-neutral-500">{t('blockers.CLOSURE_POLICY_NOT_APPROVED')}</p>
        {assessment.latestRequest?.status==='pending' && <p className="text-sm">{t('pendingTitle')} · {format.dateTime(new Date(assessment.latestRequest.requestedAt),'short')}</p>}
        <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
          {keys.map(key=><div key={key}><dt className="text-neutral-500">{t('obligations.'+key)}</dt><dd className="font-medium tabular-nums">{typeof assessment.obligations?.[key]==='number'?format.number(assessment.obligations[key]!):'—'}</dd></div>)}
        </dl>
      </>}
    </CardContent>
  </Card>;
}
