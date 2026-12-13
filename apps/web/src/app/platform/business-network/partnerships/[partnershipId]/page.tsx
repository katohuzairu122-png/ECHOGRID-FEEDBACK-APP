import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { B2B_AUDIT_TIMESTAMP } from '@/app/platform/business-network/audit-timestamp';
import { apiFetch } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { OversightPurposeForm } from '../../oversight-purpose-form';
import { PartnershipModerationControls } from '../../partnership-moderation-controls';

type PartnershipHistory = {
  partnership: {
    id: string;
    businessAId: string;
    businessBId: string;
    status: 'active' | 'suspended' | 'terminated';
    createdAt: string;
    suspendedAt: string | null;
    terminatedAt: string | null;
  };
  events: {
    data: Array<{
      id: string;
      eventType: string;
      actorBusinessId: string | null;
      actorUserId: string | null;
      actorRole: string;
      metadata: Record<string, unknown>;
      createdAt: string;
    }>;
    page: { limit: number; offset: number; hasMore: boolean };
  };
  moderationActions: {
    data: Array<{
      id: string;
      actorUserId: string;
      actionType: string;
      reasonCode: string;
      reason: string;
      createdAt: string;
    }>;
    page: { limit: number; offset: number; hasMore: boolean };
  };
};

export default async function PlatformPartnershipHistoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ partnershipId: string }>;
  searchParams: Promise<{
    purpose?: string | string[];
    purposeDetails?: string | string[];
    reportId?: string | string[];
    eventOffset?: string | string[];
    moderationOffset?: string | string[];
  }>;
}) {
  const { partnershipId } = await params;
  const queryParams = await searchParams;
  const user = await getCurrentUser();
  if (
    !user ||
    !['support', 'admin'].includes(user.platformRole ?? '') ||
    user.impersonatedBy !== null
  )
    notFound();
  const purposeDetails =
    typeof queryParams.purposeDetails === 'string' ? queryParams.purposeDetails.trim() : '';
  const reportId = typeof queryParams.reportId === 'string' ? queryParams.reportId : undefined;
  const requestedEventOffset =
    typeof queryParams.eventOffset === 'string' ? Number(queryParams.eventOffset) : 0;
  const requestedModerationOffset =
    typeof queryParams.moderationOffset === 'string' ? Number(queryParams.moderationOffset) : 0;
  const eventOffset =
    Number.isSafeInteger(requestedEventOffset) &&
    requestedEventOffset >= 0 &&
    requestedEventOffset <= 10_000
      ? requestedEventOffset
      : 0;
  const moderationOffset =
    Number.isSafeInteger(requestedModerationOffset) &&
    requestedModerationOffset >= 0 &&
    requestedModerationOffset <= 10_000
      ? requestedModerationOffset
      : 0;
  const [t, format] = await Promise.all([getTranslations('b2b.moderation'), getFormatter()]);
  if (
    queryParams.purpose !== 'partnership_investigation' ||
    purposeDetails.length < 10 ||
    purposeDetails.length > 500
  ) {
    return (
      <main className="mx-auto flex max-w-4xl flex-col gap-5 p-4 md:p-8">
        <Link href="/platform/business-network" className="text-sm underline">
          <span aria-hidden className="inline-block rtl:rotate-180">←</span>{' '}{t('title')}
        </Link>
        <h1 className="text-2xl font-semibold">{t('partnershipHistory')}</h1>
        {user.platformRole === 'support' && (
          <p role="status" className="rounded border p-3">
            {t('supportReadOnly')}
          </p>
        )}
        <OversightPurposeForm
          purpose="partnership_investigation"
          label={t('accessPurpose')}
          hint={t('accessPurposeHint')}
          submitLabel={t('viewHistory')}
          value={purposeDetails}
        />
      </main>
    );
  }

  const query = new URLSearchParams({
    purpose: 'partnership_investigation',
    purposeDetails,
    limit: '50',
    eventOffset: String(eventOffset),
    moderationOffset: String(moderationOffset),
  });
  let history: PartnershipHistory;
  try {
    history = await apiFetch<PartnershipHistory>(
      `/platform/b2b/partnerships/${partnershipId}/history?${query}`,
    );
  } catch {
    notFound();
  }

  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-5 p-4 md:p-8">
      <Link href="/platform/business-network" className="text-sm underline">
        <span aria-hidden className="inline-block rtl:rotate-180">←</span>{' '}{t('title')}
      </Link>
      <header>
        <h1 className="text-2xl font-semibold">{t('partnershipHistory')}</h1>
        <p className="mt-2 break-all text-sm text-neutral-600">{history.partnership.id}</p>
      </header>
      {user.platformRole === 'support' && (
        <p role="status" className="rounded border p-3">
          {t('supportReadOnly')}
        </p>
      )}
      <details className="rounded border p-3">
        <summary className="cursor-pointer font-medium">{t('changeAccessPurpose')}</summary>
        <OversightPurposeForm
          purpose="partnership_investigation"
          label={t('accessPurpose')}
          hint={t('accessPurposeHint')}
          submitLabel={t('viewHistory')}
          value={purposeDetails}
        />
      </details>
      <section className="rounded-xl border p-5">
        <h2 className="font-semibold">{t('partnership')}</h2>
        <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="inline text-neutral-500">{t('status')}: </dt>
            <dd className="inline">{history.partnership.status}</dd>
          </div>
          <div>
            <dt className="inline text-neutral-500">{t('createdAt')}: </dt>
            <dd className="inline"><time dateTime={history.partnership.createdAt}>{format.dateTime(new Date(history.partnership.createdAt), B2B_AUDIT_TIMESTAMP)}</time></dd>
          </div>
          <div>
            <dt className="inline text-neutral-500">{t('businessA')}: </dt>
            <dd className="inline break-all">{history.partnership.businessAId}</dd>
          </div>
          <div>
            <dt className="inline text-neutral-500">{t('businessB')}: </dt>
            <dd className="inline break-all">{history.partnership.businessBId}</dd>
          </div>
        </dl>
      </section>
      {user.platformRole === 'admin' && (
        <section className="rounded-xl border p-5">
          <h2 className="font-semibold">{t('moderationControls')}</h2>
          <p className="my-3 text-sm text-neutral-600">{t('moderationEffect')}</p>
          <PartnershipModerationControls
            partnershipId={partnershipId}
            status={history.partnership.status}
            {...(reportId ? { reportId } : {})}
            confirmMessage={t('confirmPartnershipModeration')}
            reasonLabel={t('reason')}
            actionLabel={t('applyModeration')}
            suspendLabel={t('restrictPartnership')}
            reinstateLabel={t('restorePartnership')}
            terminateLabel={t('terminatePartnership')}
          />
        </section>
      )}
      <section className="rounded-xl border p-5">
        <h2 className="font-semibold">{t('lifecycleHistory')}</h2>
        {!history.events.data.length ? (
          <p className="mt-2">{t('noAuditHistory')}</p>
        ) : (
          <ol className="mt-3 divide-y">
            {history.events.data.map((event) => (
              <li key={event.id} className="py-3 text-sm">
                <p className="font-medium">{event.eventType}</p>
                {typeof event.metadata.reason === 'string' && <p>{event.metadata.reason}</p>}
                <p className="text-neutral-600">
                  {event.actorRole} · {event.actorUserId ?? t('systemActor')} ·{' '}
                  <time dateTime={event.createdAt}>{format.dateTime(new Date(event.createdAt), B2B_AUDIT_TIMESTAMP)}</time>
                </p>
              </li>
            ))}
          </ol>
        )}
        {(history.events.page.offset > 0 || history.events.page.hasMore) && (
          <nav aria-label={t('lifecycleHistoryPagination')} className="mt-4 flex gap-3">
            {history.events.page.offset > 0 && (
              <Link
                href={historyHref(partnershipId, purposeDetails, reportId, 'eventOffset', Math.max(0, history.events.page.offset - history.events.page.limit), history.moderationActions.page.offset)}
              >
                {t('previousPage')}
              </Link>
            )}
            {history.events.page.hasMore && history.events.page.offset < 10_000 && (
              <Link
                href={historyHref(partnershipId, purposeDetails, reportId, 'eventOffset', history.events.page.offset + history.events.page.limit, history.moderationActions.page.offset)}
              >
                {t('nextPage')}
              </Link>
            )}
          </nav>
        )}
      </section>
      <section className="rounded-xl border p-5">
        <h2 className="font-semibold">{t('moderationHistory')}</h2>
        {!history.moderationActions.data.length ? (
          <p className="mt-2">{t('noAuditHistory')}</p>
        ) : (
          <ol className="mt-3 divide-y">
            {history.moderationActions.data.map((action) => (
              <li key={action.id} className="py-3 text-sm">
                <p className="font-medium">
                  {action.actionType} · {action.reasonCode}
                </p>
                <p className="whitespace-pre-wrap">{action.reason}</p>
                <p className="text-neutral-600">
                  <bdi dir="ltr">{action.actorUserId}</bdi> · <time dateTime={action.createdAt}>{format.dateTime(new Date(action.createdAt), B2B_AUDIT_TIMESTAMP)}</time>
                </p>
              </li>
            ))}
          </ol>
        )}
        {(history.moderationActions.page.offset > 0 || history.moderationActions.page.hasMore) && (
          <nav aria-label={t('moderationHistoryPagination')} className="mt-4 flex gap-3">
            {history.moderationActions.page.offset > 0 && (
              <Link
                href={historyHref(partnershipId, purposeDetails, reportId, 'moderationOffset', Math.max(0, history.moderationActions.page.offset - history.moderationActions.page.limit), history.events.page.offset)}
              >
                {t('previousPage')}
              </Link>
            )}
            {history.moderationActions.page.hasMore && history.moderationActions.page.offset < 10_000 && (
              <Link
                href={historyHref(partnershipId, purposeDetails, reportId, 'moderationOffset', history.moderationActions.page.offset + history.moderationActions.page.limit, history.events.page.offset)}
              >
                {t('nextPage')}
              </Link>
            )}
          </nav>
        )}
      </section>
    </main>
  );
}

function historyHref(
  partnershipId: string,
  purposeDetails: string,
  reportId: string | undefined,
  offsetKey: 'eventOffset' | 'moderationOffset',
  offset: number,
  otherOffset: number,
) {
  const params = new URLSearchParams({
    purpose: 'partnership_investigation',
    purposeDetails,
    [offsetKey]: String(offset),
    [offsetKey === 'eventOffset' ? 'moderationOffset' : 'eventOffset']: String(otherOffset),
  });
  if (reportId) params.set('reportId', reportId);
  return `/platform/business-network/partnerships/${partnershipId}?${params}`;
}
