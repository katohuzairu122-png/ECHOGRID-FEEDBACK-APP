import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { PlatformBusinessDto, PlatformTeamMemberDto } from '@echo-grid-feedback/shared-types';
import { apiFetch, ApiError } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import { EntitySelector } from '@/components/workspace/entity-selector';
import { WorkspaceTabs, resolveTab } from '@/components/workspace/workspace-tabs';
import { ParticipationOverview } from './participation-overview';
import { ExitAssessment } from './exit-assessment';
import { StatusForm } from './status-form';
import { ImpersonateButton } from './impersonate-button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';

interface BusinessDetailPageProps {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ tab?: string }>;
}

/** ADMIN-UX-01D: the business workspace sections. The tab is a deep-linkable query parameter; every section keeps the same authorization it had on the single long page. */
const TABS = ['overview', 'verification', 'subscription', 'network', 'actions', 'history'] as const;

type VerificationSummary = { status: { state: string; expiresAt: string | null } };

const STATUS_BADGE_VARIANT: Record<PlatformBusinessDto['status'], 'success' | 'danger' | 'neutral'> = {
  active: 'success',
  suspended: 'danger',
  archived: 'neutral',
};

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs font-medium text-neutral-500">{label}</p>
      <p className="text-neutral-900">{value}</p>
    </div>
  );
}

