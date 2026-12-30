import { getTranslations } from 'next-intl/server';
import type { BusinessDto } from '@echo-grid-feedback/shared-types';
import { PreviewLanguageSelector } from '@/components/preview-language-selector';
import { ThemeToggle } from '@/components/theme/theme-toggle';
import { BusinessSwitcher } from './business-switcher';
import { logoutAction } from '@/lib/actions/auth';
import { Button } from '@/components/ui';
import { PwaInstallButton } from '@/components/pwa-install-button';
import {
  WorkspaceNavigation,
  type WorkspaceNavItem,
  type WorkspaceNavGroup,
} from '@/components/workspace/workspace-navigation';
import { BusinessAvatar } from '@/components/rich-content/business-avatar';
import { getBusinessLogoUrl } from '@/lib/business-logo';
import { businessLanding, canViewCommunityHub, classifyWorkspace, getMyAccess } from '@/lib/permissions';
import { CASHIER_HOME, COMMUNITY_HOME, OVERVIEW_HOME } from '@/lib/workspace-guard';
import { HELP_ROUTES } from '@/lib/guidance/routes';
import { loyaltySubnavEntries } from './loyalty/loyalty-subnav';
import { relocatedLoyaltyEntries } from './loyalty/loyalty-navigation';

/** Permission each management destination needs to appear. Presentation only: the API enforces each one. */
const REQUIRED: Record<string, string | undefined> = {
  // '/dashboard/community' is gated by canViewCommunityHub (any of several permissions), not by a single key.
  '/dashboard/loyalty/scan': 'loyalty:serve',
  '/dashboard/feedback': 'feedback:view',
  '/dashboard/loyalty': 'loyalty:accounts:view',
  '/dashboard/analytics': 'analytics:view',
  '/dashboard/branches': 'branches:view',
  '/dashboard/settlements': 'settlement:view',
  '/dashboard/surveys': 'survey:view',
  '/dashboard/messages': 'messages:view',
  '/dashboard/notifications': 'notifications:view',
  '/dashboard/settings': 'business:manage_settings',
  '/dashboard/settings/team': 'team:view',
  '/dashboard/billing': 'billing:view',
  '/dashboard/network': 'b2b:view',
};

/** The destinations the current account may use (OD-02 C): the SAME authorized list drives the navigation and the overview shortcuts. Presentation only: the API enforces each one. */
export async function authorizedBusinessItems(platformConsole = false) {
  const [t, access, legal, guide, tl, analytics] = await Promise.all([
    getTranslations('dashboard'), getMyAccess(), getTranslations('legal.footer'),
    getTranslations('loyalty.guidance'), getTranslations('loyalty.staff.subnav'), getTranslations('loyalty.loyaltyAnalytics'),
  ]);
  const kind = classifyWorkspace(access);
  const support: WorkspaceNavItem = { href: '/support', label: t('nav.support'), icon: 'chat' };
  // TPAS-07: promote the same previously permitted secondary routes to business workspaces, not the shortcut grid.
  const secondary: WorkspaceNavItem[] = relocatedLoyaltyEntries(loyaltySubnavEntries(access)).map(({ href, key }) => ({
    href, label: key === 'analytics' ? `${t('nav.loyalty')} · ${analytics('title')}` : tl(key), icon: key === 'segments' ? 'users' : key === 'analytics' ? 'chart' : key === 'communications' || key === 'automation' ? 'chat' : 'settings',
    menuOnly: true,
  }));

  // UGS-01D: loyalty first, in the Owner's order: Loyalty, Serve customers, Community, Business Network, Messages, Feedback and Surveys,
  // Analytics, Business Management, Settings and Billing. Every existing destination keeps its route; only the order and grouping change.
  const all: WorkspaceNavItem[] = [
    { href: '/dashboard/loyalty', label: t('nav.loyalty'), icon: 'star' },
    { href: '/dashboard/loyalty/scan', label: t('nav.serve'), icon: 'qr', hardNavigation: true },
    { href: COMMUNITY_HOME, label: t('nav.community'), icon: 'users' },
    { href: '/dashboard/network', label: t('nav.businessNetwork'), icon: 'users' },
    {
      href: '/dashboard/messages',
      label: t('nav.messages'),
      icon: 'chat',
      badgeSource: 'staff-messages',
    },
    { href: '/dashboard/notifications', label: t('nav.notifications'), icon: 'bell' },
    { href: '/dashboard/feedback', label: t('nav.feedback'), icon: 'chat' },
    { href: '/dashboard/surveys', label: t('nav.surveys'), icon: 'chart' },
    { href: '/dashboard/analytics', label: t('nav.analytics'), icon: 'chart' },
    { href: OVERVIEW_HOME, label: guide('nav.dashboard'), icon: 'store' },
    // NAV-D01: the business profile is its own destination (account menu), not a Settings sub-section.
    { href: '/dashboard/profile', label: t('nav.profile'), icon: 'users' },
    { href: '/dashboard/branches', label: t('nav.branches'), icon: 'store' },
    // Orphan Settlement is under Loyalty management (loyalty sub-navigation); listed here only for an account that can see settlements but not Loyalty.
    ...(!access.permissions.has('loyalty:accounts:view') && access.permissions.has('settlement:view') ? [{ href: '/dashboard/settlements', label: t('nav.settlements'), icon: 'gift' as const }] : []),
    { href: '/dashboard/settings/team', label: t('nav.team'), icon: 'users' },
    { href: '/dashboard/settings', label: t('nav.settings'), icon: 'settings' },
    { href: '/dashboard/billing', label: t('nav.billing'), icon: 'shield' },
    { href: HELP_ROUTES.business, label: guide('launcher.center'), icon: 'check' },
    // NAV-D03: platform admins reach their console from the Menu too. Presentation only: /platform re-checks the role.
    ...(platformConsole
      ? [{ href: '/platform', label: t('nav.platformConsole'), icon: 'shield' as const }]
      : []),
    support,
    { href: '/legal', label: legal('center'), icon: 'shield' },
    ...secondary,
  ];

  // One counter entry: "Serve customers". The Cashier app page (open/install the cashier app, sign-in sessions, activity, cashier accounts) is reached
  // from inside Serve customers, not from a second tab.
  // Cashier: Serve customers is the home and the only workspace; no administrative navigation at all.
  // Unavailable (permissions unconfirmed): nothing privileged is implied; only support and sign-out.
  // Management: only destinations the effective permissions allow.
  const items: WorkspaceNavItem[] =
    kind === 'cashier'
      ? [{ href: CASHIER_HOME, label: t('nav.serve'), icon: 'qr', hardNavigation: true }, { href: HELP_ROUTES.business, label: guide('launcher.center'), icon: 'check' }, support]
      : kind === 'unavailable'
        ? [support]
        : all.filter((item) => {
            if (item.href === COMMUNITY_HOME) return canViewCommunityHub(access);
            if (item.href === '/dashboard/profile' || item.href === '/platform' || item.href === '/legal' || item.href === HELP_ROUTES.business) return true;
            const need = REQUIRED[item.href];
            return !need || access.permissions.has(need);
          });

  return { items, kind, access };
}

