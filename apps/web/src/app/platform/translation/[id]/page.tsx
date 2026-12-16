import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { TRANSLATION_CORRECTION_TRANSITIONS, type TranslationCorrectionStatus } from '@echo-grid-feedback/shared-types';
import { Badge } from '@/components/ui';
import { loadGovernance, requireTranslationGovernanceEnabled, type CorrectionDetail } from '@/lib/translation-governance';
import { CorrectionTransitionForm } from '../forms';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One proposed correction with its full history. The proposed text is staff-authored; no reporter is identified. */
export default async function PlatformTranslationDetailPage({ params }: { params: Promise<{ id: string }> }) {
  requireTranslationGovernanceEnabled();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const [t, tq, format] = await Promise.all([getTranslations('platform.console.translation'), getTranslations('platform.console.quality'), getFormatter()]);
  const r = await loadGovernance<CorrectionDetail>(`/platform/translation-governance/corrections/${id}`);
  if (r === null) return <p role="status" className="text-sm text-neutral-700">{tq('errUnavailable')}</p>;
  const when = (v: string) => format.dateTime(new Date(v), { dateStyle: 'medium', timeStyle: 'short' });
  const options = TRANSLATION_CORRECTION_TRANSITIONS[r.status as TranslationCorrectionStatus] ?? [];

  return (
    <div className="flex flex-col gap-6" data-testid="translation-detail">
      <Link href="/platform/translation" className="text-sm underline">{t('back')}</Link>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-semibold text-neutral-900" dir="ltr">{r.locale}</h1>
        <Badge variant="brand">{t(`statuses.${r.status}` as 'statuses.REPORTED')}</Badge>
      </div>
      <section aria-label={t('proposedLabel')} className="rounded-lg border border-neutral-300 bg-white p-4">
        <p className="whitespace-pre-wrap text-sm text-neutral-900">{r.proposedText}</p>
        <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          <div><dt className="inline text-neutral-700">{tq('keyLabel')}: </dt><dd className="inline" dir="ltr">{r.translationKey}</dd></div>
          <div><dt className="inline text-neutral-700">{tq('revisionLabel')}: </dt><dd className="inline" dir="ltr">{r.catalogueRevision.slice(0, 19)}</dd></div>
          {r.releaseReference && <div><dt className="inline text-neutral-700">{t('releaseLabel')}: </dt><dd className="inline" dir="ltr">{r.releaseReference}</dd></div>}
          <div><dt className="inline text-neutral-700">{tq('colReceived')}: </dt><dd className="inline">{when(r.createdAt)}</dd></div>
        </dl>
      </section>
      <section aria-label={tq('historyTitle')} className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold text-neutral-900">{tq('historyTitle')}</h2>
        <ol className="flex flex-col gap-2">
          {r.events.map((e, i) => (
            <li key={`${e.at}-${i}`} className="rounded-lg border border-neutral-300 bg-white p-3 text-sm">
              <span className="font-medium">{e.from ? `${t(`statuses.${e.from}` as 'statuses.REPORTED')} → ` : ''}{t(`statuses.${e.to}` as 'statuses.REPORTED')}</span>
              <span className="ms-2 text-neutral-700">{when(e.at)}</span>
              {e.note && <p className="mt-1 whitespace-pre-wrap text-neutral-900">{e.note}</p>}
            </li>))}
        </ol>
      </section>
      <CorrectionTransitionForm id={r.id} options={options} />
    </div>
  );
}
