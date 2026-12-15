import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ApiError, apiFetch } from '@/lib/api-client';
import { getActiveBusiness } from '@/lib/business';
import { getBusinessPosts, summarisePosts } from '@/lib/business-posts';
import { missingMessageKey, type ProfileStage, type PublicProfileState } from '@/lib/business-public-profile-types';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';

export const dynamic = 'force-dynamic';

const STAGE_BADGE: Record<ProfileStage, 'success' | 'danger' | 'warning' | 'neutral' | 'accent'> = {
  draft: 'neutral', incomplete: 'warning', ready_to_publish: 'accent', published: 'success', unpublished: 'neutral', restricted: 'danger',
};

/**
 * BP-03: one place to see the three SEPARATE publication states of a business: its public profile (directory listing), whether its
 * loyalty programme is shown on that listing, and its Community posts. It reads only the existing profile state and own-post list
 * (both enforce their own permissions server-side) and links to the existing screens. It changes nothing and approves nothing.
 */
export default async function PublishingOverviewPage() {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const [t, tp] = await Promise.all([getTranslations('dashboard.publishing'), getTranslations('dashboard.publicProfile')]);

  let profile: PublicProfileState | null = null;
  let profileDenied = false;
  try {
    profile = await apiFetch<PublicProfileState>('/business-profile', { businessId: business.id });
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) profileDenied = true;
  }
  const posts = await getBusinessPosts(business.id);
  const stage = profile?.readiness?.stage;
  const programmeShown = profile?.open?.input.presentation?.publishProgramme;
  const missing = profile?.readiness ? [...new Set(profile.readiness.missing.map((m) => missingMessageKey(m.field)))] : [];
  const counts = posts.state === 'ready' ? summarisePosts(posts.posts) : null;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold text-neutral-900">{t('title')}</h1>
        <p className="text-sm text-neutral-500">{t('subtitle')}</p>
      </div>

      <Card data-testid="publishing-profile">
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">
            {t('profileTitle')}
            {stage ? <Badge variant={STAGE_BADGE[stage]}>{tp(`stage.${stage}`)}</Badge> : null}
          </CardTitle>
          <CardDescription>{t('profileHelp')}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm">
          {profileDenied ? <p role="status">{t('profileDenied')}</p> : !profile ? <p role="alert">{t('unavailable')}</p> : (
            <>
              {missing.length > 0 ? (
                <ul className="list-disc ps-5 text-neutral-700">{missing.map((k) => <li key={k}>{k === 'category' ? <Link href="/dashboard/profile#categoryKey" className="underline underline-offset-4">{tp(`missing.${k}`)}</Link> : tp(`missing.${k}`)}</li>)}</ul>
              ) : null}
              <p><Link href="/dashboard/profile/public" className="font-medium underline underline-offset-4">{t('manageProfile')}</Link></p>
            </>
          )}
        </CardContent>
      </Card>

      <Card data-testid="publishing-loyalty">
        <CardHeader>
          <CardTitle>{t('loyaltyTitle')}</CardTitle>
          <CardDescription>{t('loyaltyHelp')}</CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-neutral-700">
          <p>{programmeShown === true ? t('loyaltyShown') : programmeShown === false ? t('loyaltyHidden') : t('loyaltyUnknown')}</p>
          <p className="mt-2 text-xs text-neutral-600">{t('loyaltyJoinNote')}</p>
        </CardContent>
      </Card>

      <Card data-testid="publishing-posts">
        <CardHeader>
          <CardTitle>{t('postsTitle')}</CardTitle>
          <CardDescription>{t('postsHelp')}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm">
          {counts ? (
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {(['draft', 'awaiting_review', 'live', 'rejected', 'suspended', 'archived'] as const).map((s) => (
                <li key={s} className="rounded-md border border-neutral-200 p-2" data-testid={`posts-count-${s}`}>
                  <span className="block text-xs text-neutral-600">{t(`postStage.${s}`)}</span>
                  <span className="text-lg font-semibold">{counts[s]}</span>
                </li>
              ))}
            </ul>
          ) : <p role={posts.state === 'forbidden' ? 'status' : 'alert'}>{posts.state === 'forbidden' ? t('postsDenied') : t('unavailable')}</p>}
          <p><Link href="/dashboard/community/posts" className="font-medium underline underline-offset-4">{t('managePosts')}</Link></p>
        </CardContent>
      </Card>
    </div>
  );
}
