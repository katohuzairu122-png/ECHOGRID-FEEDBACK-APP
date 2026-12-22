import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { QuestionSummary } from '@echo-grid-feedback/shared-types';

const Bar = ({ value, max }: { value: number; max: number }) => (
  <span aria-hidden="true" className="h-2 rounded bg-neutral-100"><span className="block h-2 rounded bg-brand-700" style={{ width: `${max > 0 ? Math.round((value / max) * 100) : 0}%` }} /></span>
);

/**
 * SURVEY-01 per-format analytics. Every number is computed from stored answers by the format's adapter; an empty set shows
 * "no answers yet", never a zero average. Bars repeat their figures as text, so nothing depends on colour or on seeing the bar.
 */
export function FormatSummaryView({ summary, label }: { summary: QuestionSummary; label: string }) {
  const t = useTranslations('loyalty.surveyFormats.summary');
  if (summary.answered === 0) return <p className="text-sm text-neutral-600" data-testid="summary-empty">{t('noData')}</p>;

  if (summary.kind === 'choice' || summary.kind === 'multi') {
    const max = Math.max(1, ...summary.options.map((o) => o.count));
    return (
      <div className="flex flex-col gap-2">
        <ul aria-label={label} className="flex flex-col gap-2">
          {summary.options.map((o) => (
            <li key={o.option} className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-2 text-sm">
              <span className="truncate text-neutral-700">{o.option}</span><Bar value={o.count} max={max} />
              <span className="font-medium text-neutral-900">{o.count} · {o.percent === null ? '—' : `${o.percent}%`}</span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-neutral-600">{summary.kind === 'multi' ? t('multiNote', { count: summary.answered }) : t('choiceNote', { count: summary.answered })}</p>
        {summary.unlisted > 0 ? <p className="text-xs text-neutral-600">{t('unlisted', { count: summary.unlisted })}</p> : null}
      </div>
    );
  }

  if (summary.kind === 'scale') {
    const max = Math.max(1, ...summary.points.map((p) => p.count));
    return (
      <div className="flex flex-col gap-2">
        <dl className="flex flex-wrap gap-4 text-sm">
          <div><dt className="text-xs text-neutral-600">{t('mean')}</dt><dd className="font-semibold" data-testid="summary-mean">{summary.mean ?? '—'}</dd></div>
          <div><dt className="text-xs text-neutral-600">{t('median')}</dt><dd className="font-semibold" data-testid="summary-median">{summary.median ?? '—'}</dd></div>
          <div><dt className="text-xs text-neutral-600">{t('sample')}</dt><dd className="font-semibold">{summary.answered}</dd></div>
        </dl>
        <ul aria-label={label} className="flex flex-col gap-2">
          {summary.points.map((p) => (
            <li key={p.value} className="grid grid-cols-[3rem_1fr_auto] items-center gap-2 text-sm">
              <span className="text-neutral-700">{p.value}</span><Bar value={p.count} max={max} />
              <span className="font-medium text-neutral-900">{p.count} · {p.percent === null ? '—' : `${p.percent}%`}</span>
            </li>
          ))}
        </ul>
        {(summary.lowLabel || summary.highLabel) ? <p className="text-xs text-neutral-600">{summary.min} = {summary.lowLabel ?? '—'} · {summary.max} = {summary.highLabel ?? '—'}</p> : null}
      </div>
    );
  }

  if (summary.kind === 'text' && summary.redacted) {
    return (
      <p className="text-sm text-neutral-700" data-testid="summary-text-redacted">
        {t('sample')}: {summary.answered}. {t('textRedacted')} <Link href="/dashboard/surveys/responses" className="font-medium underline underline-offset-4">{t('textRedactedLink')}</Link>
      </p>
    );
  }

  if (summary.kind === 'text') {
    return (
      <div className="flex flex-col gap-2">
        <ul aria-label={label} className="flex flex-col gap-2" data-testid="summary-texts">
          {summary.responses.map((r, i) => <li key={i} className="whitespace-pre-wrap break-words rounded-md border border-neutral-200 p-3 text-sm">{r.text}{r.at ? <span className="mt-1 block text-xs text-neutral-600">{new Date(r.at).toLocaleDateString()}</span> : null}</li>)}
        </ul>
        {summary.truncated ? <p className="text-xs text-neutral-600">{t('showingLatest', { shown: summary.shown, total: summary.answered })}</p> : null}
      </div>
    );
  }

  const positions = summary.options.length;
  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-x-auto" role="region" aria-label={label} tabIndex={0}>
        <table className="w-full text-sm">
          <thead><tr className="text-start text-xs text-neutral-600"><th className="py-1 pe-3 text-start font-medium">{t('option')}</th><th className="px-2 text-start font-medium">{t('meanRank')}</th><th className="px-2 text-start font-medium">{t('timesRanked')}</th>{Array.from({ length: positions }, (_, i) => <th key={i} className="px-2 text-start font-medium">{t('positionN', { n: i + 1 })}</th>)}</tr></thead>
          <tbody>
            {summary.options.map((o) => (
              <tr key={o.option} className="border-t border-neutral-200"><td className="py-1 pe-3">{o.option}</td><td className="px-2 font-semibold">{o.meanRank ?? '—'}</td><td className="px-2">{o.timesRanked}</td>{o.rankCounts.map((c, i) => <td key={i} className="px-2">{c}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-neutral-600" data-testid="summary-rank-method">{t('rankMethod', { top: summary.topLabel ?? t('rankTopDefault'), count: summary.answered })}{summary.rankAll ? '' : ` ${t('rankPartial')}`}</p>
    </div>
  );
}
