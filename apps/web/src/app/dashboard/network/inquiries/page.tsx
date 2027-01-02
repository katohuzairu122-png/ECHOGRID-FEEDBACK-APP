import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { ApiError, apiFetch } from '@/lib/api-client';
import { saveInquiryPreference, updateInquiry } from '@/lib/actions/b2b-engagement';
import { getActiveBusiness } from '@/lib/business';
import { getMyAccess } from '@/lib/permissions';
import { publicMediaUrl } from '@/lib/public-media';
import { managementGate } from '@/lib/workspace-guard';
import { SubmitButton } from '@/components/ui/submit-button';

const root = '/dashboard/network/inquiries';
type Row = { id: string; kind: 'inquiry' | 'partnership'; status: 'open' | 'closed' | 'active'; direction: string; businessName: string;
  logoAssetId: string | null; preview: string | null; lastAt: string; unread: number; listingName: string | null };
type Inbox = { data: Row[]; page: { hasMore: boolean } };
type Exits = { data: { id: string; status: 'open' | 'closed' }[]; page: { hasMore: boolean } };

export default async function WholesaleInbox({ searchParams }: { searchParams: Promise<{ direction?: string; offset?: string; notice?: string }> }) {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const guard = await managementGate();
  if (guard) return guard;
  const access = await getMyAccess();
  if (!access.permissions.has('b2b:view')) notFound();
  const canManage = access.permissions.has('b2b:manage');
  const [params, t, b, fmt, nv] = await Promise.all([searchParams, getTranslations('b2b.engagement'), getTranslations('b2b.dashboard'), getFormatter(), getTranslations('b2b.nav')]);
  const direction = params.direction === 'incoming' || params.direction === 'outgoing' ? params.direction : 'all';
  const offset = params.offset && /^\d{1,5}$/.test(params.offset) ? Number(params.offset) : 0;
  const href = (page: number) => `${root}?direction=${direction}&offset=${page}`;
  const opts = { businessId: business.id, cache: 'no-store' as const };
  let preference;
  let notEnrolled = false;
  try { preference = await apiFetch<{ accepting: boolean }>('/b2b/inquiries/preference', opts); }
  catch (e) { if (e instanceof ApiError && e.status === 404) notEnrolled = true; }
  // TSL-UX-B2B-R01A: the workspace menu lists Inquiries for every b2b:view holder, so a business that has not joined the network sees the
  // restriction and where to resolve it, not a missing page. Nothing is read or shown beyond that.
  if (notEnrolled) {
    const st = await getTranslations('b2b.networkStatus');
    return <main className="mx-auto grid max-w-5xl gap-5 p-4 md:p-8">
      <h1 className="text-3xl font-semibold">{t('inbox')}</h1>
      <p data-testid="network-not-enrolled">{st('state.participationRequired')} <Link href="/dashboard/network/settings" className="underline">{st('state.participationCta')}</Link></p>
    </main>;
  }
  const accessState = await apiFetch<{ allowed: boolean }>('/b2b/commercial-access', opts).catch(() => null);
  const full = accessState?.allowed === true && access.permissions.has('b2b:message');
  const [data, exits] = await Promise.all([
    full ? apiFetch<Inbox>(`/b2b/inquiries/inbox?direction=${direction}&offset=${offset}`, opts).catch(() => null) : null,
    !full && canManage ? apiFetch<Exits>(`/b2b/inquiries/exits?offset=${offset}`, opts).catch(() => null) : null,
  ]);
  return <main className="mx-auto grid max-w-5xl gap-5 p-4 md:p-8">
    <h1 className="text-3xl font-semibold">{t('inbox')}</h1>
    {(params.notice === 'error' || params.notice === 'saved') && <p role={params.notice === 'error' ? 'alert' : 'status'}>{t(params.notice)}</p>}
    {accessState?.allowed === false && <p>{b('commercialLocked')} <Link href="/dashboard/billing" className="underline">{b('upgradeGrowth')}</Link></p>}
    {canManage && preference && (full || preference.accepting) && <section className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
      <h2 className="font-semibold">{t('preference')}</h2>
      <p>{t(preference.accepting ? 'accepting' : 'notAccepting')}</p>
      <form action={saveInquiryPreference.bind(null, !preference.accepting)} className="mt-2">
        <SubmitButton className="rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm font-medium hover:bg-neutral-50">{t(preference.accepting ? 'turnOff' : 'turnOn')}</SubmitButton>
      </form>
    </section>}
    {full && <nav className="flex flex-wrap gap-4" aria-label={t('conversationFilters')}>
      {(['all', 'incoming', 'outgoing'] as const).map((tab) => <Link key={tab} href={`${root}?direction=${tab}`} aria-current={tab === direction ? 'page' : undefined} className="underline">{t(tab)}</Link>)}
    </nav>}
    {full && !data && <p role="alert">{t('error')}</p>}
    {data && data.data.length === 0 && <p>{t('empty')}</p>}
    {data && <ul className="grid gap-3">
      {data.data.map((row) => {
        const logo = publicMediaUrl(row.logoAssetId);
        return <li key={`${row.kind}:${row.id}`} className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
          <Link href={row.kind === 'inquiry' ? `${root}/${row.id}` : `/dashboard/network/${row.id}`} prefetch={false} className="flex items-start gap-3">
            {logo && <img src={logo} alt="" width={40} height={40} loading="lazy" className="size-10 rounded-full object-contain" />}
            <div className="min-w-0 flex-1">
              <h2 className="break-words font-semibold"><bdi>{row.businessName}</bdi></h2>
              <p className="text-sm">{t(row.kind)} · {t(row.status)} · {fmt.dateTime(new Date(row.lastAt), 'shortDateTime')}</p>
              {row.listingName && <p className="break-words text-sm">{row.listingName}</p>}
              {row.preview && <p dir="auto" className="truncate text-start">{row.preview}</p>}
            </div>
            {row.unread > 0 && <span className="shrink-0 rounded-full border border-neutral-300 bg-neutral-100 px-2 text-xs">{t('unread', { count: row.unread })}</span>}
          </Link>
        </li>;
      })}
    </ul>}
    {exits && exits.data.length > 0 && <section className="grid gap-3 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
      <h2 className="font-semibold">{t('manageWithoutAccess')}</h2>
      {exits.data.map((row) => <div className="flex flex-wrap gap-2" key={row.id}>
        <span dir="ltr">{row.id.slice(0, 8)}</span><span>{t(row.status)}</span>
        {row.status === 'open' && <form action={updateInquiry.bind(null, row.id, 'close')}><SubmitButton confirmMessage={nv('confirm')} className="underline">{t('close')}</SubmitButton></form>}
        <Link href={`${root}/${row.id}`} prefetch={false} className="underline">{t('manage')}</Link>
      </div>)}
    </section>}
    <nav className="flex gap-4" aria-label={t('pages')}>
      {offset > 0 && <Link href={href(Math.max(0, offset - 20))}>{t('previous')}</Link>}
      {(data?.page.hasMore || exits?.page.hasMore) && <Link href={href(offset + 20)}>{t('next')}</Link>}
    </nav>
  </main>;
}
