import { getTranslations } from 'next-intl/server';
import { commercialGroups, loadOverview, OverviewPage, type CommercialData } from '../department-overview';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui';

export default async function CommercialOverviewPage() {
  const [data, t] = await Promise.all([loadOverview<CommercialData>('commercial'), getTranslations('platform.console.overview')]);
  return (
    <OverviewPage titleKey="commercial" groups={data ? commercialGroups(data) : null}>
      {data ? (
        <Card data-testid="group-byPlan">
          <CardHeader><CardTitle>{t('byPlan')}</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            {data.byPlan.map((p) => (<p key={p.key} className="flex justify-between gap-3"><span className="text-neutral-600">{p.name}</span><span className="font-semibold text-neutral-900">{p.subscriptions}</span></p>))}
          </CardContent>
        </Card>
      ) : null}
    </OverviewPage>
  );
}
