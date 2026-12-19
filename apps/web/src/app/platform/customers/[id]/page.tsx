import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { CustomerHistoryIntegrityDto, PlatformCustomerDetailDto, PlatformCustomerDto } from '@echo-grid-feedback/shared-types';
import { apiFetch, ApiError } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { EntitySelector } from '@/components/workspace/entity-selector';
import { WorkspaceTabs, resolveTab } from '@/components/workspace/workspace-tabs';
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

/** ADMIN-UX-01E: customer workspace sections (deep-linkable `?tab=`). Each keeps the data and authorization it had on the single long page; no previously restricted personal data is added. */
const TABS = ['overview', 'intelligence', 'reports', 'restrictions', 'history', 'actions'] as const;

export default async function PlatformCustomerDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ tab?: string }>;
}) {
  const { id } = await params;
  const tab = resolveTab((await searchParams)?.tab, TABS);
  const [t, tc, format] = await Promise.all([getTranslations('platform.customers'), getTranslations('platform.console'), getFormatter()]);
  const tw = await getTranslations('platform.console.ws');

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

  const isAdmin = user?.platformRole === 'admin';
  const options = (await apiFetch<PlatformCustomerDto[]>('/platform/customers?limit=100').catch((err: unknown) => {
    if (err instanceof ApiError) return [] as PlatformCustomerDto[];
    throw err;
  })).map((c) => ({ id: c.id, href: `/platform/customers/${c.id}?tab=${tab}`, label: c.maskedPhone }));
  const tabs = TABS.map((tid) => ({ id: tid, label: tw(`customer.${tid}`) }));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold text-neutral-900">{customer.maskedPhone}</h1>
          <p className="text-xs text-neutral-600">{t('detail.privacyNote')}</p>
        </div>
        <EntitySelector currentLabel={customer.maskedPhone} options={options} labels={{ toggle: tw('selectCustomer'), search: tw('selectorSearch'), empty: tw('selectorEmpty') }} />
      </div>
      <WorkspaceTabs label={tw('tabsLabel')} tabs={tabs} current={tab} hrefFor={(tid) => `/platform/customers/${id}?tab=${tid}`} />

      {tab === 'overview' && (
        <>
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

        </>
      )}

      {tab === 'intelligence' && (
        <>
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

          {!customer.intelligence && <p role="status" className="text-sm text-neutral-600">{tw('unavailable')}</p>}
        </>
      )}

      {tab === 'reports' && (
        <Card data-testid="customer-reports-tab">
          <CardHeader>
            <CardTitle>{tw('customer.reports')}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            {customer.management ? (
              <>
                <p>{tc('customer.reportsOpen')}: {customer.management.reportsOpen}</p>
                <p>{tc('customer.reportsTotal')}: {customer.management.reportsTotal}</p>
              </>
            ) : (
              <p role="status" className="text-neutral-600">{tw('unavailable')}</p>
            )}
            {isAdmin && <Link href="/platform/customers/reports" className="font-medium text-brand-700 hover:underline">{tw('openReports')}</Link>}
          </CardContent>
        </Card>
      )}

      {tab === 'restrictions' && (
        <Card data-testid="customer-restrictions-tab">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>{tw('customer.restrictions')}</CardTitle>
              <Badge variant={STATUS_VARIANT[customer.status]}>{t(`status.${customer.status}`)}</Badge>
            </div>
            {customer.limitedUntil && <CardDescription>{t('detail.limitedUntil', { date: when(customer.limitedUntil) })}</CardDescription>}
            {customer.suspendedUntil && <CardDescription>{t('detail.until', { date: when(customer.suspendedUntil) })}</CardDescription>}
          </CardHeader>
          <CardContent className="text-sm">
            <p>{t('detail.warnings')}: {customer.warningCount}</p>
          </CardContent>
        </Card>
      )}

      {tab === 'history' && (
        <>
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
        </>
      )}

      {tab === 'actions' && (
        <>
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

          {!isAdmin && <p role="status" className="text-sm text-neutral-600">{tw('unavailable')}</p>}
        </>
      )}
    </div>
  );
}
