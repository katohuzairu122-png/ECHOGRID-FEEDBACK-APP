import { getTranslations } from 'next-intl/server';
import { canConfigureProgramme, canReversePurchase, classifyWorkspace, getMyAccess, type MyAccess } from '@/lib/permissions';
import { isImpersonating } from '@/lib/session';
import { LoyaltySubnavLinks } from './loyalty-subnav-links';

import { groupLoyaltyNavigation, type LoyaltyEntry } from './loyalty-navigation';

/** The Loyalty sections the effective permissions allow (presentation only; each page and the API check again). Also feeds tutorial eligibility. */
export function loyaltySubnavEntries(access: MyAccess): LoyaltyEntry[] {
  if (classifyWorkspace(access) !== 'management') return [];
  const configure = canConfigureProgramme(access);
  const reverse = canReversePurchase(access);
  return [
    { href: '/dashboard/loyalty/accounts', key: 'accounts' },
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

/** Stable route inventory above still feeds guidance and relocated destinations. */
export function loyaltySections(access: MyAccess) {
  return groupLoyaltyNavigation(loyaltySubnavEntries(access), classifyWorkspace(access) === 'management' && access.permissions.has('loyalty:accounts:view'));
}

/** Five primary sections, with only the active section's child links shown. */
export async function LoyaltySubnav() {
  const t = await getTranslations('loyalty.staff.subnav');
  const [access, impersonating] = await Promise.all([getMyAccess(), isImpersonating()]);
  // Counter staff work from Serve customers; the administrative sub-navigation is not shown to them.
  if (classifyWorkspace(access) !== 'management') return null;
  const items = loyaltySections(access).map(({ href, key, entries, matchHrefs }) => ({
    href, label: t(key), matchHrefs, children: entries.map((entry) => ({ href: entry.href, label: t(entry.key) })),
  }));
  return (
    <LoyaltySubnavLinks label={t('navigationLabel')} detailLabel={t('sectionActions')} items={items} headerMenu={!impersonating && access.permissions.has('loyalty:accounts:view')} />
  );
}
