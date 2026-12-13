import { getNetworkFeedEnabled } from '@/lib/network-status';
import { getCommunityCapabilities } from '@/lib/community-social';
import { CommunitySectionNav } from './community-section-nav';
import styles from './community-sections.module.css';

/**
 * One Community entry in the customer navigation. The section control (Points & Membership, Feed) is rendered only
 * while the Network Feed flag is on; with it off Community is exactly the Points & Membership page. Session gate:
 * parent layout.
 */
export default async function CommunityLayout({ children }: { children: React.ReactNode }) {
  const showFeed = await getNetworkFeedEnabled();
  // MEDIA-02B: each social section derives from ITS OWN capability probe. A closed control hides only that section; a failing notifications service
  // can no longer hide New post, People or Journeys (they were all keyed to the notifications unread-count before).
  const capabilities = showFeed ? await getCommunityCapabilities() : null;
  return (
    <div className={styles.frame}>
      <CommunitySectionNav showFeed={showFeed} capabilities={capabilities} />
      {children}
    </div>
  );
}
