import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ApiError, apiFetch } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { canModerate, moderationPath } from '../moderation';
import { PendingList, PublishedList, ReportList } from './customer-post-lists';
import { copy } from './copy';
import { customerPostsPath, isLocale, listQuery, pageNumber, parsePending, parsePublished, parseReports, REPORT_KINDS, TABS, type Paged, type Tab } from './model';

const screen = `${moderationPath}/customer-posts`;
type Search = Promise<{ tab?: string; page?: string; locale?: string; kind?: string }>;
const ENDPOINT: Record<Tab, string> = { pending: 'queue', published: 'posts', reports: 'reports' };

/**
 * HFR-11-R05: customer-post moderation inside the Platform Console (no separate service). Reads and decides through /platform/community-posts; the
 * API re-checks the platform role and network:moderate on every call. A failed read is stated, never shown as an empty list.
 */
export default async function CustomerPostModerationPage({ searchParams }: { searchParams: Search }) {
  if (!canModerate(await getCurrentUser())) notFound();
  const raw = await searchParams;
  const tab: Tab = (TABS as readonly string[]).includes(raw.tab ?? '') ? (raw.tab as Tab) : 'pending';
  const page = pageNumber(raw.page);
  const locale = raw.locale && isLocale(raw.locale) ? raw.locale : undefined;
  const kind = raw.kind && (REPORT_KINDS as readonly string[]).includes(raw.kind) ? raw.kind : undefined;

  let value: unknown;
  let failed = false;
  try {
    value = await apiFetch<unknown>(`${customerPostsPath}/${ENDPOINT[tab]}?${listQuery({ page, locale: tab === 'reports' ? undefined : locale, kind: tab === 'reports' ? kind : undefined })}`, { cache: 'no-store' });
  } catch (error) {
    rethrowControlFlow(error);
    if (error instanceof ApiError && [401, 403, 404].includes(error.status)) notFound();
    failed = true;
  }
  const t = await getTranslations('platform.communityModeration');
  const pending = !failed && tab === 'pending' ? parsePending(value) : null;
  const published = !failed && tab === 'published' ? parsePublished(value) : null;
  const reports = !failed && tab === 'reports' ? parseReports(value) : null;
  const parsed: Paged<unknown> | null = pending ?? published ?? reports;
  const href = (over: { tab?: Tab; page?: number }) => {
    const q = new URLSearchParams({ tab: over.tab ?? tab, ...(over.page && over.page > 1 ? { page: String(over.page) } : {}) });
    if (locale && (over.tab ?? tab) !== 'reports') q.set('locale', locale);
    if (kind && (over.tab ?? tab) === 'reports') q.set('kind', kind);
    return `${screen}?${q.toString()}`;
  };

  return (
    <div className="space-y-4">
      <Link className="underline" href={moderationPath}>{t('back')}</Link>
      <h1 className="text-2xl font-semibold">{copy.title}</h1>
      <nav aria-label={copy.sections} className="flex flex-wrap gap-2">
        {TABS.map((x) => <Link key={x} href={href({ tab: x })} aria-current={x === tab ? 'page' : undefined} className={`min-h-11 rounded border px-3 py-2 ${x === tab ? 'font-semibold' : ''}`}>{copy.tabs[x]}</Link>)}
        <Link className="min-h-11 rounded border px-3 py-2 underline" href={`${moderationPath}/appeals`}>{t('appeals')}</Link>
        <Link className="min-h-11 rounded border px-3 py-2 underline" href="/platform/audit-log?entityType=community_customer_post">{copy.auditHistory}</Link>
      </nav>
      <form method="get" action={screen} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="tab" value={tab} />
        {tab === 'reports' ? (
          <label className="text-sm">{copy.contentType}
            <select name="kind" defaultValue={kind ?? ''} className="ms-1 min-h-11 rounded border p-1">
              <option value="">{copy.allContent}</option>
              {REPORT_KINDS.map((k) => <option key={k} value={k}>{copy.kinds[k]}</option>)}
            </select>
          </label>
        ) : (
          <label className="text-sm">{copy.language}
            <select name="locale" defaultValue={locale ?? ''} className="ms-1 min-h-11 rounded border p-1">
              <option value="">{copy.allLanguages}</option>
              {['en', 'fr', 'es', 'ar'].map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
          </label>
        )}
        <button type="submit" className="min-h-11 rounded border px-3 py-2">{copy.apply}</button>
      </form>
      {tab === 'reports' ? <p className="text-sm">{copy.reportersHidden}</p> : null}
      {parsed === null ? <p role="alert">{copy.loadError}</p> : (
        <>
          {pending ? <PendingList rows={pending.rows} /> : null}
          {published ? <PublishedList rows={published.rows} /> : null}
          {reports ? <ReportList rows={reports.rows} /> : null}
          <nav className="flex items-center gap-3" aria-label={copy.page(page)}>
            {page > 1 ? <Link className="underline" href={href({ page: page - 1 })}>{copy.previous}</Link> : null}
            <span>{copy.page(page)}</span>
            {parsed.hasNext ? <Link className="underline" href={href({ page: page + 1 })}>{copy.next}</Link> : null}
          </nav>
        </>
      )}
    </div>
  );
}
