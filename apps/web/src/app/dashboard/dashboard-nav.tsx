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
import { canViewCommunityHub, classifyWorkspace, getMyAccess } from '@/lib/permissions';
import { CASHIER_HOME, COMMUNITY_HOME, OVERVIEW_HOME } from '@/lib/workspace-guard';
import { managementHome } from '@/lib/workspace-access';

export const HELP_HREF = '/dashboard/help';
/** Reached from Loyalty management (the Loyalty sub-navigation), not from the primary navigation. */
export const SETTLEMENTS_HREF = '/dashboard/settlements';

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
  const t = await getTranslations('dashboard');
  const access = await getMyAccess();
  const kind = classifyWorkspace(access);
  const legal = await getTranslations('legal.footer');
  const support: WorkspaceNavItem = { href: '/support', label: t('nav.support'), icon: 'chat' };

  // BCOMM-01: Community is the FIRST item (one entry, no duplicates). Customers and rewards live inside Loyalty, so Loyalty carries them; the
  // Business Overview keeps its own destination. The mobile bar shows the first three items plus More, so it reads Community, Loyalty, Feedback.
  // UGS-01D: loyalty-first order (Loyalty, Serve customers, Community, Business Network, Messages, Feedback and Surveys, Analytics, Business
  // Management, Settings and Billing). Orphan settlement stays a registered route (page titles, deep links) but is reached from Loyalty management.
  const guidance = await getTranslations('guidance.nav');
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
    { href: OVERVIEW_HOME, label: t('overview.title'), icon: 'store' },
    { href: '/dashboard/branches', label: t('nav.branches'), icon: 'store' },
    { href: '/dashboard/settings/team', label: t('nav.team'), icon: 'users' },
    { href: '/dashboard/settings', label: t('nav.settings'), icon: 'settings' },
    { href: '/dashboard/billing', label: t('nav.billing'), icon: 'shield' },
    { href: SETTLEMENTS_HREF, label: t('nav.settlements'), icon: 'gift' },
    // NAV-D01: the business profile is its own destination (account menu), not a Settings sub-section.
    { href: '/dashboard/profile', label: t('nav.profile'), icon: 'users' },
    // NAV-D03: platform admins reach their console from the Menu too. Presentation only: /platform re-checks the role.
    ...(platformConsole
      ? [{ href: '/platform', label: t('nav.platformConsole'), icon: 'shield' as const }]
      : []),
    { href: HELP_HREF, label: guidance('help'), icon: 'chat' },
    support,
    { href: '/legal', label: legal('center'), icon: 'shield' },
  ];

  // One counter entry: "Serve customers". The Cashier app page (open/install the cashier app, sign-in sessions, activity, cashier accounts) is reached
  // from inside Serve customers, not from a second tab.
  // Cashier: Serve customers is the home and the only workspace; no administrative navigation at all.
  // Unavailable (permissions unconfirmed): nothing privileged is implied; only support and sign-out.
  // Management: only destinations the effective permissions allow.
  const items: WorkspaceNavItem[] =
    kind === 'cashier'
      ? [{ href: CASHIER_HOME, label: t('nav.serve'), icon: 'qr', hardNavigation: true }, support]
      : kind === 'unavailable'
        ? [support]
        : all.filter((item) => {
            if (item.href === COMMUNITY_HOME) return canViewCommunityHub(access);
            if (item.href === '/dashboard/profile' || item.href === HELP_HREF || item.href === '/platform' || item.href === '/legal') return true;
            const need = REQUIRED[item.href];
            return !need || access.permissions.has(need);
          });

  return { items, kind, access };
}

export async function DashboardNav({ platformConsole = false, businessName, businesses = [], activeBusinessId }: { platformConsole?: boolean; businessName?: string; businesses?: BusinessDto[]; activeBusinessId?: string } = {}) {
  const t = await getTranslations('dashboard');
  const { items: registry, kind, access } = await authorizedBusinessItems(platformConsole);
  const items = registry.filter((item) => item.href !== SETTLEMENTS_HREF);
  const groups: WorkspaceNavGroup[] = [
    { id: 'operations', label: t('overview.loyalty'), hrefs: ['/dashboard/loyalty', '/dashboard/loyalty/scan'] },
    { id: 'community', label: t('nav.community'), hrefs: [COMMUNITY_HOME, '/dashboard/network', '/dashboard/messages', '/dashboard/notifications'] },
    { id: 'insights', label: t('overview.trend'), hrefs: ['/dashboard/feedback', '/dashboard/surveys', '/dashboard/analytics'] },
    { id: 'business', label: t('overview.workspace'), hrefs: [OVERVIEW_HOME, '/dashboard/profile', '/dashboard/branches', '/dashboard/settings/team'] },
    { id: 'settings', label: t('nav.settings'), hrefs: ['/dashboard/settings', '/dashboard/billing', HELP_HREF, '/platform', '/support', '/legal'] },
  ];


  return (
    <WorkspaceNavigation
      {...(kind === 'management' ? { groups, ...(businessName ? {
        menuHeader: <div className="px-3 py-2"><p className="text-base font-semibold break-words">{businessName}</p><p className="text-xs opacity-80">{t('overview.workspace')}</p></div>,
      } : {}) } : {})}
      home={
        kind === 'cashier'
          ? CASHIER_HOME
          : managementHome(access)
      }
      {...(kind === 'cashier'
        ? { primaryCount: 1 }
        : kind === 'management'
          ? {
              // NAV-D02: Messages is pinned to the bar (when permitted) and everything else lives in the Menu.
              primaryHrefs: ['/dashboard/loyalty', COMMUNITY_HOME, '/dashboard/messages', '/dashboard/feedback']
                .filter((href) => items.some((item) => item.href === href))
                .slice(0, 3),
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
