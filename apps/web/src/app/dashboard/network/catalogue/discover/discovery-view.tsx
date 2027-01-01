import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { ApiError, apiFetch } from '@/lib/api-client';
import { getActiveBusiness } from '@/lib/business';
import { getMyAccess } from '@/lib/permissions';
import { publicMediaUrl } from '@/lib/public-media';
import { countryOptions } from '@/lib/countries';
import { managementGate } from '@/lib/workspace-guard';
import { InquiryForm } from '../../inquiry-form';
import { classes, kinds, type Listing } from '../catalogue-options';
const fields = ['q', 'kind', 'classification', 'country', 'city', 'categoryId', 'coverage', 'handle'] as const;
type Entry = Pick<Listing, 'id' | 'name' | 'kind'> & Partial<Pick<Listing, 'description' | 'unit' | 'coverage' | 'availability' | 'imageAssetId'>> & {
  handle: string;
  businessName: string;
  category: string | null;
};
type Search = { data: Entry[]; full: boolean; page: { hasMore: boolean } };

/** TSL-UX-B2B-R01A: the commercial catalogue search, shared by Discover's Materials and Services tabs (the legacy route) and the Materials & Procurement
 * route. `scope` limits the listing types offered and defaults the search to the first of them; the API still decides what a caller may see. */
