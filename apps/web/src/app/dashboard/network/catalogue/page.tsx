import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ApiError, apiFetch } from '@/lib/api-client';
import { saveCatalogueAction } from '@/lib/actions/b2b-catalogue';
import { getActiveBusiness } from '@/lib/business';
import { getMyAccess } from '@/lib/permissions';
import { managementGate } from '@/lib/workspace-guard';
import { BusinessContactConsent } from '../commercial-contact';
import { availability, classes, kinds, type Listing } from './catalogue-options';
import { SubmitButton } from '@/components/ui/submit-button';

const root = '/dashboard/network/catalogue';
const input = 'block w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900';
const button = 'rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm font-medium hover:bg-neutral-50 text-sm';
type Profile = { discoverable: boolean; classifications: string[]; version: number };
type Assets = { id: string; kind: string; status: string; filename?: string };
type Listings = { data: Listing[]; page: { hasMore: boolean } };
type T = Awaited<ReturnType<typeof getTranslations<'b2b.catalogue'>>>;

export default async function CommercialCataloguePage({ searchParams }: { searchParams: Promise<{ offset?: string; notice?: string }> }) {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const blocked = await managementGate();
  if (blocked) return blocked;
  const access = await getMyAccess();
  if (!access.permissions.has('b2b:view')) notFound();
  const canManage = access.permissions.has('b2b:manage');
  const t = await getTranslations('b2b.catalogue');
  const { offset: raw, notice } = await searchParams;
  const offset = raw && /^\d{1,5}$/.test(raw) ? Number(raw) : 0;
  let settings: Profile;
  let listings: Listings;
  try {
    [settings, listings] = await Promise.all([
      apiFetch<Profile>('/b2b/catalogue/profile', { businessId: business.id, cache: 'no-store' }),
      apiFetch<Listings>(`/b2b/catalogue/listings?offset=${offset}`, { businessId: business.id, cache: 'no-store' }),
    ]);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    return <main className="p-6"><p role="alert">{t('error')}</p><Link href={root}>{t('reload')}</Link></main>;
  }
  const assets = canManage ? await apiFetch<Assets[]>('/business-assets', { businessId: business.id })
    .then((rows) => rows.filter((asset) => asset.status === 'ready' && asset.kind === 'reward_image')).catch(() => null) : null;
  const info = notice === 'saved' || notice === 'error' || notice === 'profileRequired' || notice === 'versionConflict' ? notice : undefined;
  return <main className="mx-auto grid max-w-5xl gap-6 p-4 md:p-8">
    <nav className="flex flex-wrap gap-4 text-sm">
      <Link href="/dashboard/network/settings" className="underline">{t('back')}</Link>
      <Link href="/dashboard/network/catalogue/discover" className="underline">{t('discover')}</Link>
    </nav>
    <h1 className="text-3xl font-semibold">{t('title')}</h1>
    {info && <p role={info === 'saved' ? 'status' : 'alert'}>{t(info)}</p>}
    <section id="commercial-profile" className="grid gap-3 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
      <h2 className="text-xl font-semibold">{t('settings')}</h2>
      <p className="text-sm text-neutral-600">{t('settingsHelp')}</p>
      <Link href="/dashboard/profile/public" className="underline">{t('businessProfile')}</Link>
      {canManage ? <form action={saveCatalogueAction.bind(null, 'settings')} className="grid gap-3">
        <input type="hidden" name="version" value={settings.version} />
        <label className="flex gap-2"><input type="checkbox" name="discoverable" defaultChecked={settings.discoverable} />{t('discoverable')}</label>
        <fieldset>
          <legend>{t('classifications')}</legend>
          <div className="flex flex-wrap gap-3">{classes.map((value) => <label className="flex gap-2" key={value}>
            <input type="checkbox" name="classifications" value={value} defaultChecked={settings.classifications.includes(value)} />{t(`class.${value}`)}
          </label>)}</div>
        </fieldset>
        <SubmitButton className="w-fit rounded-md border border-neutral-300 bg-white px-4 py-2 text-sm font-medium hover:bg-neutral-50">{t('save')}</SubmitButton>
      </form> : <p>{settings.discoverable ? t('visible') : t('hidden')}</p>}
    </section>
    {canManage && <BusinessContactConsent businessId={business.id} />}
    {canManage && <details className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
      <summary className="font-semibold">{t('addListing')}</summary>
      <ListingForm t={t} assets={assets} />
    </details>}
    <section className="grid gap-3">
      <h2 className="text-xl font-semibold">{t('myListings')}</h2>
      {listings.data.length === 0 && <p>{t('empty')}</p>}
      {listings.data.map((listing) => <article key={listing.id} className="grid min-w-0 gap-3 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
        <h3 className="break-words font-semibold">{listing.name}</h3>
        <p className="text-sm">{t(`kind.${listing.kind}`)} · {t(`status.${listing.status}`)}</p>
        <p className="whitespace-pre-wrap break-words">{listing.description}</p>
        {canManage && <div className="flex flex-wrap gap-3">
          {['draft', 'withdrawn', 'rejected'].includes(listing.status) && <ListingAction t={t} listing={listing} action="submit" />}
          {['published', 'pending'].includes(listing.status) && <ListingAction t={t} listing={listing} action="withdraw" />}
          {['draft', 'withdrawn', 'rejected'].includes(listing.status) && <ListingAction t={t} listing={listing} action="archive" />}
        </div>}
        {canManage && ['draft', 'withdrawn', 'rejected', 'published'].includes(listing.status) && <details>
          <summary>{t('edit')}</summary>
          <ListingForm t={t} assets={assets} listing={listing} />
        </details>}
      </article>)}
    </section>
    <nav aria-label={t('page')} className="flex gap-4">
      {offset > 0 && <Link href={`${root}?offset=${Math.max(0, offset - 20)}`}>{t('previous')}</Link>}
      {listings.page.hasMore && <Link href={`${root}?offset=${offset + 20}`}>{t('next')}</Link>}
    </nav>
  </main>;
}

