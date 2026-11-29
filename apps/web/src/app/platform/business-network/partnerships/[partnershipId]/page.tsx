import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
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
  events: Array<{
    id: string;
    eventType: string;
    actorBusinessId: string | null;
    actorUserId: string | null;
    actorRole: string;
    metadata: Record<string, unknown>;
    createdAt: string;
  }>;
  moderationActions: Array<{
    id: string;
    actorUserId: string;
    actionType: string;
    reasonCode: string;
    reason: string;
    createdAt: string;
  }>;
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
  const t = await getTranslations('b2b.moderation');
  if (
    queryParams.purpose !== 'partnership_investigation' ||
    purposeDetails.length < 10 ||
    purposeDetails.length > 500
  ) {
    return (
      <main className="mx-auto flex max-w-4xl flex-col gap-5 p-4 md:p-8">
        <Link href="/platform/business-network" className="text-sm underline">
          ← {t('title')}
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

  const query = new URLSearchParams({ purpose: 'partnership_investigation', purposeDetails });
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
        ← {t('title')}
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
            <dd className="inline">{new Date(history.partnership.createdAt).toLocaleString()}</dd>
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
        {!history.events.length ? (
          <p className="mt-2">{t('noAuditHistory')}</p>
        ) : (
          <ol className="mt-3 divide-y">
            {history.events.map((event) => (
              <li key={event.id} className="py-3 text-sm">
                <p className="font-medium">{event.eventType}</p>
                {typeof event.metadata.reason === 'string' && <p>{event.metadata.reason}</p>}
                <p className="text-neutral-600">
                  {event.actorRole} · {event.actorUserId ?? t('systemActor')} ·{' '}
                  {new Date(event.createdAt).toLocaleString()}
                </p>
              </li>
            ))}
          </ol>
        )}
      </section>
      <section className="rounded-xl border p-5">
        <h2 className="font-semibold">{t('moderationHistory')}</h2>
        {!history.moderationActions.length ? (
          <p className="mt-2">{t('noAuditHistory')}</p>
        ) : (
          <ol className="mt-3 divide-y">
            {history.moderationActions.map((action) => (
              <li key={action.id} className="py-3 text-sm">
                <p className="font-medium">
                  {action.actionType} · {action.reasonCode}
                </p>
                <p className="whitespace-pre-wrap">{action.reason}</p>
                <p className="text-neutral-600">
                  {action.actorUserId} · {new Date(action.createdAt).toLocaleString()}
                </p>
              </li>
            ))}
          </ol>
        )}
      </section>
    </main>
  );
}
