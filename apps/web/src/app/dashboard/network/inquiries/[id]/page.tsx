import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { ApiError, apiFetch } from '@/lib/api-client';
import { updateInquiry } from '@/lib/actions/b2b-engagement';
import { getActiveBusiness } from '@/lib/business';
import { getMyAccess } from '@/lib/permissions';
import { managementGate } from '@/lib/workspace-guard';
import { CommercialContactCard } from '../../commercial-contact';
import { InquiryRead } from './inquiry-read';
import { SubmitButton } from '@/components/ui/submit-button';

const root = '/dashboard/network/inquiries';
type Thread = { id: string; status: 'open' | 'closed'; peerName: string | null; peerHandle: string | null;
  data: { id: string; body: string; sender: 'own' | 'peer'; createdAt: string }[]; page: { hasMore: boolean } };

export default async function InquiryPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ offset?: string; notice?: string }> }) {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const guard = await managementGate();
  if (guard) return guard;
  const access = await getMyAccess();
  if (!access.permissions.has('b2b:view')) notFound();
  const [{ id }, query, t, b, fmt, nv] = await Promise.all([params, searchParams, getTranslations('b2b.engagement'), getTranslations('b2b.dashboard'), getFormatter(), getTranslations('b2b.nav')]);
  if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)) notFound();
  const offset = query.offset && /^\d{1,5}$/.test(query.offset) ? Number(query.offset) : 0;
  const path = `${root}/${id}`;
  const canManage = access.permissions.has('b2b:manage');
  let thread: Thread | null = null;
  let error: string | undefined;
  try {
    thread = await apiFetch<Thread>(`/b2b/inquiries/${id}?offset=${offset}`, { businessId: business.id, cache: 'no-store' });
  } catch (e) {
    error = e instanceof ApiError ? e.code : undefined;
  }
  return <main className="mx-auto grid max-w-4xl gap-4 p-4 md:p-8">
    <Link href={root} className="underline">{t('inbox')}</Link>
    <h1 className="text-2xl font-semibold">{thread?.peerName ?? t('inquiry')}</h1>
    {(query.notice === 'error' || query.notice === 'saved') && <p role={query.notice === 'error' ? 'alert' : 'status'}>{t(query.notice)}</p>}
    {!thread ? <p role="status">{error === 'ENTITLEMENT_REQUIRED' ? <>{b('commercialLocked')} <Link href="/dashboard/billing" className="underline">{b('upgradeGrowth')}</Link></> : t('unavailable')}</p> : <>
      {thread.peerHandle && <CommercialContactCard businessId={business.id} handle={thread.peerHandle} />}
      <InquiryRead inquiryId={id} ids={thread.data.filter((m) => m.sender === 'peer').map((m) => m.id)} />
      <ol className="grid gap-3">
        {[...thread.data].reverse().map((row) => <li key={row.id} className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
          <p className="text-xs text-neutral-600">{row.sender === 'own' ? t('you') : thread.peerName} · {fmt.dateTime(new Date(row.createdAt), 'shortDateTime')}</p>
          <p dir="auto" className="whitespace-pre-wrap break-words text-start">{row.body}</p>
        </li>)}
      </ol>
      <nav className="flex gap-4" aria-label={t('pages')}>
        {offset > 0 && <Link href={`${path}?offset=${Math.max(0, offset - 50)}`}>{t('previous')}</Link>}
        {thread.page.hasMore && <Link href={`${path}?offset=${offset + 50}`}>{t('next')}</Link>}
      </nav>
      {thread.status === 'open' && <form action={updateInquiry.bind(null, id, 'reply')} className="grid gap-3">
        <label>{t('reply')}<textarea required name="body" maxLength={4000} className="block w-full rounded-md border border-neutral-300 bg-white p-3 text-sm text-neutral-900" /></label>
        <SubmitButton className="w-fit rounded-md border border-neutral-300 bg-white px-4 py-2 text-sm font-medium hover:bg-neutral-50">{t('send')}</SubmitButton>
      </form>}
    </>}
    {canManage && <section className="grid gap-3 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
      <h2 className="font-semibold">{t('manage')}</h2>
      <div className="flex flex-wrap gap-3">
        {(!thread || thread.status === 'open') && <form action={updateInquiry.bind(null, id, 'close')}><SubmitButton confirmMessage={nv('confirm')} className="rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm font-medium hover:bg-neutral-50">{t('close')}</SubmitButton></form>}
        <form action={updateInquiry.bind(null, id, 'block')}><SubmitButton confirmMessage={nv('confirm')} className="rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm font-medium hover:bg-neutral-50">{t('block')}</SubmitButton></form>
      </div>
      <details><summary>{t('report')}</summary><form action={updateInquiry.bind(null, id, 'report')} className="mt-2 grid gap-2">
        <label>{t('reason')}<select name="reasonCode" className="block rounded-md border border-neutral-300 bg-white p-2 text-sm text-neutral-900">
          {(['spam', 'harassment', 'misrepresentation', 'unauthorized_content', 'other'] as const).map((item) => <option key={item} value={item}>{t(`reportReason.${item}`)}</option>)}
        </select></label>
        <textarea aria-label={t('details')} name="details" maxLength={1000} className="w-full rounded-md border border-neutral-300 bg-white p-2 text-sm text-neutral-900" />
        <SubmitButton className="w-fit rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm font-medium hover:bg-neutral-50">{t('report')}</SubmitButton>
      </form></details>
    </section>}
  </main>;
}
