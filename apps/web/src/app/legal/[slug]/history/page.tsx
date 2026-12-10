import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { LegalShell } from '@/components/legal-center/legal-shell';
import { loadLegalHistory } from '@/lib/legal/legal-center-api';
import { findLegalDocument, withEffectiveRanges } from '@/lib/legal/legal-center';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Legal Center - version history' };

const fmt = (value: string | null, locale: string) =>
  value ? new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${value.slice(0, 10)}T00:00:00Z`)) : null;

export default async function LegalHistoryPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const doc = findLegalDocument(slug);
  if (!doc) notFound();
  const t = await getTranslations('legal');
  const locale = await getLocale();
  const history = await loadLegalHistory(slug);
  const rows = history.state === 'ok' ? withEffectiveRanges(history.value) : [];
  return (
    <LegalShell activeSlug={slug}>
      <h1 className="text-2xl font-bold text-neutral-950">{t('history')}: {t(`docs.${doc.key}`)}</h1>
      <p className="mt-2 max-w-prose text-neutral-600">{t('historyIntro')}</p>
      {history.state === 'error' ? <p role="status" className="mt-4 rounded-md bg-white p-3 text-sm text-neutral-700">{t('loadError')}</p> : null}
      {history.state === 'ok' && rows.length === 0 ? <p role="status" className="mt-4 rounded-md bg-white p-4 text-neutral-700">{t('historyEmpty')}</p> : null}
      {rows.length > 0 ? (
        <ol className="mt-6 space-y-3">
          {rows.map((row) => {
            const from = fmt(row.effectiveDate, locale);
            const until = fmt(row.effectiveUntil, locale);
            return (
              <li key={row.versionId} className="rounded-xl border border-neutral-200 bg-white p-4">
                <p className="font-semibold text-neutral-950">
                  {t('meta.version')} {row.versionNo} · {row.locale} · {row.jurisdiction === 'GLOBAL' ? t('meta.global') : row.jurisdiction}{' '}
                  <span className={`ms-2 rounded-full px-2 py-0.5 text-xs ${row.status === 'published' ? 'bg-emerald-100 text-emerald-800' : 'bg-neutral-100 text-neutral-700'}`}>
                    {row.status === 'published' ? t('current') : t('superseded')}
                  </span>
                </p>
                <p className="mt-1 text-sm text-neutral-600">
                  {from ? t('effectiveFrom', { date: from }) : t('meta.notRecorded')}{' '}
                  {until ? t('effectiveUntil', { date: until }) : row.status === 'published' ? t('effectiveOpen') : ''}
                </p>
                <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
                  <Link href={`/legal/${slug}/versions/${row.versionId}`} className="font-medium text-brand-700 underline">{t('viewVersion')}</Link>
                  <a href={`/legal/${slug}/versions/${row.versionId}/download`} className="font-medium text-brand-700 underline" download>{t('download')}</a>
                </p>
              </li>
            );
          })}
        </ol>
      ) : null}
      <p className="mt-6 text-sm"><Link href={`/legal/${slug}`} className="text-brand-700 underline">{t('backToCenter')}</Link></p>
    </LegalShell>
  );
}
