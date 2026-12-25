import { isTcsaWebEnabled } from '@/lib/tcsa-web-flag';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { getCustomerToken, hasCustomerSession } from '@/lib/customer-session';
import { GuidanceProvider } from '@/components/guidance/guidance-provider';
import { GuidanceLauncher } from '@/components/guidance/guidance-launcher';
import { customerGuidance } from '@/lib/guidance/server';
import { HELP_ROUTES } from '@/lib/guidance/routes';
import { customerLogoutAction } from '@/lib/actions/customer-auth';
import { Button } from '@/components/ui';
import { LanguageSelector } from '@/components/language-selector';
import { WorkspaceShell } from '@/components/workspace/workspace-shell';
import {
  WorkspaceNavigation,
  type WorkspaceNavItem,
} from '@/components/workspace/workspace-navigation';
import { ContextTitle } from '@/components/workspace/context-title';
import { ThemeToggle } from '@/components/theme/theme-toggle';
import { isCustomerDeletionWebEnabled } from '@/lib/customer-deletion-config';
import { getCustomerDeletionStatus } from '@/lib/actions/customer-deletion';
import { loadGlobalProfile } from '@/lib/global-profile-server';
import { SignedInAs } from '@/components/profile/signed-in-as';
import { loadCustomerAcceptanceStatus } from '@/lib/legal/legal-acceptance-api';

/** Customer counterpart to app/dashboard/layout.tsx -- same defense-in-depth
 * shape (middleware already scopes /loyalty as public, so this layout is
 * the actual gate for the customer-authenticated subtree), separate cookie
 * check (hasCustomerSession, not hasSession). Async in part for
 * getTranslations() (i18n & Multi-Currency Block 6). */
export default async function LoyaltyDashboardLayout({ children }: { children: React.ReactNode }) {
  if (!(await hasCustomerSession())) {
    redirect('/loyalty/login');
  }

  if (isCustomerDeletionWebEnabled()) {
    const deletion = await getCustomerDeletionStatus();
    if (deletion.status === 'pending') redirect('/loyalty/deletion/pending');
  }

  // LEGAL-CENTER-01D: only when the acceptance gate is on; fails open on an error and sends the customer to review the current texts otherwise.
  const acceptance = await loadCustomerAcceptanceStatus('/loyalty/dashboard');
  if (acceptance?.required) redirect('/loyalty/accept-terms');

  const t = await getTranslations('loyalty.customer.shell');
  const messages = await getTranslations('loyalty.customer.messages');
  const rewardAlerts = await getTranslations('loyalty.customer.rewardNotifications');
  const shell = await getTranslations('common.workspace');
  const profile = await loadGlobalProfile();
  const legal = await getTranslations('legal.footer');
  const guide = await getTranslations('loyalty.guidance');
  const discovery = await getTranslations('common.discovery.customer');
  const settings = await getTranslations('loyalty.customer.settings');
  const offers = await getTranslations('loyalty.customer.offers');
  const hub = await getTranslations('loyalty.customer.accountHub');
  // UGS-01D: My Loyalty, Discover, Community, Messages, Activity, Profile and Settings, then the remaining destinations. Routes are unchanged.
  // GCLAP-01 (owner correction): My QR is the first customer destination, then My loyalties; the rest follows unchanged.
  const items: WorkspaceNavItem[] = [
    { href: '/loyalty/dashboard/qr', label: shell('qr'), icon: 'qr' },
    {
      href: '/loyalty/dashboard/loyalties',
      label: t('brand'),
      icon: 'star',
    },
    { href: '/loyalty/dashboard/discover', label: discovery('title'), icon: 'store' },
    {
      href: '/loyalty/dashboard/community',
      label: shell('community'),
      icon: 'users',
    },
    {
      href: '/loyalty/dashboard/messages',
      label: messages('title'),
      icon: 'chat',
      badgeSource: 'customer-messages',
      activePathPattern: '^/loyalty/dashboard/[^/]+/messages$',
    },
    {
      href: '/loyalty/dashboard/notifications',
      label: rewardAlerts('navLabel'),
      icon: 'bell',
      badgeSource: 'customer-rewards',
    },
    { href: '/loyalty/dashboard/account', label: hub('title'), icon: 'users' },
    { href: '/loyalty/dashboard/profile', label: t('myProfile'), icon: 'users' },
    { href: '/loyalty/dashboard/settings', label: settings('title'), icon: 'settings' },
    { href: '/loyalty/dashboard/surveys', label: shell('surveys'), icon: 'chart' },
    ...(isTcsaWebEnabled() ? [{ href: '/loyalty/dashboard/offers', label: offers('navLabel'), icon: 'gift' as const }] : []),
    { href: '/loyalty/dashboard/settlements', label: shell('settlements'), icon: 'gift' },
    { href: HELP_ROUTES.customer, label: guide('launcher.center'), icon: 'check' },
    { href: '/support', label: shell('support'), icon: 'chat' },
  ];
  items.push({ href: '/legal', label: legal('center'), icon: 'shield' });
  const roots = [
    '/loyalty/dashboard',
    '/loyalty/dashboard/loyalties',
    '/loyalty/dashboard/community',
    '/loyalty/dashboard/messages',
    '/loyalty/dashboard/account',
    '/loyalty/dashboard/profile',
    '/loyalty/dashboard/qr',
  ];

  // UGS-01A: customer guidance context. Optional: a failure never makes the account unavailable.
  const guidance = await (async () => customerGuidance(await getCustomerToken(), items.map((item) => item.href)))().catch(() => null);
  const shellNode = (
    <WorkspaceShell
      density="compact"
      wrapToolbar
      themeInMenu
      back={{ home: '/loyalty/dashboard/loyalties', label: shell('back'), roots }}
      footer={null}
      skipLabel={shell('skip')}
      context={
        <>
          <ContextTitle
            items={items.map(({ href, label }) => ({ href, label }))}
            fallback={shell('customer')}
          />
          {guidance && <GuidanceLauncher />}
        </>
      }
      navigation={
        <WorkspaceNavigation
          home="/loyalty/dashboard/loyalties"
          label={shell('customer')}
          menuLabel={shell('menu')}
          moreLabel={hub('tab')}
          closeLabel={shell('close')}
          persistentDarkChrome
          equalTabs
          primaryHrefs={[
            '/loyalty/dashboard/qr',
            '/loyalty/dashboard/loyalties',
            '/loyalty/dashboard/community',
            '/loyalty/dashboard/messages',
          ]}
          menuHeader={
            <SignedInAs
              profile={profile}
              labels={{
                fallback: shell('customer'),
                signedInAs: t('signedInAs'),
                profile: t('myProfile'),
              }}
            />
          }
          items={items}
          utilities={
            <>
              <div className="flex items-center gap-2" data-account-controls="">
                <LanguageSelector compact />
                <ThemeToggle className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-current/20 hover:bg-current/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600" />
              </div>
              <form action={customerLogoutAction}>
                <Button type="submit" variant="ghost">
                  {t('logout')}
                </Button>
              </form>
            </>
          }
        />
      }
    >
      {children}
    </WorkspaceShell>
  );
  return guidance ? (
    <GuidanceProvider key={guidance.scope} workspace="customer" {...guidance}>{shellNode}</GuidanceProvider>
  ) : shellNode;
}
