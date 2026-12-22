import { GuidanceProvider } from '@/components/guidance/guidance-provider';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { hasCustomerSession } from '@/lib/customer-session';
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
  const guidanceNav = await getTranslations('guidance.nav');
  // UGS-01D: My Loyalty, Discover, Community, Messages, Activity, Profile and Settings; the rest are secondary destinations.
  const items: WorkspaceNavItem[] = [
    { href: '/loyalty/dashboard/loyalties', label: t('brand'), icon: 'star' },
    { href: '/loyalty/dashboard/discover', label: guidanceNav('discover'), icon: 'store' },
    { href: '/loyalty/dashboard/community', label: shell('community'), icon: 'users' },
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
    { href: '/loyalty/dashboard/profile', label: t('myProfile'), icon: 'users' },
    { href: '/loyalty/dashboard/qr', label: shell('qr'), icon: 'qr' },
    { href: '/loyalty/dashboard/surveys', label: shell('surveys'), icon: 'chart' },
    { href: '/loyalty/dashboard/settlements', label: shell('settlements'), icon: 'gift' },
    { href: '/loyalty/dashboard/help', label: guidanceNav('help'), icon: 'chat' },
    { href: '/support', label: shell('support'), icon: 'chat' },
  ];
  items.push({ href: '/legal', label: legal('center'), icon: 'shield' });
  const roots = [
    '/loyalty/dashboard',
    '/loyalty/dashboard/community',
    '/loyalty/dashboard/messages',
    '/loyalty/dashboard/profile',
    '/loyalty/dashboard/qr',
  ];

  const shellNode = (
    <WorkspaceShell
      density="compact"
      wrapToolbar
      themeInMenu
      back={{ home: '/loyalty/dashboard', label: shell('back'), roots }}
      footer={null}
      skipLabel={shell('skip')}
      context={
        <ContextTitle
          items={items.map(({ href, label }) => ({ href, label }))}
          fallback={shell('customer')}
        />
      }
      navigation={
        <WorkspaceNavigation
          home="/loyalty/dashboard"
          label={shell('customer')}
          menuLabel={shell('menu')}
          moreLabel={shell('more')}
          closeLabel={shell('close')}
          persistentDarkChrome
          primaryHrefs={[
            '/loyalty/dashboard/loyalties',
            '/loyalty/dashboard/community',
            '/loyalty/dashboard/messages',
            '/loyalty/dashboard/profile',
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
  // UGS-01A: customer guidance is scoped to this signed-in account; it carries no business or permission context.
  return (
    <GuidanceProvider scope={`customer:${profile?.maskedLogin ?? 'account'}`} viewer={{ audience: 'customer', permissions: [] }}>{shellNode}</GuidanceProvider>
  );
}