function ListingAction({ t, listing, action }: { t: T; listing: Listing; action: 'submit' | 'withdraw' | 'archive' }) {
  return <form action={saveCatalogueAction.bind(null, action)}>
    <input name="version" type="hidden" value={listing.version} />
    <input name="id" type="hidden" value={listing.id} />
    <SubmitButton className={button}>{t(action)}</SubmitButton>
  </form>;
}

function ListingForm({ t, listing, assets }: { t: T; listing?: Listing; assets: Assets[] | null }) {
  const hasSelectedImage = !listing?.imageAssetId || assets?.some((asset) => asset.id === listing.imageAssetId);
  return <form action={saveCatalogueAction.bind(null, listing ? 'edit' : 'new')} className="mt-3 grid gap-3 sm:grid-cols-2">
    {listing && <><input name="version" type="hidden" value={listing.version} /><input name="id" type="hidden" value={listing.id} /></>}
    <label>{t('name')}<input className={input} name="name" required maxLength={120} defaultValue={listing?.name} /></label>
    <label>{t('listingType')}<select className={input} name="kind" defaultValue={listing?.kind ?? 'product_sold'}>{kinds.map((k) => <option key={k} value={k}>{t(`kind.${k}`)}</option>)}</select></label>
    <label className="sm:col-span-2">{t('description')}<textarea className={input} name="description" required maxLength={2000} defaultValue={listing?.description} /></label>
    <label>{t('unit')}<input className={input} name="unit" maxLength={60} defaultValue={listing?.unit ?? ''} /></label>
    <label>{t('coverage')}<input className={input} name="coverage" maxLength={160} defaultValue={listing?.coverage ?? ''} /></label>
    <label>{t('availabilityLabel')}<select className={input} name="availability" defaultValue={listing?.availability ?? 'on_request'}>
      {availability.map((v) => <option key={v} value={v}>{t(`availability.${v}`)}</option>)}
    </select></label>
    {assets !== null ? <label>{t('image')}<select className={input} name="imageAssetId" defaultValue={hasSelectedImage ? (listing?.imageAssetId ?? '') : ''}>
      <option value="">{t('noImage')}</option>
      {assets.map((a) => <option value={a.id} key={a.id}>{a.filename || a.id.slice(0, 8)}</option>)}
    </select></label> : <input type="hidden" name="imageAssetId" value={listing?.imageAssetId ?? ''} />}
    <SubmitButton className="w-fit rounded-md border border-neutral-300 bg-white px-4 py-2 text-sm font-medium hover:bg-neutral-50">{t('save')}</SubmitButton>
  </form>;
}
