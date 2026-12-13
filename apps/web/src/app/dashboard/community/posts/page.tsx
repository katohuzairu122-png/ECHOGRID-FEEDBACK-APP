import { resolveExistingContentLocale } from '@echo-grid-feedback/shared-types';
import { redirect } from 'next/navigation';
import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import { getActiveBusiness } from '@/lib/business';
import { getBusinessCommunityStatus } from '@/lib/business-community';
import { deriveEligibilityView, getBusinessPosts, getPostEligibility } from '@/lib/business-posts';
import { communityHubGate } from '@/lib/workspace-guard';
import { OverviewPanel, WorkspaceState } from '@/components/workspace/overview-components';
import Link from 'next/link';
import { ResponsibilityNotice } from '../responsibility-notice';
import { publicMediaUrl } from '@/lib/public-media';
import { EligibilityPanel } from './eligibility-panel';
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
          <EligibilityPanel view={deriveEligibilityView(eligibility, publishingOpen)} eligibility={eligibility} />
          <p className="mt-2 text-xs text-neutral-600">{t('moderationNote')}</p>
          <p className="mt-1 text-xs"><Link href="/dashboard/community/notices" className="font-medium underline underline-offset-4">{tp('noticesLink')}</Link></p>
          <div className="mt-3">
            <PostsManager
              businessName={business.name}
              identity={{ logoUrl: publicMediaUrl(eligibility?.identity?.logoAssetId), verified: eligibility?.identity?.verified === true }}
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
