import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ApiError, apiFetch } from '@/lib/api-client';
import { getActiveBusiness } from '@/lib/business';
import { getMyAccess } from '@/lib/permissions';
import { missingMessageKey, type PublicProfileState, type ProfileStage } from '@/lib/business-public-profile-types';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';
import { PublicProfileForm } from './public-profile-form';
import { PublicProfileStatusActions } from './status-actions';

export const dynamic = 'force-dynamic';

const BADGE = { published: 'success', suspended: 'danger', withdrawn: 'warning', unpublished: 'neutral' } as const;
const STAGE_BADGE: Record<ProfileStage, 'success' | 'danger' | 'warning' | 'neutral' | 'accent'> = {
  draft: 'neutral', incomplete: 'warning', ready_to_publish: 'accent', published: 'success', unpublished: 'neutral', restricted: 'danger',
};

/**
 * A11: "Public listing", a sub-page of the dedicated Business Profile (NAV-D01). It is the business's explicit opt-in to public discovery, built on the
 * EXISTING BDPN draft -> review -> publish workflow. The API enforces business-wide access plus profile:edit / profile:submit; this page only presents
 * state. Nothing here exposes customers, staff, finances or private settings.
 */
export default async function PublicListingPage() {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const [t, access] = await Promise.all([getTranslations('dashboard.publicProfile'), getMyAccess()]);

  let state: PublicProfileState | null = null;
  let denied = false;
  try {
    state = await apiFetch<PublicProfileState>('/business-profile', { businessId: business.id });
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) denied = true;
  }

  const back = (
    <p className="text-sm">
      <Link href="/dashboard/profile" className="underline underline-offset-4">{t('back')}</Link>
    </p>
  );

  if (denied) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-2xl font-semibold text-neutral-900">{t('title')}</h1>
        <p role="alert" className="text-sm text-neutral-700">{t('notAllowed')}</p>
        {back}
      </div>
    );
  }
  if (!state) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-2xl font-semibold text-neutral-900">{t('title')}</h1>
        <p role="alert" className="text-sm text-neutral-700">{t('unavailable')}</p>
        {back}
      </div>
    );
  }

  const canSubmit = access.permissions.has('profile:submit');
  const pendingReview = state.open?.status === 'submitted';
  const readiness = state.readiness;
  const content = state.open?.input ?? { websiteUrl: null, translations: [], locations: [] };

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold text-neutral-900">{t('title')}</h1>
        <p className="text-sm text-neutral-500">{t('subtitle')}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">
            {t('statusTitle')}
            {readiness ? (
              <Badge variant={STAGE_BADGE[readiness.stage]} data-testid="publication-stage" data-stage={readiness.stage}>{t(`stage.${readiness.stage}`)}</Badge>
            ) : (
              <Badge variant={BADGE[state.publicationState]}>{t(`state.${state.publicationState}`)}</Badge>
            )}
            {pendingReview ? <Badge variant="accent">{t('pendingReview')}</Badge> : null}
          </CardTitle>
          <CardDescription>{readiness ? t(`stageHelp.${readiness.stage}`) : t(`stateHelp.${state.publicationState}`)}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {readiness && readiness.missing.length > 0 ? (
            <div role="status" data-testid="publication-missing">
              <p className="text-sm font-medium text-neutral-900">{t('missingTitle')}</p>
              <ul className="mt-1 list-disc ps-5 text-sm text-neutral-700">
                {[...new Set(readiness.missing.map((m) => missingMessageKey(m.field)))].map((key) => <li key={key}>{key === 'category' && access.permissions.has('business:manage_settings') ? <Link href="/dashboard/profile#categoryKey" className="font-medium underline underline-offset-4">{t(`missing.${key}`)}</Link> : t(`missing.${key}`)}</li>)}
              </ul>
            </div>
          ) : null}
          <p className="text-sm"><Link href="/dashboard/publishing" className="underline underline-offset-4">{t('publishingLink')}</Link></p>
          {readiness && state.open ? (
            <p className="text-sm"><Link href="/dashboard/profile/public/preview" className="underline underline-offset-4">{t('previewLink')}</Link></p>
          ) : null}
          {state.lastRejection ? (
            <p role="status" className="text-sm text-neutral-700">{t('rejected')}</p>
          ) : null}
          {state.publicationState === 'published' && canSubmit ? <PublicProfileStatusActions intent="withdraw" version={state.version} /> : null}
          {state.publicationState === 'withdrawn' && canSubmit ? <PublicProfileStatusActions intent="republish" version={state.version} /> : null}
          <p className="text-xs text-neutral-500">{t('privacyNote')}</p>
        </CardContent>
      </Card>

      {state.suspended ? null : (
        <Card>
          <CardHeader>
            <CardTitle>{t('editTitle')}</CardTitle>
            <CardDescription>{pendingReview ? t('editWhilePending') : t('editHelp')}</CardDescription>
          </CardHeader>
          <CardContent>
            <PublicProfileForm content={content} version={state.version} canSubmit={canSubmit} publicationState={state.publicationState} defaultLocale={business.defaultLocale ?? 'en'} />
          </CardContent>
        </Card>
      )}
      {back}
    </div>
  );
}