export async function DashboardNav({ platformConsole = false, businessName, businesses = [], activeBusinessId, prepared }: { platformConsole?: boolean; businessName?: string; businesses?: BusinessDto[]; activeBusinessId?: string; prepared?: Awaited<ReturnType<typeof authorizedBusinessItems>> } = {}) {
  const [logoUrl, t, guide, tl, { items, kind, access }] = await Promise.all([
    activeBusinessId && businessName ? getBusinessLogoUrl(activeBusinessId) : null,
    getTranslations('dashboard'), getTranslations('loyalty.guidance.nav'), getTranslations('loyalty.staff.subnav'),
    prepared ?? authorizedBusinessItems(platformConsole),
  ]);
  const groups: WorkspaceNavGroup[] = [
    { id: 'operations', label: t('overview.loyalty'), hrefs: ['/dashboard/loyalty', '/dashboard/loyalty/scan'] },
    { id: 'community', label: t('nav.community'), hrefs: [COMMUNITY_HOME, '/dashboard/network', '/dashboard/messages', '/dashboard/notifications'] },
    { id: 'communication', label: tl('communications'), hrefs: ['/dashboard/loyalty/communications', '/dashboard/loyalty/automation'] },
    { id: 'customers', label: tl('customers'), hrefs: ['/dashboard/loyalty/segments'] },
    { id: 'insights', label: guide('insights'), hrefs: ['/dashboard/feedback', '/dashboard/surveys', '/dashboard/analytics', '/dashboard/loyalty/analytics'] },
    { id: 'business', label: guide('businessManagement'), hrefs: [OVERVIEW_HOME, '/dashboard/profile', '/dashboard/branches', '/dashboard/settlements', '/dashboard/settings/team'] },
    { id: 'settings', label: guide('settingsBilling'), hrefs: ['/dashboard/settings', '/dashboard/loyalty/integrations', '/dashboard/loyalty/kiosks', '/dashboard/billing', HELP_ROUTES.business, '/platform', '/support', '/legal'] },
  ];

  return (
    <WorkspaceNavigation
      {...(kind === 'management' ? { groups, ...(businessName ? {
        menuHeader: (
          <div className="flex items-center gap-3 px-3 py-2">
            <BusinessAvatar name={businessName} logoUrl={logoUrl} size={40} alt={businessName} />
            <div className="min-w-0"><p className="text-base font-semibold break-words">{businessName}</p><p className="text-xs opacity-80">{t('overview.workspace')}</p></div>
          </div>
        ),
      } : {}) } : {})}
      home={businessLanding(access)}
      {...(kind === 'cashier'
        ? { primaryCount: 1 }
        : kind === 'management'
          ? {
              // Owner order (2026-12-23): Home (Business overview), Loyalty, then the Menu; everything else, including Serve customers and Messages, lives in the Menu.
              primaryHrefs: [OVERVIEW_HOME, '/dashboard/loyalty']
                .filter((href) => items.some((item) => item.href === href)),
            }
          : {})}
      label={t('overview.workspace')}
      menuLabel={t('nav.menu')}
      moreLabel={t('nav.menuTitle')}
      closeLabel={t('nav.close')}
      items={items}
      utilities={
        <>
          {/* OD-03 4: account controls live in the Menu, not in the page header. */}
          <div className="flex items-center gap-2" data-account-controls="">
            <PreviewLanguageSelector toolbar />
            <ThemeToggle className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-current/20 hover:bg-current/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600" />
          </div>
          {activeBusinessId && <BusinessSwitcher businesses={businesses} activeBusinessId={activeBusinessId} />}
          <PwaInstallButton label={t('nav.installApp')} iosHint={t('nav.installIosHint')} />
          <form action={logoutAction}>
            <Button type="submit" variant="ghost">
              {t('nav.logout')}
            </Button>
          </form>
        </>
      }
    />
  );
}