export default async function BusinessDetailPage({ params, searchParams }: BusinessDetailPageProps) {
  const { id } = await params;
  const tab = resolveTab((await searchParams)?.tab, TABS);
  // Two translators: t for this page's own detail.* keys, tStatus reusing
  // the directory's filters.status* labels (same three words, not worth a
  // third copy) -- next-intl scopes a translator to exactly the namespace
  // it's given, so reaching a sibling namespace needs its own call, not a
  // longer key path off t.
  const [t, tStatus, format, tw, tv] = await Promise.all([
    getTranslations('platform.businesses.detail'),
    getTranslations('platform.businesses.filters'),
    getFormatter(),
    getTranslations('platform.console.ws'),
    getTranslations('platform.verification'),
  ]);

  let business: PlatformBusinessDto;
  try {
    business = await apiFetch<PlatformBusinessDto>(`/platform/businesses/${id}`);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    throw err;
  }

  // Parallel: getCurrentUser() is React.cache()'d (lib/platform.ts) and was
  // already called once by platform/layout.tsx's auth guard on this same
  // request -- this is a free cache hit, not a second /auth/me round trip.
  const [user, team] = await Promise.all([
    getCurrentUser(),
    apiFetch<PlatformTeamMemberDto[]>(`/platform/businesses/${id}/team`),
  ]);

  const statusLabelKeys: Record<PlatformBusinessDto['status'], string> = {
    active: 'statusActive',
    suspended: 'statusSuspended',
    archived: 'statusArchived',
  };

  const isAdmin = user?.platformRole === 'admin';
  const canImpersonate = user?.platformRole === 'support' || isAdmin;
  const options = (await apiFetch<PlatformBusinessDto[]>('/platform/businesses?limit=100').catch((err: unknown) => {
    if (err instanceof ApiError) return [] as PlatformBusinessDto[];
    throw err;
  })).map((b) => ({ id: b.id, href: `/platform/businesses/${b.id}?tab=${tab}`, label: b.name, hint: `/${b.slug}` }));
  // The verification review is administrator-only (the API enforces it again); a read failure is shown as unavailable, never as a state.
  const verification = tab === 'verification' && isAdmin
    ? await apiFetch<VerificationSummary>(`/platform/business-verifications/${id}`, { cache: 'no-store' }).catch((err: unknown) => {
        if (err instanceof ApiError) return null;
        throw err;
      })
    : null;
  const tabs = TABS.map((tid) => ({ id: tid, label: tw(`business.${tid}`) }));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold text-neutral-900">{business.name}</h1>
            <Badge variant={STATUS_BADGE_VARIANT[business.status]}>{tStatus(statusLabelKeys[business.status])}</Badge>
          </div>
          <p className="text-xs text-neutral-600">/{business.slug}</p>
        </div>
        <EntitySelector currentLabel={business.name} options={options} labels={{ toggle: tw('selectBusiness'), search: tw('selectorSearch'), empty: tw('selectorEmpty') }} />
      </div>
      <WorkspaceTabs label={tw('tabsLabel')} tabs={tabs} current={tab} hrefFor={(tid) => `/platform/businesses/${id}?tab=${tid}`} />

      {tab === 'overview' && (
        <Card>
          <CardHeader>
            <CardTitle>{t('overviewTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
            <Field label={t('legalNameLabel')} value={business.legalName ?? t('notSet')} />
            <Field label={t('industryLabel')} value={business.industry ?? t('notSet')} />
            <Field label={t('localeLabel')} value={business.defaultLocale} />
            <Field label={t('currencyLabel')} value={business.defaultCurrency} />
            <Field label={t('timezoneLabel')} value={business.defaultTimezone} />
            <Field label={t('createdLabel')} value={format.dateTime(new Date(business.createdAt), 'short')} />
            <Field label={t('teamTitle')} value={tw('teamCount', { count: team.length })} />
          </CardContent>
        </Card>
      )}

      {tab === 'verification' && (
        <Card data-testid="business-verification-tab">
          <CardHeader>
            <CardTitle>{tw('business.verification')}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            {!isAdmin ? (
              <p role="status" className="text-neutral-600">{tw('unavailable')}</p>
            ) : verification ? (
              <>
                <p>{tw('verificationState')}: <strong>{tv(`state.${verification.status.state}` as 'state.unverified')}</strong></p>
                <Link href={`/platform/business-verifications/${id}`} className="font-medium text-brand-700 hover:underline">{tw('openVerification')}</Link>
              </>
            ) : (
              <p role="status" className="text-neutral-600">{tw('unavailable')}</p>
            )}
          </CardContent>
        </Card>
      )}

      {tab === 'subscription' && (
        <Card data-testid="business-subscription-tab">
          <CardHeader>
            <CardTitle>{tw('business.subscription')}</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            <Link href="/platform/billing" className="font-medium text-brand-700 hover:underline">{tw('openBilling')}</Link>
          </CardContent>
        </Card>
      )}

      {tab === 'network' && (
        <>
          <ParticipationOverview businessId={business.id} />
          {isAdmin && <ExitAssessment businessId={business.id} />}
        </>
      )}

      {tab === 'actions' && (
        <>
          {isAdmin && (
            <Card>
              <CardHeader>
                <CardTitle>{t('statusForm.title')}</CardTitle>
                <CardDescription>{t('statusForm.description')}</CardDescription>
              </CardHeader>
              <CardContent>
                <StatusForm business={business} />
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeader>
              <CardTitle>{t('teamTitle')}</CardTitle>
              <CardDescription>{t('teamDescription')}</CardDescription>
            </CardHeader>
            <CardContent>
              {team.length === 0 ? (
                <p className="text-sm text-neutral-500">{t('teamEmpty')}</p>
              ) : (
                <ul className="flex flex-col divide-y divide-neutral-100">
                  {team.map((member) => (
                    <li key={member.id} className="flex min-h-12 items-center justify-between gap-4 py-2">
                      <div>
                        <p className="text-sm font-medium text-neutral-900">{member.userFullName}</p>
                        <p className="text-xs text-neutral-500">
                          {member.userEmail} · {member.roleName}
                        </p>
                      </div>
                      {canImpersonate && (
                        <ImpersonateButton businessId={business.id} userId={member.userId} userName={member.userFullName} />
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </>
      )}

      {tab === 'history' && (
        <Link href={`/platform/audit-log?businessId=${business.id}`} className="inline-flex min-h-11 items-center text-sm font-medium text-brand-700 hover:underline">
          {t('viewAuditLog')}
        </Link>
      )}
    </div>
  );
}
