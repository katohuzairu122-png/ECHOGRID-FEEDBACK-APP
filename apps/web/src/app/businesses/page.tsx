import type { Metadata } from 'next';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { HomeLogoLink } from '@/components/brand';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';
import { publicApiFetch } from '@/lib/public-api-client';
import {
  directoryQuery, hasDirectoryFilters, parseDirectoryFilters, type DirectoryResult,
} from '@/lib/public-directory';

/** Built per request: the list comes from the API, which must not be called while the site is being built. */
export const dynamic = 'force-dynamic';

type SearchParams = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ searchParams }: SearchParams): Promise<Metadata> {
  const t = await getTranslations('landing.lp.directory');
  const filtered = hasDirectoryFilters(parseDirectoryFilters(await searchParams));
  return {
    // absolute: the catalogue title already carries the brand; the layout template would append it a second time.
    title: { absolute: t('metaTitle') },
    description: t('metaDescription'),
    alternates: { canonical: '/businesses' },
    openGraph: { title: t('metaTitle'), description: t('metaDescription'), type: 'website', url: '/businesses' },
    // Filter combinations are not separate pages: only the plain directory is indexed.
    robots: filtered ? { index: false, follow: true } : { index: true, follow: true },
  };
}

const hueOf = (handle: string) => [...handle].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 0);
const selectClass = 'min-h-11 w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900';

/**
 * BP-02: the customer-facing directory of published businesses. It reads ONLY the existing anonymous
 * `GET /public/businesses` (explicitly listed, approved, unsuspended profiles; public fields only) and links each card to the
 * existing public profile. Listing never enrols anyone: joining stays on the business's own QR plus the customer's consent.
 */
export default async function BusinessDirectoryPage({ searchParams }: SearchParams) {
  const filters = parseDirectoryFilters(await searchParams);
  const [t, locale] = await Promise.all([getTranslations('landing.lp.directory'), getLocale()]);

  let data: DirectoryResult | null = null;
  try {
    data = await publicApiFetch<DirectoryResult>(`/public/businesses?${directoryQuery(filters, locale)}`);
  } catch {
    data = null;
  }
  const regionNames = new Intl.DisplayNames([locale], { type: 'region' });
  const countryName = (code: string) => { try { return regionNames.of(code) ?? code; } catch { return code; } };
  const cities = data?.places.find((p) => p.countryCode === filters.country)?.cities ?? data?.places.flatMap((p) => p.cities) ?? [];

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-4xl flex-col gap-6 bg-neutral-50 px-4 py-8 sm:px-8">
      <HomeLogoLink iconSize={40} />
      <header>
        <h1 className="text-2xl font-semibold text-neutral-900">{t('title')}</h1>
        <p className="mt-2 text-sm text-neutral-600">{t('intro')}</p>
      </header>

      <form method="get" action="/businesses" role="search" className="grid gap-3 rounded-lg border border-neutral-200 bg-white p-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm font-medium text-neutral-800 sm:col-span-2">
          {t('searchLabel')}
          <input name="q" defaultValue={filters.q} placeholder={t('searchPlaceholder')} maxLength={80} className={selectClass} />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium text-neutral-800">
          {t('categoryLabel')}
          <select name="category" defaultValue={filters.category} className={selectClass}>
            <option value="">{t('allCategories')}</option>
            {(data?.categories ?? []).map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium text-neutral-800">
          {t('countryLabel')}
          <select name="country" defaultValue={filters.country} className={selectClass}>
            <option value="">{t('allCountries')}</option>
            {(data?.places ?? []).map((p) => <option key={p.countryCode} value={p.countryCode}>{countryName(p.countryCode)}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium text-neutral-800">
          {t('cityLabel')}
          <input name="city" list="directory-cities" defaultValue={filters.city} maxLength={80} className={selectClass} />
          <datalist id="directory-cities">{[...new Set(cities)].map((c) => <option key={c} value={c} />)}</datalist>
        </label>
        <div className="flex items-end gap-3">
          <button type="submit" className="inline-flex min-h-11 items-center rounded-md bg-brand-700 px-5 py-2.5 font-medium text-white hover:bg-brand-800">{t('submit')}</button>
          {hasDirectoryFilters(filters) ? <Link href="/businesses" className="text-sm font-medium text-brand-700 hover:underline">{t('reset')}</Link> : null}
        </div>
      </form>

      {data === null ? (
        <p role="alert" className="text-sm text-neutral-700">{t('loadError')}</p>
      ) : (
        <section aria-live="polite" aria-labelledby="directory-count">
          <h2 id="directory-count" className="text-sm font-semibold text-neutral-700">{t('count', { count: data.businesses.length })}</h2>
          {data.businesses.length === 0 ? <p className="mt-3 text-sm text-neutral-600">{t('empty')}</p> : (
            <ul className="mt-3 grid gap-4 sm:grid-cols-2" data-testid="directory-results">
              {data.businesses.map((b) => (
                <li key={b.handle}>
                  <Card className="h-full">
                    <CardHeader>
                      <div className="flex items-start gap-3">
                        <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-full text-lg font-semibold text-white" style={{ background: `hsl(${hueOf(b.handle)} 45% 38%)` }}>
                          {[...b.name][0]?.toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <CardTitle className="text-base">
                            <Link href={`/b/${b.handle}`} className="hover:underline">{b.name}</Link>
                          </CardTitle>
                          <CardDescription>{[b.category?.name, [b.city, b.countryCode ? countryName(b.countryCode) : null].filter(Boolean).join(', ')].filter(Boolean).join(' · ')}</CardDescription>
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-3">
                      {b.summary ? <p className="text-sm text-neutral-700">{b.summary}</p> : null}
                      <p className="flex flex-wrap gap-2 text-xs">
                        {b.verified ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-medium text-emerald-800">{t('verified')}</span> : null}
                        {b.joinable ? <span className="rounded-full bg-brand-50 px-2 py-0.5 font-medium text-brand-800">{t('joinable')}</span> : null}
                      </p>
                      <Link href={`/b/${b.handle}`} className="text-sm font-medium text-brand-700 hover:underline">{t('openProfile')}</Link>
                    </CardContent>
                  </Card>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      <p className="text-xs text-neutral-600">{t('joinNote')}</p>
      <p className="flex flex-wrap gap-4 text-sm">
        <Link href="/loyalty/dashboard" className="font-medium text-brand-700 hover:underline">{t('walletLink')}</Link>
        <Link href="/" className="font-medium text-brand-700 hover:underline">{t('back')}</Link>
      </p>
    </main>
  );
}
