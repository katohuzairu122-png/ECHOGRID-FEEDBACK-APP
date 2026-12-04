import { getTranslations } from 'next-intl/server';
import { canConfigureProgramme, canReversePurchase, classifyWorkspace, getMyAccess } from '@/lib/permissions';
import { LoyaltySubnavLinks } from './loyalty-subnav-links';
import styles from './loyalty-visual.module.css';

/** Shared staff navigation across account, tier, campaign, QR and settings screens. */
export async function LoyaltySubnav() {
  const t = await getTranslations('loyalty.staff.subnav');
  const access = await getMyAccess();
  // Counter staff work from Serve customers; the administrative sub-navigation is not shown to them.
  if (classifyWorkspace(access) === 'cashier') return null;
  const configure = canConfigureProgramme(access);
  const reverse = canReversePurchase(access);
  const items = [
    { href: '/dashboard/loyalty', label: t('accounts') },
    ...(configure ? [{ href: '/dashboard/loyalty/customers', label: t('customers') }, { href: '/dashboard/loyalty/segments', label: t('segments') }] : []),
    ...(configure
      ? [
          { href: '/dashboard/loyalty/programme', label: t('programme') },
          { href: '/dashboard/loyalty/card', label: t('card') },
          { href: '/dashboard/loyalty/automation', label: t('automation') },
          { href: '/dashboard/loyalty/kiosks', label: t('kiosks') },
          { href: '/dashboard/loyalty/integrations', label: t('integrations') },
          { href: '/dashboard/loyalty/communications', label: t('communications') },
          { href: '/dashboard/loyalty/analytics', label: t('analytics') },
          { href: '/dashboard/loyalty/tiers', label: t('tiers') },
          { href: '/dashboard/loyalty/rewards', label: t('rewards') },
        ]
      : []),
    ...(reverse ? [{ href: '/dashboard/loyalty/purchases', label: t('purchases') }] : []),
    ...(access.permissions.has('cashier:manage') ? [{ href: '/dashboard/loyalty/cashiers', label: t('cashiers') }] : []),
    { href: '/dashboard/loyalty/redeem', label: t('redeem') },
    { href: '/dashboard/loyalty/scan', label: t('customerQr') },
    { href: '/dashboard/settlements', label: t('settlements') },
    { href: '/dashboard/loyalty/settings', label: t('settings') },
  ];
  return (
    <nav className={styles.subnav} aria-label={t('navigationLabel')}>
      <LoyaltySubnavLinks items={items} />
    </nav>
  );
}
