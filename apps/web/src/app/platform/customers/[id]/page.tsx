import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { CustomerHistoryIntegrityDto, PlatformCustomerDetailDto } from '@echo-grid-feedback/shared-types';
import { apiFetch, ApiError } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { SanctionForm } from './sanction-form';
import { LanguageCorrectionForm } from './language-form';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';

const STATUS_VARIANT: Record<
  PlatformCustomerDetailDto['status'],
  'success' | 'danger' | 'warning'
> = {
  active: 'success',
  limited: 'warning',
  suspended: 'warning',
  banned: 'danger',
};

export default async function PlatformCustomerDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [t, tc, format] = await Promise.all([getTranslations('platform.customers'), getTranslations('platform.console'), getFormatter()]);

  let customer: PlatformCustomerDetailDto;
  try {
    customer = await apiFetch<PlatformCustomerDetailDto>(`/platform/customers/${id}`);
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 400)) notFound();
    throw err;
  }
  const user = await getCurrentUser();
  // PCC-18: tamper-evidence check of the moderation history. Never blocks the page: if it cannot be read, say so instead of claiming it is fine.
  const integrity = await apiFetch<CustomerHistoryIntegrityDto>(`/platform/customers/${id}/history-integrity`, { cache: 'no-store' }).catch((err: unknown) => {
    if (err instanceof ApiError) return null;
    throw err;
  });
  const when = (iso: string) =>
    format.dateTime(new Date(iso), { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/platform/customers" className="text-sm text-brand-700 underline">
          {t('back')}
        </Link>
        <h1 className="mt-2 text-2xl font-semibold text-neutral-900">{customer.maskedPhone}</h1>
        <p className="text-sm text-neutral-500">{t('detail.privacyNote')}</p>
      </div>

      {customer.management ? (
        <Card data-testid="customer-overview">
          <CardHeader>
            <CardTitle>{tc('customer.title')}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
            <p>{customer.management.phoneVerified ? tc('customer.phoneVerified') : tc('customer.phoneUnverified')}</p>
            <p>{tc('customer.language')}: {customer.management.preferredLocale ?? tc('customer.languageNone')}</p>
            <p>{tc('customer.reportsOpen')}: {customer.management.reportsOpen}</p>
            <p>{tc('customer.reportsTotal')}: {customer.management.reportsTotal}</p>
          </CardContent>
        </Card>
      ) : null}

      {customer.intelligence ? (
        <Card data-testid="customer-intelligence">
          <CardHeader>
            <CardTitle>{tc('customer.intel.title')}</CardTitle>
            <CardDescription>{tc('customer.intel.desc')}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
            <p>{customer.intelligence.phoneVerifiedAt ? tc('customer.intel.verifiedOn', { date: when(customer.intelligence.phoneVerifiedAt) }) : tc('customer.intel.unverified')}</p>
            <p>{tc('customer.intel.joined', { date: when(customer.joinedAt) })}</p>
            <div>
              <p>{tc('customer.intel.memberships', { count: customer.intelligence.memberships.total })}</p>
              <p className="text-neutral-600">{Object.entries(customer.intelligence.memberships.byStatus).map(([k, n]) => `${tc(`customer.intel.st.${k}`)}: ${n}`).join(' · ') || tc('customer.intel.none')}</p>
            </div>
            <div>
              <p>{tc('customer.intel.community', { status: tc(`customer.intel.st.${customer.intelligence.community.status}`) })}</p>
              <p className="text-neutral-600">{customer.intelligence.community.pilotEligible ? tc('customer.intel.pilotYes') : tc('customer.intel.pilotNo')}{customer.intelligence.community.joinedAt ? ` · ${tc('customer.intel.communityJoined', { date: when(customer.intelligence.community.joinedAt) })}` : ''}</p>
            </div>
            <div>
              <p>{tc('customer.intel.referrals', { count: customer.intelligence.referrals.referredAccounts })}</p>
              {customer.intelligence.referrals.referredByAnotherCustomer && <p className="text-neutral-600">{tc('customer.intel.referredBy')}</p>}
            </div>
            {customer.intelligence.lastVisitAt ? <p>{tc('customer.intel.lastVisit', { date: when(customer.intelligence.lastVisitAt) })}</p> : null}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle>{t('detail.summary')}</CardTitle>
            <Badge variant={STATUS_VARIANT[customer.status]}>
              {t(`status.${customer.status}`)}
            </Badge>
          </div>
          {customer.limitedUntil && (
            <CardDescription>{t('detail.limitedUntil', { date: when(customer.limitedUntil) })}</CardDescription>
          )}
          {customer.suspendedUntil && (
            <CardDescription>
              {t('detail.until', { date: when(customer.suspendedUntil) })}
            </CardDescription>
          )}
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
          <div>
            <p className="text-xs font-medium text-neutral-500">{t('detail.businesses')}</p>
            <p className="text-neutral-900">{customer.businessCount}</p>
          </div>
          <div>
            <p className="text-xs font-medium text-neutral-500">{t('detail.warnings')}</p>
            <p className="text-neutral-900">{customer.warningCount}</p>
          </div>
          <div>
            <p className="text-xs font-medium text-neutral-500">{t('detail.joined')}</p>
            <p className="text-neutral-900">{when(customer.joinedAt)}</p>
          </div>
        </CardContent>
      </Card>

      {user?.platformRole === 'admin' && (
        <Card>
          <CardHeader>
            <CardTitle>{t('detail.actionTitle')}</CardTitle>
            <CardDescription>{t('detail.actionDescription')}</CardDescription>
          </CardHeader>
          <CardContent>
            <SanctionForm customerId={customer.id} />
          </CardContent>
        </Card>
      )}

      {user?.platformRole === 'admin' && (
        <Card data-testid="customer-language-correction">
          <CardHeader>
            <CardTitle>{tc('customer.languageForm.title')}</CardTitle>
            <CardDescription>{tc('customer.languageForm.description')}</CardDescription>
          </CardHeader>
          <CardContent>
            <LanguageCorrectionForm customerId={customer.id} current={customer.management?.preferredLocale ?? null} />
          </CardContent>
        </Card>
      )}

      <Card data-testid="customer-history-integrity">
        <CardHeader>
          <CardTitle>{tc('customer.integrityTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="text-sm">
          {integrity === null ? (
            <p role="status" className="text-neutral-600">{tc('customer.integrityUnavailable')}</p>
          ) : !integrity.valid ? (
            <p role="alert" className="font-medium text-danger">{tc('customer.integrityBroken', { sequence: integrity.firstBrokenSequence ?? 0 })}</p>
          ) : integrity.tailTruncationSuspected ? (
            <p role="alert" className="font-medium text-danger">{tc('customer.integrityTail')}</p>
          ) : (
            <p role="status" className="text-neutral-700">{tc('customer.integrityVerified', { count: integrity.entries })}</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('detail.history')}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          {customer.history.length === 0 && (
            <p className="text-neutral-500">{t('detail.noHistory')}</p>
          )}
          {customer.history.map((h) => (
            <div key={h.id} className="border-b border-neutral-100 pb-2 last:border-0">
              <p className="font-medium text-neutral-900">
                {t(`detail.form.${h.action}`)}{' '}
                <span className="font-normal text-neutral-500">{when(h.createdAt)}</span>
              </p>
              <p className="text-neutral-700">{h.reason}</p>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
