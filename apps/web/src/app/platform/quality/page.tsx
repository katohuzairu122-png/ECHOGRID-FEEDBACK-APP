import Link from 'next/link';
import { getFormatter, getTranslations } from 'next-intl/server';
import { QUALITY_REPORT_CATEGORIES, QUALITY_REPORT_STATUSES, INTENDED_UI_LOCALES } from '@echo-grid-feedback/shared-types';
import { Badge, Button, Card, CardContent, Label, Select } from '@/components/ui';
import { loadQuality, requireQualityReportsEnabled, type QualityQueue, type QualitySummary } from '@/lib/quality-workspace';

const PAGE = 25;
interface PageProps { searchParams: Promise<{ status?: string; category?: string; locale?: string; offset?: string }> }
const pick = <T extends string>(list: readonly T[], v: string | undefined): T | undefined => list.find((x) => x === v);

/** PCC "Quality & Feedback": the queue. The reporter is never shown, only a role; the text is an excerpt. Read-only here; changes are made on the detail page. */
export default async function PlatformQualityPage({ searchParams }: PageProps) {
  requireQualityReportsEnabled();
  const [t, ts, tc, tw, format] = await Promise.all([
    getTranslations('platform.console.quality'), getTranslations('common.reportIssue.statuses'), getTranslations('common.reportIssue.categories'),
    getTranslations('platform.console.workspaces'), getFormatter(),
  ]);
  const sp = await searchParams;
  const status = pick(QUALITY_REPORT_STATUSES, sp.status); const category = pick(QUALITY_REPORT_CATEGORIES, sp.category); const locale = pick(INTENDED_UI_LOCALES, sp.locale);
  const offset = Math.max(0, Math.min(10000, Number(sp.offset) || 0));
  const query = new URLSearchParams({ ...(status ? { status } : {}), ...(category ? { category } : {}), ...(locale ? { locale } : {}), limit: String(PAGE), offset: String(offset) });
  const [summary, queue] = await Promise.all([loadQuality<QualitySummary>('/platform/quality-reports/summary'), loadQuality<QualityQueue>(`/platform/quality-reports?${query}`)]);
  const roleLabel = (r: string) => (['customer', 'business_staff', 'cashier', 'platform_staff', 'anonymous'].includes(r) ? t(`roles.${r}` as 'roles.customer') : r);
  const href = (o: number) => { const q = new URLSearchParams(query); q.set('offset', String(o)); return `/platform/quality?${q}`; };

  return (
    <div className="flex flex-col gap-6" data-testid="quality-queue">
      <div>
        <h1 className="text-2xl font-semibold text-neutral-900">{tw('quality')}</h1>
        <p className="text-sm text-neutral-700">{t('description')}</p>
      </div>
      {summary === null || queue === null ? <p role="status" className="text-sm text-neutral-700">{t('errUnavailable')}</p> : (
        <>
          <ul className="flex flex-wrap gap-2" aria-label={t('filterStatus')}>
            {QUALITY_REPORT_STATUSES.filter((s) => (summary.byStatus[s] ?? 0) > 0).map((s) => (
              <li key={s}><Link href={`/platform/quality?status=${s}`}><Badge variant="brand">{ts(s)}: {summary.byStatus[s]}</Badge></Link></li>
            ))}
          </ul>
          {summary.oldestUntriagedAt && <p className="text-sm text-neutral-700">{t('oldest', { date: format.dateTime(new Date(summary.oldestUntriagedAt), { dateStyle: 'medium' }) })}</p>}
          <form method="get" className="flex flex-wrap items-end gap-3" aria-label={t('apply')}>
            <div><Label htmlFor="f-status">{t('filterStatus')}</Label>
              <Select id="f-status" name="status" defaultValue={status ?? ''}><option value="">{t('filterAll')}</option>{QUALITY_REPORT_STATUSES.map((s) => <option key={s} value={s}>{ts(s)}</option>)}</Select></div>
            <div><Label htmlFor="f-category">{t('filterCategory')}</Label>
              <Select id="f-category" name="category" defaultValue={category ?? ''}><option value="">{t('filterAll')}</option>{QUALITY_REPORT_CATEGORIES.map((c) => <option key={c} value={c}>{tc(c)}</option>)}</Select></div>
            <div><Label htmlFor="f-locale">{t('filterLanguage')}</Label>
              <Select id="f-locale" name="locale" defaultValue={locale ?? ''}><option value="">{t('filterAll')}</option>{INTENDED_UI_LOCALES.map((l) => <option key={l} value={l}>{l}</option>)}</Select></div>
            <Button type="submit">{t('apply')}</Button>
          </form>
          {queue.items.length === 0 ? <p role="status" className="text-sm text-neutral-700">{t('empty')}</p> : (
            <ul className="flex flex-col gap-3" aria-label={tw('quality')}>
              {queue.items.map((r) => (
                <li key={r.id}>
                  <Card data-testid="quality-row">
                    <CardContent className="flex flex-col gap-1 pt-4 text-sm">
                      <p className="flex flex-wrap items-center gap-2">
                        <Link href={`/platform/quality/${r.id}`} className="font-medium underline">{tc(r.category as 'OTHER')}</Link>
                        <Badge variant="brand">{ts(r.status as 'SUBMITTED')}</Badge>
                        {r.priority !== 'NORMAL' && <Badge variant="brand">{t(`priority${r.priority}` as 'priorityLOW')}</Badge>}
                        {r.escalated && <Badge variant="brand">{t('escalatedBadge')}</Badge>}
                        <span className="text-neutral-700">{roleLabel(r.reporterRole)} · <span dir="ltr">{r.locale}</span> · <span dir="ltr">{r.route}</span></span>
                      </p>
                      <p className="text-neutral-800">{r.excerpt}</p>
                      <p className="text-xs text-neutral-700">{t('colReceived')}: {format.dateTime(new Date(r.createdAt), { dateStyle: 'medium', timeStyle: 'short' })}</p>
                    </CardContent>
                  </Card>
                </li>
              ))}
            </ul>
          )}
          <nav className="flex gap-3 text-sm" aria-label={t('colReport')}>
            {offset > 0 && <Link href={href(Math.max(0, offset - PAGE))} className="underline">←</Link>}
            {queue.hasMore && <Link href={href(offset + PAGE)} className="underline">→</Link>}
          </nav>
        </>
      )}
    </div>
  );
}
