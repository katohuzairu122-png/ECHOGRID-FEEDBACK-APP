import { notFound } from 'next/navigation';
import { getCommunityFeed, sanitizeFeedCursor, sanitizeFeedFilter } from '@/lib/community-feed';
import { getFollowedHandles } from '@/lib/community-follows';
import { getNetworkFeedEnabled } from '@/lib/network-status';
import { getCommunityCapabilities } from '@/lib/community-social';
import { publicMediaUrl } from '@/lib/public-media';
import { CommunityFeedView } from './community-feed-view';
import { ComposerEntry } from './composer-entry';

interface CommunityFeedPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * Community > Feed (read-only foundation). Session protection: app/loyalty/dashboard/layout.tsx and
 * customerApiFetch (401 -> customer login). Reads only GET /network/feed; nothing here writes or publishes.
 */
export default async function CommunityFeedPage({ searchParams }: CommunityFeedPageProps) {
  // Feed disabled (default): the route does not exist for the customer, same as a path that was never built.
  if (!(await getNetworkFeedEnabled())) notFound();
  const params = await searchParams;
  const cursor = sanitizeFeedCursor(params.cursor);
  const filter = sanitizeFeedFilter(params.filter);
  const [result, followed, capabilities] = await Promise.all([getCommunityFeed(cursor, filter), getFollowedHandles(), getCommunityCapabilities()]);
  const logoUrls: Record<string, string> = {};
  if (result.status === 'ready') {
    for (const item of result.data.items) {
      const url = item.contentClass === 'business_post' ? publicMediaUrl(item.businessLogoAssetId) : null;
      if (url) logoUrls[item.handle] = url;
    }
  }
  return (
    <>
      {capabilities.compose !== 'off' && <ComposerEntry />}
      <CommunityFeedView result={result} cursor={cursor} filter={filter} followed={followed} logoUrls={logoUrls} />
    </>
  );
}
