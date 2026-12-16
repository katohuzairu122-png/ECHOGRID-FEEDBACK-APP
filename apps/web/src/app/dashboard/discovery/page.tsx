import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';
import { getActiveBusiness } from '@/lib/business';
import { getBusinessDiscovery, getBusinessDiscoveryAnalytics, normalizeAnalyticsRange } from '@/lib/discovery';
import { AnalyticsPanel } from './analytics-panel';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { managementGate } from '@/lib/workspace-guard';
import { ParticipationForm } from './participation-form';

/**
 * Tentaship Shuffle, business side: explicit consent to be suggested to customers, and the B2B discovery list. Participation is free and never affects
 * ranking position. Disabled by default: the API answers a generic 404 until the Owner activates the control.
 */
export default async function BusinessDiscoveryPage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const range = normalizeAnalyticsRange((await searchParams).range);
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const blocked = await managementGate();
  if (blocked) return blocked;
  const [t, s, locale, format] = await Promise.all([getTranslations('common.discovery.business'), getTranslations('common.discovery.shared'), getLocale(), getFormatter()]);
  let data;
  try { data = await getBusinessDiscovery(business.id, locale); } catch (error) {
    rethrowControlFlow(error);
    return <Card><CardHeader><CardTitle>{s('loadErrorTitle')}</CardTitle><CardDescription>{s('loadErrorBody')}</CardDescription></CardHeader></Card>;
  }
  if (data.state !== 'ready') {
    return <Card><CardHeader><CardTitle>{data.state === 'forbidden' ? t('forbiddenTitle') : s('unavailableTitle')}</CardTitle><CardDescription>{data.state === 'forbidden' ? t('forbiddenBody') : s('unavailableBody')}</CardDescription></CardHeader></Card>;
  }
  const { participation, b2b } = data;
  let results = null;
  if (participation.status === 'participating') {
    try { results = await getBusinessDiscoveryAnalytics(business.id, range); } catch (error) { rethrowControlFlow(error); }
  }
  const participating = participation.status === 'participating';
  return (
    <div className="grid min-w-0 gap-6">
      <header className="grid gap-2">
        <h1 className="text-2xl font-semibold text-neutral-900">{t('title')}</h1>
        <p className="text-sm text-neutral-700">{t('intro')}</p>
      </header>
      <Card>
        <CardHeader>
          <CardTitle>{t('statusTitle')}</CardTitle>
          <CardDescription>
            {t(`status.${participation.status}`)}
            {participating && participation.consentedAt ? ` · ${t('since', { date: format.dateTime(new Date(participation.consentedAt), 'short') })}` : ''}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid min-w-0 gap-4">
          {!participating && !participation.eligible ? (
            <div role="note" className="grid gap-1 text-sm text-neutral-900">
              <p className="font-medium">{t('notEligible')}</p>
              <ul className="list-disc ps-5">{participation.problems.map((p) => <li key={p}>{t(`problems.${p}`)}</li>)}</ul>
            </div>
          ) : null}
          {!participating ? (
            <div className="grid gap-2 text-sm text-neutral-800">
              <h2 className="font-medium text-neutral-900">{t('disclosureTitle')}</h2>
              <p>{t('disclosureBody')}</p>
              <p>{t('noPaidRanking')}</p>
            </div>
          ) : null}
          <ParticipationForm participating={participating} eligible={participation.eligible} />
        </CardContent>
      </Card>
      {results?.state === 'ready' ? <AnalyticsPanel analytics={results.analytics} advancedLocked={results.advancedLocked} range={range} /> : null}
      {participating ? (
        <Card>
          <CardHeader><CardTitle>{t('b2bTitle')}</CardTitle><CardDescription>{t('b2bIntro')}</CardDescription></CardHeader>
          <CardContent>
            {b2b.length === 0 ? <p className="text-sm text-neutral-800">{t('b2bEmpty')}</p> : (
              <ul className="grid min-w-0 gap-3 sm:grid-cols-2" data-testid="b2b-discovery-list">
                {b2b.map((item) => (
                  <li key={item.profileHandle} className="min-w-0 rounded-md border border-neutral-300 p-3">
                    <p className="break-words font-medium text-neutral-900">{item.displayName}</p>
                    {item.categoryName ? <p className="break-words text-sm text-neutral-700">{item.categoryName}</p> : null}
                    {item.summary ? <p className="mt-1 break-words text-sm text-neutral-800">{item.summary}</p> : null}
                    <Link href={`/b/${item.profileHandle}`} aria-label={s('viewProfileFor', { name: item.displayName })} className="mt-1 inline-flex min-h-11 items-center text-sm font-medium text-brand-700 underline">{s('viewProfile')}</Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
