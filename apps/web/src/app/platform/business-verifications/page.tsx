import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { apiFetch } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';

export const dynamic = 'force-dynamic';

type QueueRow = { businessId: string; name: string; state: string; entityType: string | null; countryCode: string | null; updatedAt: string };

/** OD-33: the platform administrator's verification queue (submitted and in-review requests, oldest first). Platform admin only; the API enforces `verification:review`. */
export default async function BusinessVerificationQueuePage() {
  const user = await getCurrentUser();
  if (!user || user.platformRole !== 'admin') notFound();
  const t = await getTranslations('platform.verification');
  const rows = await apiFetch<QueueRow[]>('/platform/business-verifications/queue');
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold text-neutral-900">{t('queueTitle')}</h1>
        <p className="text-sm text-neutral-500">{t('queueSubtitle')}</p>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-neutral-600" data-testid="verification-queue-empty">{t('queueEmpty')}</p>
      ) : (
        <ul className="divide-y rounded-lg border bg-white" data-testid="verification-queue">
          {rows.map((r) => (
            <li key={r.businessId} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <p className="font-medium text-neutral-900">{r.name}</p>
                <p className="text-xs text-neutral-500">{[r.entityType ? t(`entity.${r.entityType}`) : null, r.countryCode].filter(Boolean).join(' · ')}</p>
              </div>
              <div className="flex items-center gap-3">
                <span className="rounded-full bg-neutral-100 px-3 py-1 text-xs font-medium text-neutral-700">{t(`state.${r.state}`)}</span>
                <Link href={`/platform/business-verifications/${r.businessId}`} className="text-sm font-medium text-brand-700 underline underline-offset-4">{t('review')}</Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
