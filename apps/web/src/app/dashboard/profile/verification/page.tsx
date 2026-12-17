import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { VerificationState } from '@echo-grid-feedback/shared-types';
import { ApiError, apiFetch } from '@/lib/api-client';
import { getActiveBusiness } from '@/lib/business';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';

export const dynamic = 'force-dynamic';

type Status = {
  status: { state: VerificationState; expiresAt: string | null; reviewDueAt: string | null; version: number };
  declared: { entityType: string | null; countryCode: string | null };
  requiredDocuments: string[] | null;
  evidence: { id: string; documentType: string; status: string }[];
  history: { decision: string; previousState: string; newState: string; reasonCode: string | null; createdAt: string }[];
};

const BADGE: Record<VerificationState, 'success' | 'warning' | 'danger' | 'neutral'> = {
  verified: 'success', pending: 'warning', under_review: 'warning', unverified: 'neutral', restricted: 'danger', rejected: 'danger', revoked: 'danger',
};

/**
 * OD-33: the business's own verification status. Verification is decided only by a platform administrator after reviewing evidence; nothing on this page
 * can change the state. It explains what is checked and what losing verification does and does not affect. Document upload arrives with media storage.
 */
export default async function BusinessVerificationPage() {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const t = await getTranslations('dashboard.verification');
  let data: Status | null = null;
  let denied = false;
  try {
    data = await apiFetch<Status>('/business-verification', { businessId: business.id });
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) denied = true;
  }
  const back = <p className="text-sm"><Link href="/dashboard/profile" className="underline underline-offset-4">{t('back')}</Link></p>;
  if (denied || !data) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-2xl font-semibold text-neutral-900">{t('title')}</h1>
        <p role="alert" className="text-sm text-neutral-700">{denied ? t('notAllowed') : t('unavailable')}</p>
        {back}
      </div>
    );
  }
  const state = data.status.state;
  return (
    <div className="flex flex-col gap-6">
      {back}
      <div>
        <h1 className="text-2xl font-semibold text-neutral-900">{t('title')}</h1>
        <p className="text-sm text-neutral-500">{t('subtitle')}</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>{t('statusTitle')}</CardTitle>
          <CardDescription>{t(`stateHelp.${state}`)}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3">
          <Badge variant={BADGE[state]} data-testid="verification-state">{t(`state.${state}`)}</Badge>
          {data.status.expiresAt ? <span className="text-sm text-neutral-600">{t('validUntil', { date: data.status.expiresAt.slice(0, 10) })}</span> : null}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t('requirementsTitle')}</CardTitle>
          <CardDescription>{t('requirementsBody')}</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="list-disc ps-5 text-sm text-neutral-700">
            {(data.requiredDocuments ?? ['registration_certificate', 'operating_location_proof', 'representative_authorisation']).map((d) => <li key={d}>{t(`document.${d}`)}</li>)}
          </ul>
          <p className="mt-3 text-sm text-neutral-600">{t('uploadPending')}</p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>{t('lossTitle')}</CardTitle><CardDescription>{t('lossBody')}</CardDescription></CardHeader>
      </Card>
      {data.history.length > 0 ? (
        <section aria-labelledby="bv-history">
          <h2 id="bv-history" className="mb-2 text-lg font-semibold">{t('historyTitle')}</h2>
          <ol className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 bg-white">
            {data.history.map((h, i) => (
              <li key={i} className="p-3 text-sm">{t(`state.${h.previousState}`)} → {t(`state.${h.newState}`)} <span className="text-neutral-500">· {h.createdAt.slice(0, 10)}</span></li>
            ))}
          </ol>
        </section>
      ) : null}
    </div>
  );
}
