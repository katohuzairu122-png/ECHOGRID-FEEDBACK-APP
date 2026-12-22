import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { countryOptions } from '@/lib/countries';
import { DISCOVERY_CUSTOMER_MODES, getCustomerDiscovery, normalizeDiscoveryMode } from '@/lib/discovery';
import { PreferencesForm } from './preferences-form';
import { DiscoveryProfileLink } from './profile-link';

const PAGE = '/loyalty/dashboard/discover';

/**
 * Tentaship Shuffle (non-prize business discovery). Server-rendered; disabled by default (a generic 404 from the API is shown as "not available yet").
 * There is no prize, entry, draw or winner anywhere on this page, and no business can pay for its position.
 */
/** UGS-02: when discovery is unavailable or finds nothing, point new customers to the join guide instead of a dead end. */
function JoinFallback({ title, hint }: { title: string; hint: string }) {
  return (
    <CardContent className="grid gap-2">
      <p className="text-sm text-neutral-800">{hint}</p>
      <Link href="/loyalty/dashboard/loyalties?guide=activation" data-testid="discover-join-fallback"
        className="inline-flex min-h-11 w-fit items-center rounded-md border border-brand-600 bg-brand-50 px-4 text-sm font-medium text-brand-800">{title}</Link>
    </CardContent>
  );
}

export default async function DiscoverPage({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  const mode = normalizeDiscoveryMode((await searchParams).mode);
  const [t, s, guide, locale] = await Promise.all([getTranslations('common.discovery.customer'), getTranslations('common.discovery.shared'), getTranslations('loyalty.guidance.discover'), getLocale()]);
  const fallback = <JoinFallback title={guide('join')} hint={guide('joinHint')} />;
  let data;
  try { data = await getCustomerDiscovery(mode, locale); } catch (error) {
    rethrowControlFlow(error);
    return (
      <Card><CardHeader><CardTitle>{s('loadErrorTitle')}</CardTitle><CardDescription>{s('loadErrorBody')}</CardDescription></CardHeader></Card>
    );
  }
  if (data.state === 'unavailable') {
    return (
      <Card><CardHeader><CardTitle>{s('unavailableTitle')}</CardTitle><CardDescription>{s('unavailableBody')}</CardDescription></CardHeader>{fallback}</Card>
    );
  }
  const needsCountry = mode === 'local' && !data.preferences.countryCode;
  return (
    <div className="grid min-w-0 gap-6">
      <header className="grid gap-2">
        <h1 className="text-2xl font-semibold text-neutral-900">{t('title')}</h1>
        <p className="text-sm text-neutral-700">{t('intro')}</p>
      </header>
      <nav aria-label={t('modesLabel')} className="flex min-w-0 flex-wrap gap-2">
        {DISCOVERY_CUSTOMER_MODES.map((m) => (
          <Link key={m} href={`${PAGE}?mode=${m}`} aria-current={m === mode ? 'page' : undefined}
            className={`inline-flex min-h-11 items-center rounded-md border px-4 text-sm font-medium ${m === mode ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-neutral-300 bg-white text-neutral-900'}`}>
            {t(`modes.${m}`)}
          </Link>
        ))}
      </nav>
      {needsCountry ? (
        <Card><CardHeader><CardTitle>{t('needsCountryTitle')}</CardTitle><CardDescription>{t('needsCountryBody')}</CardDescription></CardHeader></Card>
      ) : data.items.length === 0 ? (
        <Card><CardHeader><CardTitle>{t('emptyTitle')}</CardTitle><CardDescription>{t('emptyBody')}</CardDescription></CardHeader>{fallback}</Card>
      ) : (
        <ul className="grid min-w-0 gap-3 sm:grid-cols-2" data-testid="discover-list">
          {data.items.map((item) => (
            <li key={item.profileHandle} className="min-w-0">
              <Card className="h-full">
                <CardHeader>
                  <CardTitle className="break-words">{item.displayName}</CardTitle>
                  {item.categoryName ? <CardDescription className="break-words">{item.categoryName}</CardDescription> : null}
                </CardHeader>
                <CardContent className="grid min-w-0 gap-2">
                  {item.summary ? <p className="break-words text-sm text-neutral-800">{item.summary}</p> : null}
                  <p className="text-xs text-neutral-700">
                    <span className="font-medium">{t('whyShown')}</span>{' '}
                    {item.reasons.map((r) => t(`reasons.${r}`)).join(' · ')}
                  </p>
                  <DiscoveryProfileLink handle={item.profileHandle} exposureId={item.exposureId} label={s('viewProfile')} ariaLabel={s('viewProfileFor', { name: item.displayName })} />
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
      <Card>
        <CardHeader><CardTitle>{t('prefs.title')}</CardTitle></CardHeader>
        <CardContent><PreferencesForm preferences={data.preferences} categories={data.categories} countries={countryOptions(locale)} /></CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>{t('howTitle')}</CardTitle></CardHeader>
        <CardContent className="grid gap-2 text-sm text-neutral-800"><p>{t('howBody')}</p><p>{t('howFairness')}</p></CardContent>
      </Card>
    </div>
  );
}
