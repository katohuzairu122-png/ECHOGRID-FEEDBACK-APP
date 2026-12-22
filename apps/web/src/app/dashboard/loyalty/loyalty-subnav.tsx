import { getTranslations } from 'next-intl/server';
import { canConfigureProgramme, canReversePurchase, classifyWorkspace, getMyAccess, type MyAccess } from '@/lib/permissions';
import { LoyaltySubnavLinks } from './loyalty-subnav-links';

type SubnavKey = 'accounts' | 'customers' | 'segments' | 'programme' | 'card' | 'automation' | 'kiosks' | 'integrations' | 'communications'
  | 'analytics' | 'tiers' | 'rewards' | 'purchases' | 'redeem' | 'customerQr' | 'settlements' | 'settings';

/** The Loyalty sections the effective permissions allow (presentation only; each page and the API check again). Also feeds tutorial eligibility. */
export function loyaltySubnavEntries(access: MyAccess): { href: string; key: SubnavKey }[] {
  if (classifyWorkspace(access) === 'cashier') return [];
  const configure = canConfigureProgramme(access);
  const reverse = canReversePurchase(access);
  return [
    { href: '/dashboard/loyalty', key: 'accounts' },
    ...(configure ? [{ href: '/dashboard/loyalty/customers', key: 'customers' as const }, { href: '/dashboard/loyalty/segments', key: 'segments' as const }] : []),
    ...(configure
      ? ([
          ['/dashboard/loyalty/programme', 'programme'],
          ['/dashboard/loyalty/card', 'card'],
          ['/dashboard/loyalty/automation', 'automation'],
          ['/dashboard/loyalty/kiosks', 'kiosks'],
          ['/dashboard/loyalty/integrations', 'integrations'],
          ['/dashboard/loyalty/communications', 'communications'],
          ['/dashboard/loyalty/analytics', 'analytics'],
          ['/dashboard/loyalty/tiers', 'tiers'],
          ['/dashboard/loyalty/rewards', 'rewards'],
        ] as const).map(([href, key]) => ({ href, key }))
      : []),
    ...(reverse ? [{ href: '/dashboard/loyalty/purchases', key: 'purchases' as const }] : []),
    { href: '/dashboard/loyalty/redeem', key: 'redeem' },
    { href: '/dashboard/loyalty/scan', key: 'customerQr' },
    // UGS-01D: Orphan Settlement lives here, under Loyalty management, not in the primary navigation.
    ...(access.permissions.has('settlement:view') ? [{ href: '/dashboard/settlements', key: 'settlements' as const }] : []),
    { href: '/dashboard/loyalty/settings', key: 'settings' },
  ];
}

/** Shared staff navigation across account, tier, campaign, QR and settings screens. */
export async function LoyaltySubnav() {
  const t = await getTranslations('loyalty.staff.subnav');
  const nav = await getTranslations('dashboard.nav');
  const access = await getMyAccess();
  // Counter staff work from Serve customers; the administrative sub-navigation is not shown to them.
  if (classifyWorkspace(access) === 'cashier') return null;
  const items = loyaltySubnavEntries(access).map(({ href, key }) => ({ href, label: t(key) }));
  return (
    <LoyaltySubnavLinks label={t('navigationLabel')} items={items} />
  );
}
