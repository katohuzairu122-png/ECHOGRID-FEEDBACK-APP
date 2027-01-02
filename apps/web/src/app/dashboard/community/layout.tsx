import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { getActiveBusiness } from '@/lib/business';
import { communityHubGate } from '@/lib/workspace-guard';
import styles from '@/components/workspace/workspace.module.css';
import { CommunityTabs, type CommunityTab } from './community-tabs';

/**
 * BCOMM-01: the single business Community hub. Gated for business managers only (cashiers go to Serve customers); opening it is read-only: it
 * enrolls nobody, records no consent, publishes nothing and changes no setting. Mandatory onboarding stays at /dashboard.
 */
export default async function CommunityLayout({ children }: { children: React.ReactNode }) {
  const blocked = await communityHubGate();
  if (blocked) return blocked;
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  const [t, nav] = await Promise.all([getTranslations('businessCommunity'), getTranslations('dashboard.nav')]);
  const items: CommunityTab[] = [
    { href: '/dashboard/community', label: nav('community'), icon: 'community' },
    { href: '/dashboard/community/participation', label: t('tabs.participation'), icon: 'participation' },
    { href: '/dashboard/community/posts', label: t('tabs.posts'), icon: 'posts' },
    { href: '/dashboard/community/insights', label: t('tabs.insights'), icon: 'insights' },
    { href: '/dashboard/community/notices', label: t('tabs.notices'), icon: 'notices' },
  ];
  return (
    <div className={styles.overview} data-testid="community-hub">
      <header className={styles.pageHeading}>
        <div>
          <p className={styles.eyebrow} data-testid="community-business-name">{business.name}</p>
          <h1>{t('title')}</h1>
        </div>
      </header>
      <CommunityTabs items={items} label={t('tabs.label')} />
      {children}
    </div>
  );
}