export async function CommercialDiscovery({ searchParams, root = '/dashboard/network/catalogue/discover', scope, title }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>; root?: string; scope?: readonly string[]; title?: string;
}) {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const blocked = await managementGate();
  if (blocked) return blocked;
  const access = await getMyAccess();
  if (!access.permissions.has('b2b:view')) notFound();
  const [params, t, b] = await Promise.all([searchParams, getTranslations('b2b.catalogue'), getTranslations('b2b.dashboard')]);
  const query = new URLSearchParams();
  if (scope && typeof params.kind !== 'string') params.kind = scope[0]!;
  for (const k of fields) {
    const value = params[k];
    if (typeof value === 'string' && value.trim()) query.set(k, k === 'country' ? value.trim().toUpperCase() : value.trim());
  }
  const offset = typeof params.offset === 'string' && /^\d{1,5}$/.test(params.offset) ? Number(params.offset) : 0;
  const location = (n: number) => {
    const copy = new URLSearchParams(query);
    if (n > 0) copy.set('offset', String(n));
    return `${root}?${copy}`;
  };
  let result: Search | null = null;
  let notEnrolled = false;
  try {
    result = await apiFetch<Search>(`/b2b/catalogue/search?${new URLSearchParams([...query, ['offset', String(offset)]])}`,
      { businessId: business.id, cache: 'no-store' });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notEnrolled = true;
  }
  // TSL-UX-B2B-R01A: the workspace menu lists this destination for every b2b:view holder, so a business that has not joined the commercial
  // catalogue sees where to resolve it instead of a missing page. Nothing is read or shown beyond that.
  if (notEnrolled) {
    const st = await getTranslations('b2b.networkStatus');
    return <main className="mx-auto grid max-w-5xl gap-5 p-4 md:p-8">
      <h1 className="text-3xl font-semibold">{title ?? t('discover')}</h1>
      <p data-testid="network-not-enrolled">{st('state.participationRequired')} <Link href="/dashboard/network/settings" className="underline">{st('state.participationCta')}</Link></p>
    </main>;
  }
  const engagement = result?.full && access.permissions.has('b2b:message') && await apiFetch('/b2b/inquiries/preference', { businessId: business.id }).then(() => true, () => false);
  // B2B-ACTIVATION-01 (01E): the authoritative category catalogue (readable before enrollment), with the directory list as fallback.
  const categories = await apiFetch<{ data: { id: string; name: string }[] }>('/b2b/categories', { businessId: business.id })
    .then((response) => response.data)
    .catch(() => apiFetch<{ categories: { id: string; name: string }[] }>('/b2b/directory?limit=1', { businessId: business.id })
      .then((response) => response.categories).catch(() => []));
  const countries = countryOptions(await getLocale());
  const permitted = result?.full ? kinds : kinds.filter((kind) => !['material_required', 'product_required', 'procurement_opportunity'].includes(kind));
  const allowedKinds = scope ? permitted.filter((kind) => scope.includes(kind)) : permitted;
  return <main className="mx-auto grid max-w-5xl gap-5 p-4 md:p-8">
    {!scope && <nav className="flex flex-wrap gap-4 text-sm">
      <Link href="/dashboard/network" className="underline">{t('back')}</Link>
      <Link href="/dashboard/network/catalogue" className="underline">{t('title')}</Link>
    </nav>}
    <h1 className="text-3xl font-semibold">{title ?? t('discover')}</h1>
    {result?.full === false && <p>{b('commercialLocked')} <Link href="/dashboard/billing" className="underline">{b('upgradeGrowth')}</Link></p>}
    <form action={root} className="grid gap-3 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-3">
      {query.has('handle') && <input type="hidden" name="handle" value={query.get('handle') ?? ''} />}
      <label>{t('search')}<input className="block w-full rounded-md border border-neutral-300 bg-white p-2 text-sm text-neutral-900" name="q" maxLength={100} defaultValue={query.get('q') ?? ''} /></label>
      <label>{t('listingType')}<select className="block w-full rounded-md border border-neutral-300 bg-white p-2 text-sm text-neutral-900" name="kind" defaultValue={query.get('kind') ?? ''}>
        {!scope && <option value="">{t('all')}</option>}{allowedKinds.map((kind) => <option key={kind} value={kind}>{t(`kind.${kind}`)}</option>)}
      </select></label>
      <label>{t('classifications')}<select className="block w-full rounded-md border border-neutral-300 bg-white p-2 text-sm text-neutral-900" name="classification" defaultValue={query.get('classification') ?? ''}>
        <option value="">{t('all')}</option>{classes.map((classification) => <option key={classification} value={classification}>{t(`class.${classification}`)}</option>)}
      </select></label>
      <label>{t('category')}<select className="block w-full rounded-md border border-neutral-300 bg-white p-2 text-sm text-neutral-900" name="categoryId" defaultValue={query.get('categoryId') ?? ''}>
        <option value="">{t('all')}</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
      </select></label>
      <label>{t('country')}<input className="block w-full rounded-md border border-neutral-300 bg-white p-2 text-sm text-neutral-900" name="country" list="catalogue-country-options" autoComplete="country" maxLength={2} pattern="[A-Za-z]{2}" defaultValue={query.get('country') ?? ''} />
        <datalist id="catalogue-country-options">{countries.map((country) => <option key={country.code} value={country.code}>{country.name}</option>)}</datalist></label>
      <label>{t('city')}<input className="block w-full rounded-md border border-neutral-300 bg-white p-2 text-sm text-neutral-900" name="city" maxLength={80} defaultValue={query.get('city') ?? ''} /></label>
      {result?.full && <label>{t('coverage')}<input className="block w-full rounded-md border border-neutral-300 bg-white p-2 text-sm text-neutral-900" name="coverage" maxLength={80} defaultValue={query.get('coverage') ?? ''} /></label>}
      <button className="w-fit self-end rounded-md border border-neutral-300 bg-white px-4 py-2 text-sm font-medium hover:bg-neutral-50">{t('search')}</button>
    </form>
    {!result ? <p role="alert">{t('error')}</p> : result.data.length === 0 ? <p>{t('noResults')}</p> : <ul className="grid gap-4 sm:grid-cols-2">
      {result.data.map((entry) => {
        const src = result.full ? publicMediaUrl(entry.imageAssetId) : null;
        return <li key={entry.id} className="grid min-w-0 gap-2 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
          {src && <img src={src} alt="" width={96} height={96} loading="lazy" className="size-24 rounded object-cover" />}
          <h2 className="break-words font-semibold"><bdi>{entry.name}</bdi></h2>
          <Link href={`/dashboard/network/business/${entry.handle}`} className="underline"><bdi>{entry.businessName}</bdi></Link>
          <p className="text-sm">{t(`kind.${entry.kind}`)} {entry.category ? `· ${entry.category}` : ''}</p>
          {result.full && <>
            {entry.description && <p className="whitespace-pre-wrap break-words">{entry.description}</p>}
            {entry.unit && <p>{t('unit')}: <bdi>{entry.unit}</bdi></p>}
            {entry.coverage && <p>{t('coverage')}: <bdi>{entry.coverage}</bdi></p>}
            {entry.availability && <p>{t(`availability.${entry.availability}`)}</p>}
          </>}
          {engagement && <InquiryForm handle={entry.handle} listingId={entry.id} />}
        </li>;
      })}
    </ul>}
    <nav className="flex gap-3" aria-label={t('page')}>
      {offset > 0 && <Link href={location(Math.max(0, offset - 20))}>{t('previous')}</Link>}
      {result?.page.hasMore && <Link href={location(offset + 20)}>{t('next')}</Link>}
    </nav>
  </main>;
}
