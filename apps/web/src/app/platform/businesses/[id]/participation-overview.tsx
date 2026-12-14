import { getTranslations } from 'next-intl/server';
import { ApiError, apiFetch } from '@/lib/api-client';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui';

interface Overview { branches: number; members: number; verification: string; subscription: string | null; livePosts: number }

/** PCC-06: counts and states only. An unreachable overview hides the card rather than showing invented zeros. */
export async function ParticipationOverview({ businessId }: { businessId: string }) {
  const t = await getTranslations('platform.console.business');
  let o: Overview | null = null;
  try {
    o = await apiFetch<Overview>(`/platform/businesses/${businessId}/overview`, { cache: 'no-store' });
  } catch (error) {
    rethrowControlFlow(error);
    if (!(error instanceof ApiError)) throw error;
  }
  if (!o) return null;
  const rows: Array<[string, string]> = [
    [t('branches'), String(o.branches)], [t('members'), String(o.members)], [t('verification'), o.verification],
    [t('subscription'), o.subscription ?? t('none')], [t('livePosts'), String(o.livePosts)],
  ];
  return (
    <Card data-testid="business-participation">
      <CardHeader><CardTitle>{t('title')}</CardTitle></CardHeader>
      <CardContent className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
        {rows.map(([label, value]) => (<div key={label}><p className="text-xs font-medium text-neutral-500">{label}</p><p className="text-neutral-900">{value}</p></div>))}
      </CardContent>
    </Card>
  );
}
