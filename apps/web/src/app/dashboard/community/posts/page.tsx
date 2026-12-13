import { resolveExistingContentLocale } from '@echo-grid-feedback/shared-types';
import { redirect } from 'next/navigation';
import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import { getActiveBusiness } from '@/lib/business';
import { getBusinessCommunityStatus } from '@/lib/business-community';
import { getBusinessPosts, getPostEligibility } from '@/lib/business-posts';
import { communityHubGate } from '@/lib/workspace-guard';
import { OverviewPanel, WorkspaceState } from '@/components/workspace/overview-components';
import Link from 'next/link';
import { ResponsibilityNotice } from '../responsibility-notice';
import { PostsManager } from './posts-manager';

/**
 * My Posts (BCOMM-03). The business's own Community posts: drafts, posts awaiting platform review, live, rejected (with the moderator's reason),
 * suspended and archived. Writing (composer, submit, archive) is offered only while the SERVER reports publishing open AND the user may manage
 * posts; either way the API re-checks everything. When publishing is closed the history stays readable and nothing can be changed.
 */
export default async function CommunityPostsPage() {
  const blocked = await communityHubGate();
  if (blocked) return blocked;
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const [t, tp, rollout, posts, eligibility, locale, format] = await Promise.all([
    getTranslations('businessCommunity.posts'), getTranslations('dashboard.communityPosts'), getBusinessCommunityStatus(business.id), getBusinessPosts(business.id), getPostEligibility(business.id), getLocale(), getFormatter(),
  ]);
  const publishingOpen = rollout.state === 'ready' && rollout.status.publishing === 'open';
  return (
    <OverviewPanel title={t('title')}>
      <p className="text-sm text-neutral-600">{t('description')}</p>
      {posts.state === 'forbidden' ? (
        <WorkspaceState>{t('forbidden')}</WorkspaceState>
      ) : posts.state === 'unavailable' ? (
        <WorkspaceState>{t('unavailableTitle')}</WorkspaceState>
      ) : (
        <>
          {!publishingOpen ? <WorkspaceState>{rollout.state === 'ready' ? t('closed') : t('statusUnknown')}</WorkspaceState> : null}
          {eligibility ? (
            <section aria-labelledby="post-eligibility" className="mt-3 rounded-md border border-neutral-200 p-3 text-sm">
              <h2 id="post-eligibility" className="font-medium">{t('eligibility.title')}</h2>
              <p className="mt-1" role="status">{t(eligibility.canSubmit ? 'eligibility.ready' : 'eligibility.draftsOnly')}</p>
              {eligibility.missing.length > 0 ? (
                <ul className="mt-2 list-disc ps-5">
                  {eligibility.missing.map((m) => (
                    <li key={m}>{m === 'profile_published' ? t(`eligibility.profile.${eligibility.publicationState}`) : t('eligibility.inactive')}</li>
                  ))}
                </ul>
              ) : null}
              {!eligibility.profilePublished ? (
                <Link href="/dashboard/profile/public" className="mt-2 inline-block font-medium underline underline-offset-4">{t('eligibility.manageProfile')}</Link>
              ) : null}
              <p className="mt-2 text-xs text-neutral-600">{t('eligibility.b2bNote')}</p>
            </section>
          ) : null}
          <p className="mt-2 text-xs text-neutral-600">{t('moderationNote')}</p>
          <p className="mt-1 text-xs"><Link href="/dashboard/community/notices" className="font-medium underline underline-offset-4">{tp('noticesLink')}</Link></p>
          <div className="mt-3">
            <PostsManager
              businessName={business.name}
              posts={posts.posts}
              writable={publishingOpen}
              defaultLocale={['en', 'fr', 'es', 'ar'].includes(business.defaultLocale ?? '') ? business.defaultLocale! : resolveExistingContentLocale(locale)}
              formatDate={Object.fromEntries(posts.posts.map((p) => [p.handle, format.dateTime(new Date(p.publishedAt ?? p.createdAt), { dateStyle: 'medium' })]))}
            />
          </div>
          <ResponsibilityNotice />
        </>
      )}
    </OverviewPanel>
  );
}
