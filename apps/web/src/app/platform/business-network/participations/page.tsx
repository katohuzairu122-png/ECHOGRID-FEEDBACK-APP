import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { apiFetch } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { OversightPurposeForm } from '../oversight-purpose-form';
import { ParticipationModerationControls } from '../participation-moderation-controls';

type Participation = {
  businessId: string;
  businessName: string;
  businessStatus: string;
  participationStatus: string;
  termsVersionId: string | null;
  enrolledAt: string;
  suspendedAt: string | null;
  eligible: boolean;
};

export default async function ParticipationOversightPage({
  searchParams,
}: {
  searchParams: Promise<{ purpose?: string | string[]; purposeDetails?: string | string[] }>;
}) {
  const user = await getCurrentUser();
  if (
    !user ||
    !['support', 'admin'].includes(user.platformRole ?? '') ||
    user.impersonatedBy !== null
  )
    notFound();
  const params = await searchParams;
  const purposeDetails =
    typeof params.purposeDetails === 'string' ? params.purposeDetails.trim() : '';
  const t = await getTranslations('b2b.moderation');
  if (
    params.purpose !== 'participation_oversight' ||
    purposeDetails.length < 10 ||
    purposeDetails.length > 500
  ) {
    return (
      <main className="flex flex-col gap-5 p-4 md:p-8">
        <header>
          <h1 className="text-2xl font-semibold">{t('participationTitle')}</h1>
          <p className="mt-2 text-sm text-neutral-600">{t('participationDescription')}</p>
        </header>
        {user.platformRole === 'support' && (
          <p role="status" className="rounded border p-3">
            {t('supportReadOnly')}
          </p>
        )}
        <OversightPurposeForm
          purpose="participation_oversight"
          label={t('accessPurpose')}
          hint={t('accessPurposeHint')}
          submitLabel={t('viewParticipations')}
          value={purposeDetails}
        />
      </main>
    );
  }
  const query = new URLSearchParams({
    limit: '100',
    offset: '0',
    purpose: 'participation_oversight',
    purposeDetails,
  });
  const result = await apiFetch<{ data: Participation[]; page: { hasMore: boolean } }>(
    `/platform/b2b/participations?${query}`,
  );
  return (
    <main className="flex flex-col gap-5 p-4 md:p-8">
      <header>
        <h1 className="text-2xl font-semibold">{t('participationTitle')}</h1>
        <p className="mt-2 text-sm text-neutral-600">{t('participationDescription')}</p>
      </header>
      {user.platformRole === 'support' && (
        <p role="status" className="rounded border p-3">
          {t('supportReadOnly')}
        </p>
      )}
      <details className="rounded border p-3">
        <summary className="cursor-pointer font-medium">{t('changeAccessPurpose')}</summary>
        <OversightPurposeForm
          purpose="participation_oversight"
          label={t('accessPurpose')}
          hint={t('accessPurposeHint')}
          submitLabel={t('viewParticipations')}
          value={purposeDetails}
        />
      </details>
      {!result.data.length ? (
        <p>{t('empty')}</p>
      ) : (
        <ul className="divide-y rounded-xl border">
          {result.data.map((item) => (
            <li key={item.businessId} className="grid gap-4 p-4 lg:grid-cols-[1fr_18rem]">
              <div>
                <h2 className="font-semibold">{item.businessName}</h2>
                <p className="text-sm text-neutral-600">{item.businessId}</p>
                <dl className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="inline text-neutral-500">{t('participationStatus')}: </dt>
                    <dd className="inline">{item.participationStatus}</dd>
                  </div>
                  <div>
                    <dt className="inline text-neutral-500">{t('businessStatus')}: </dt>
                    <dd className="inline">{item.businessStatus}</dd>
                  </div>
                  <div>
                    <dt className="inline text-neutral-500">{t('termsVersion')}: </dt>
                    <dd className="inline">{item.termsVersionId ?? t('notAvailable')}</dd>
                  </div>
                  <div>
                    <dt className="inline text-neutral-500">{t('enrolledAt')}: </dt>
                    <dd className="inline">{new Date(item.enrolledAt).toLocaleString()}</dd>
                  </div>
                </dl>
              </div>
              {user.platformRole === 'admin' && item.participationStatus !== 'withdrawn' && (
                <ParticipationModerationControls
                  businessId={item.businessId}
                  action={item.participationStatus === 'active' ? 'suspend' : 'reinstate'}
                  confirmMessage={
                    item.participationStatus === 'active'
                      ? t('confirmRestrictParticipation')
                      : t('confirmRestoreParticipation')
                  }
                  reasonLabel={t('reason')}
                  submitLabel={
                    item.participationStatus === 'active'
                      ? t('restrictParticipation')
                      : t('restoreParticipation')
                  }
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {result.page.hasMore && (
        <p role="status" className="text-sm text-neutral-600">
          {t('paginationLimit')}
        </p>
      )}
    </main>
  );
}
