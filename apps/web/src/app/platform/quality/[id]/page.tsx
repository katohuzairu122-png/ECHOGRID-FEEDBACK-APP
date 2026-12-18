import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { QUALITY_TRANSITIONS, type QualityReportStatus } from '@echo-grid-feedback/shared-types';
import { Badge } from '@/components/ui';
import { apiFetch } from '@/lib/api-client';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { loadQuality, isQualityAttachmentsWebEnabled, requireQualityReportsEnabled, type QualityAttachmentItem, type QualityDetail } from '@/lib/quality-workspace';
import { TransitionForm } from '../transition-form';
import { HandlingForm } from '../handling-form';
import { AttachmentsSection } from '../attachments-section';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One report with its context and full history. Internal notes are shown here to staff only. The reporter is identified by role only. */
export default async function PlatformQualityDetailPage({ params }: { params: Promise<{ id: string }> }) {
  requireQualityReportsEnabled();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const [t, ts, tc, format] = await Promise.all([getTranslations('platform.console.quality'), getTranslations('common.reportIssue.statuses'), getTranslations('common.reportIssue.categories'), getFormatter()]);
  const r = await loadQuality<QualityDetail>(`/platform/quality-reports/${id}`);
  if (r === null) return <p role="status" className="text-sm text-neutral-700">{t('errUnavailable')}</p>;
  // Screenshots are optional and tolerant: an unavailable list never hides the report itself.
  const attachments = isQualityAttachmentsWebEnabled() ? await loadAttachments(id) : null;
  const when = (v: string) => format.dateTime(new Date(v), { dateStyle: 'medium', timeStyle: 'short' });
  const roleLabel = (x: string) => (['customer', 'business_staff', 'cashier', 'platform_staff', 'anonymous'].includes(x) ? t(`roles.${x}` as 'roles.customer') : x);
  const options = QUALITY_TRANSITIONS[r.status as QualityReportStatus].filter((s) => s !== 'REOPENED');

  return (
    <div className="flex flex-col gap-6" data-testid="quality-detail">
      <Link href="/platform/quality" className="text-sm underline">{t('back')}</Link>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-semibold text-neutral-900">{tc(r.category as 'OTHER')}</h1>
        <Badge variant="brand">{ts(r.status as 'SUBMITTED')}</Badge>
      </div>
      <section aria-label={t('descriptionLabel')} className="rounded-lg border border-neutral-300 bg-white p-4">
        <p className="whitespace-pre-wrap text-sm text-neutral-900">{r.description}</p>
        <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          <div><dt className="inline text-neutral-700">{t('colRole')}: </dt><dd className="inline">{roleLabel(r.reporterRole)}</dd></div>
          <div><dt className="inline text-neutral-700">{t('pageLabel')}: </dt><dd className="inline" dir="ltr">{r.route}</dd></div>
          <div><dt className="inline text-neutral-700">{t('filterLanguage')}: </dt><dd className="inline" dir="ltr">{r.locale}</dd></div>
          <div><dt className="inline text-neutral-700">{t('deviceLabel')}: </dt><dd className="inline" dir="ltr">{r.deviceCategory}</dd></div>
          {r.translationKey && <div><dt className="inline text-neutral-700">{t('keyLabel')}: </dt><dd className="inline" dir="ltr">{r.translationKey}</dd></div>}
          {r.catalogueRevision && <div><dt className="inline text-neutral-700">{t('revisionLabel')}: </dt><dd className="inline" dir="ltr">{r.catalogueRevision.slice(0, 19)}</dd></div>}
          {r.appVersion && <div><dt className="inline text-neutral-700">{t('appVersionLabel')}: </dt><dd className="inline" dir="ltr">{r.appVersion}</dd></div>}
          <div><dt className="inline text-neutral-700">{t('colReceived')}: </dt><dd className="inline">{when(r.createdAt)}</dd></div>
          {r.duplicateOfId && <div><dt className="inline text-neutral-700">{t('duplicateOf')}: </dt><dd className="inline"><Link href={`/platform/quality/${r.duplicateOfId}`} className="underline" dir="ltr">{r.duplicateOfId}</Link></dd></div>}
        </dl>
      </section>
      <section aria-label={t('historyTitle')} className="flex flex-col gap-2">
        <h2 className="text-base font-semibold text-neutral-900">{t('historyTitle')}</h2>
        {r.events.length === 0 ? <p className="text-sm text-neutral-700">{t('noHistory')}</p> : (
          <ol className="flex flex-col gap-2">
            {r.events.map((e) => (
              <li key={e.id} className="rounded-md border border-neutral-300 bg-white p-3 text-sm">
                <p className="font-medium">{e.fromStatus ? `${ts(e.fromStatus as 'SUBMITTED')} → ` : ''}{ts(e.toStatus as 'SUBMITTED')} <span className="font-normal text-neutral-700">· {when(e.createdAt)}</span></p>
                {e.note && <p className="mt-1"><span className="text-neutral-700">{t('internalNote')}: </span>{e.note}</p>}
                {e.publicMessage && <p className="mt-1"><span className="text-neutral-700">{t('publicMessageLabel')}: </span>{e.publicMessage}</p>}
              </li>
            ))}
          </ol>
        )}
      </section>
      {attachments && <AttachmentsSection id={r.id} items={attachments} />}
      <HandlingForm id={r.id} handling={r.handling} />
      <TransitionForm id={r.id} options={options} />
    </div>
  );
}

async function loadAttachments(id: string): Promise<QualityAttachmentItem[] | null> {
  try { return await apiFetch<QualityAttachmentItem[]>(`/platform/quality-reports/${id}/attachments`, { cache: 'no-store' }); } catch (error) { rethrowControlFlow(error); return []; }
}
